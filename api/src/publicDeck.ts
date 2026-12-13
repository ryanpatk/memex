/**
 * GET /share/decks/<token>: a shared deck as anyone with its link sees it
 * (docs/decks.md → Share links). Public: the share token is the only
 * credential, so this route is built to say as little as possible.
 *
 * - What's exposed: exactly `{ name, links: [{ title, url, favicon_url }] }`
 *   from core's `toPublicDeck` (explicit fields; only http(s) URLs and icons;
 *   a missing title becomes the host). No ids, dates, spaces, notes, tags or
 *   anything else from the links table: the query names its columns.
 * - Every failure is the same 404: a malformed token, one never issued, a
 *   revoked or expired one, a deleted deck, and a database error too. Same
 *   status, body and headers, so nothing can be learned from the answer
 *   (a 502 for database errors would tell a prober which tokens got far
 *   enough to reach the later queries). The cost: during an outage a viewer
 *   sees "not available" rather than "try again"; the error is still logged.
 * - Malformed tokens are refused before anything touches the database.
 * - Rate limits: the per-IP limiter in index.ts runs first, then this route's
 *   own tighter one (`SHARE_RATE_LIMITER`, 30 a minute per IP) before any
 *   lookup, so guessing tokens is slow and never turns into database load.
 *   Fails open like every limiter here (limits.ts).
 * - Headers on every answer: no indexing, no referrer, no caching, no
 *   sniffing, CORS for GET without credentials.
 * - Nothing is cached: each view reads the share, the deck and its links, so
 *   revoking a share or removing a link takes effect at once.
 * - A deck with a rule (docs/decks.md: rule matches + added by hand − hidden)
 *   is worked out here, on each view, with the same core code the app uses
 *   (`createDeckIndex`), so the share shows the deck's current cards in the
 *   app's order: hand-added by position, then matches newest saved first.
 *   Only links are shared; a rule's notes and tasks never are. The rule
 *   itself (its words, sites, spaces), the hidden rows and the deck's colour
 *   never leave the Worker: the answer is still `toPublicDeck`'s fields.
 *   A hidden row (`deck_links.hidden`) is never shown, with or without a rule.
 * - A rule can ask about what a link says (`from:@handle`, `type:post`, words
 *   found in a post's text): `excerpt` and `content_meta` are then read to
 *   work the rule out, and never returned. The answer's shape is unchanged.
 * - What a rule needs is read with named columns under the owner's user_id:
 *   the owner's links (their spaces and tags only as embeds under those
 *   links, and only when a rule asks), the deck's rows, and the owner's other
 *   decks and rows only when the rule names a deck or asks “in a deck”. A
 *   hand-picked deck reads its own rows and nothing else.
 * - At most MAX_SHARED_LINKS links are returned.
 * - Saved-date words in a rule (“today”) use the Worker's days (UTC), not the
 *   owner's device's.
 * - The token is hashed (SHA-256) and looked up by hash; it is never logged.
 */
import { isUuid } from '../../packages/core/src/capture';
import { createDeckIndex, deckLinkEntries, deckRule } from '../../packages/core/src/deckRules';
import { isDeckShareToken, toPublicDeck } from '../../packages/core/src/decks';
import type { SearchQuery } from '../../packages/core/src/query';
import { linkToItem } from '../../packages/core/src/stream/items';
import type { LinkWithTag } from '../../packages/core/src/types';
import { createDb, userScope, DbError, type Db, type DbEnv, type OwnedTable, type Params, type UserDb } from './db';
import { clientIp, overLimit, type RateLimiter } from './limits';
import { sha256Hex } from './mcp/auth';

export const SHARE_PATH_RE = /^\/share\/decks(\/|$)/;
const PREFIX = '/share/decks/';

/** last_viewed_at is written at most this often per share. */
const VIEW_TOUCH_EVERY_MS = 60_000;
/**
 * The most links one share returns. A rule can match a whole library; a page
 * of tabs to open has no use for more, and the answer stays small. Counted
 * after non-http(s) links are dropped, in the deck's order (so it is the
 * first 500 the app shows).
 */
export const MAX_SHARED_LINKS = 500;
/** Rows asked for per request when reading a whole list; PostgREST's own cap is 1,000 by default. */
const PAGE_SIZE = 1000;
/** A list longer than this many pages is refused (the usual 404) rather than read without end. */
const MAX_PAGES = 100;

export const SHARE_HEADERS: Readonly<Record<string, string>> = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const NOT_FOUND_BODY = JSON.stringify({ success: false, error: 'Not found' });

const answer = (body: string | null, status: number, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { ...SHARE_HEADERS, ...extra } });

/** The one answer for every failure. */
export const notFound = () => answer(NOT_FOUND_BODY, 404);

/** 429 with the share headers (used by index.ts's per-IP limiter on this route, too). */
export const shareTooMany = () =>
  answer(JSON.stringify({ success: false, error: 'Too many requests, slow down' }), 429, { 'Retry-After': '60' });

export interface PublicDeckEnv extends DbEnv {
  /** Per-IP limit for this route (wrangler.jsonc → ratelimits); optional. */
  SHARE_RATE_LIMITER?: RateLimiter;
}

interface ShareRow {
  id: string;
  user_id: string;
  deck_id: string;
  last_viewed_at: string | null;
}

interface DeckLinkRow {
  position: number;
  created_at: string;
  link_id: string;
  links: { url: unknown; title?: unknown; favicon_url?: unknown } | null;
}

type PublicLink = { url: unknown; title?: unknown; favicon_url?: unknown };

interface DeckRow {
  id: string;
  name: string;
  query: unknown;
  layout: unknown;
}

interface RuleRow {
  deck_id: string;
  link_id: string;
  position: number;
  created_at: string;
  hidden: boolean | null;
}

interface LibraryLink {
  id: string;
  url: string;
  title: string | null;
  description: string | null;
  favicon_url: string | null;
  source: string | null;
  created_at: string;
  excerpt?: string | null;
  content_meta?: unknown;
  profile_links?: { profile_id: string; is_super_favorite: boolean | null; pin_position: number | null }[] | null;
  tag_id?: string | null;
  link_tags?: { tag_id: string }[] | null;
}

/**
 * Every row of one of the owner's lists, page by page. `order` must end in a
 * unique column. Reading stops at an empty page, never at a short one: the
 * server may cap pages below PAGE_SIZE, and a list cut short could lose a
 * hidden row.
 */
async function selectAll<T>(owner: UserDb, table: OwnedTable, params: Params): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const got = await owner.select<T>(table, { ...params, limit: String(PAGE_SIZE), offset: String(rows.length) });
    if (got.length === 0) return rows;
    rows.push(...got);
  }
  throw new Error('list too long to share');
}

const usesDecks = (rule: SearchQuery) => rule.decks.length > 0 || rule.in !== null;
const usesSpaces = (rule: SearchQuery) => rule.spaces.length > 0;
const usesTags = (rule: SearchQuery) => rule.tagIds.length > 0 || rule.untagged;
/** Words are looked for in a link's fetched text and its author too (core query.ts). */
const usesText = (rule: SearchQuery) => rule.words.length > 0 || rule.phrases.length > 0 || rule.exclude.length > 0;
/** `from:@handle` and `type:post` read who wrote it and what kind of thing it is. */
const usesAuthor = (rule: SearchQuery) => rule.authors.length > 0 || rule.kinds.includes('post');

/** A hand-picked deck: its own rows, in order, never the hidden ones. */
async function handPickedLinks(owner: UserDb, deckId: string): Promise<PublicLink[]> {
  const rows = await owner.select<DeckLinkRow>('deck_links', {
    select: 'position,created_at,link_id,links!inner(url,title,favicon_url)',
    deck_id: `eq.${deckId}`,
    hidden: 'eq.false',
    'links.user_id': `eq.${owner.userId}`,
    order: 'position.asc,created_at.asc,link_id.asc',
    // Twice the cap, so dropped non-http(s) links rarely leave the answer short
    limit: String(MAX_SHARED_LINKS * 2),
  });
  return rows.flatMap((row) => (row.links ? [row.links] : []));
}

/**
 * A deck with a rule, worked out as the app does (core `createDeckIndex`).
 * Notes and tasks aren't read: a share shows links only, and whether a link
 * is in a deck never depends on them.
 */
async function ruleDeckLinks(owner: UserDb, deck: DeckRow, rule: SearchQuery, now: Date): Promise<PublicLink[]> {
  // A rule that names a deck, or asks “in a deck / loose”, depends on the owner's other decks.
  let decks: DeckRow[] = [deck];
  if (usesDecks(rule)) {
    const all = await selectAll<DeckRow>(owner, 'decks', { select: 'id,name,query,layout', order: 'id.asc' });
    decks = [deck, ...all.filter((other) => other.id !== deck.id)];
  }
  const rules = decks.flatMap((entry) => deckRule(entry) ?? []);
  const rows = await selectAll<RuleRow>(owner, 'deck_links', {
    select: 'deck_id,link_id,position,created_at,hidden',
    ...(decks.length > 1 ? {} : { deck_id: `eq.${deck.id}` }),
    order: 'deck_id.asc,link_id.asc',
  });
  // Spaces and tags ride as embeds under the owner's links, so they inherit the owner filter.
  const links = await selectAll<LibraryLink>(owner, 'links', {
    select:
      'id,url,title,description,favicon_url,source,created_at' +
      // Link content is read only for a rule that looks at it, and never leaves this function
      (rules.some(usesText) ? ',excerpt,content_meta' : rules.some(usesAuthor) ? ',content_meta' : '') +
      (rules.some(usesSpaces) ? ',profile_links(profile_id,is_super_favorite,pin_position)' : '') +
      (rules.some(usesTags) ? ',tag_id,link_tags(tag_id)' : ''),
    order: 'id.asc',
  });

  const spaces = new Map<string, string[]>();
  const pins = new Map<string, { id: string; at: number }[]>();
  const items = links.map((link) => {
    const item = linkToItem({
      id: link.id,
      url: link.url,
      title: link.title ?? undefined,
      description: link.description ?? undefined,
      favicon_url: link.favicon_url ?? undefined,
      source: link.source,
      excerpt: link.excerpt ?? null,
      content_meta: link.content_meta ?? null,
      created_at: link.created_at,
      updated_at: link.created_at,
      tags: [...(link.tag_id ? [link.tag_id] : []), ...(link.link_tags ?? []).map((join) => join.tag_id)].map((id) => ({ id })),
    } as LinkWithTag);
    for (const filed of link.profile_links ?? []) {
      spaces.set(item.key, [...(spaces.get(item.key) ?? []), filed.profile_id]);
      // A space's pins lead the deck made from that space, as in the app (useDeckData)
      if (filed.is_super_favorite) {
        pins.set(filed.profile_id, [...(pins.get(filed.profile_id) ?? []), { id: link.id, at: filed.pin_position ?? Number.MAX_SAFE_INTEGER }]);
      }
    }
    return item;
  });

  const index = createDeckIndex({
    decks,
    rows,
    items,
    spacesOf: (key) => spaces.get(key) ?? [],
    pinsOf: (spaceId) => (pins.get(spaceId) ?? []).sort((a, b) => a.at - b.at).map((pin) => pin.id),
    now: now.getTime(),
  });
  // Only what toPublicDeck reads leaves this function.
  return deckLinkEntries(index.contents(deck.id)).map(({ item }) => ({ url: item.link.url, title: item.link.title, favicon_url: item.link.favicon_url }));
}

export async function handlePublicDeck(
  request: Request,
  env: PublicDeckEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  deps: { db?: Db; fetcher?: typeof fetch; now?: () => Date } = {},
): Promise<Response> {
  if (request.method === 'OPTIONS') return answer(null, 204);
  // HEAD is refused rather than half-served: nothing here needs it.
  if (request.method !== 'GET') return answer(JSON.stringify({ success: false, error: 'Method not allowed' }), 405, { Allow: 'GET, OPTIONS' });

  if (await overLimit(env.SHARE_RATE_LIMITER, `share:${clientIp(request)}`)) return shareTooMany();

  const { pathname } = new URL(request.url);
  const token = pathname.startsWith(PREFIX) ? pathname.slice(PREFIX.length) : '';
  if (!isDeckShareToken(token)) return notFound();

  const db = deps.db ?? createDb(env, deps.fetcher);
  const now = deps.now?.() ?? new Date();
  try {
    const shares = await db.select<ShareRow>('deck_shares', {
      select: 'id,user_id,deck_id,last_viewed_at',
      token_hash: `eq.${await sha256Hex(token)}`,
      revoked_at: 'is.null',
      or: `(expires_at.is.null,expires_at.gt.${now.toISOString()})`,
      limit: '1',
    });
    const share = shares[0];
    if (!share || !isUuid(share.id) || !isUuid(share.user_id) || !isUuid(share.deck_id)) return notFound();

    // From here every read is scoped to the share's owner (defence in depth:
    // the same-owner triggers already keep other users' rows out of a deck).
    const owner = userScope(db, share.user_id);
    const decks = await owner.select<DeckRow>('decks', { select: 'id,name,query,layout', id: `eq.${share.deck_id}`, limit: '1' });
    const deck = decks[0];
    if (!deck || deck.id !== share.deck_id) return notFound();

    const rule = deckRule(deck);
    const shown = rule ? await ruleDeckLinks(owner, deck, rule, now) : await handPickedLinks(owner, deck.id);
    // Name and links only: the rule, the hidden rows and everything else read above stay here.
    const all = toPublicDeck(deck.name, shown);
    const body = { name: all.name, links: all.links.slice(0, MAX_SHARED_LINKS) };

    if (!share.last_viewed_at || now.getTime() - Date.parse(share.last_viewed_at) >= VIEW_TOUCH_EVERY_MS) {
      try {
        ctx.waitUntil(owner.update('deck_shares', { id: `eq.${share.id}` }, { last_viewed_at: now.toISOString() }).catch(() => {}));
      } catch {
        // best effort
      }
    }
    return answer(JSON.stringify(body), 200);
  } catch (err) {
    // Logged without the token or its hash; answered like any other miss.
    console.error('public deck lookup failed', err instanceof DbError ? err.message : 'unexpected error');
    return notFound();
  }
}
