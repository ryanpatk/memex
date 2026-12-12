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
 * - The token is hashed (SHA-256) and looked up by hash; it is never logged.
 */
import { isUuid } from '../../packages/core/src/capture';
import { isDeckShareToken, toPublicDeck } from '../../packages/core/src/decks';
import { createDb, userScope, DbError, type Db, type DbEnv } from './db';
import { clientIp, overLimit, type RateLimiter } from './limits';
import { sha256Hex } from './mcp/auth';

export const SHARE_PATH_RE = /^\/share\/decks(\/|$)/;
const PREFIX = '/share/decks/';

/** last_viewed_at is written at most this often per share. */
const VIEW_TOUCH_EVERY_MS = 60_000;
/** More links than any deck should hold; PostgREST's own cap is 1,000 too. */
const MAX_LINKS = 1000;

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
    const decks = await owner.select<{ name: string }>('decks', { select: 'name', id: `eq.${share.deck_id}`, limit: '1' });
    const deck = decks[0];
    if (!deck) return notFound();

    const rows = await owner.select<DeckLinkRow>('deck_links', {
      select: 'position,created_at,link_id,links!inner(url,title,favicon_url)',
      deck_id: `eq.${share.deck_id}`,
      'links.user_id': `eq.${share.user_id}`,
      order: 'position.asc,created_at.asc,link_id.asc',
      limit: String(MAX_LINKS),
    });
    const body = toPublicDeck(
      deck.name,
      rows.flatMap((row) => (row.links ? [row.links] : [])),
    );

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
