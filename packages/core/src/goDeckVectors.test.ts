/*
 * Golden vectors for memexd's Go port of the shared-deck route
 * (backend/internal/decks, a port of api/src/publicDeck.ts). The real
 * handlePublicDeck runs, with the real deckRules, query and decks code, over
 * synthetic libraries held by a fake database that answers the PostgREST
 * queries the route sends. Each case's state, request and answer (status,
 * headers, body, last_viewed_at writes) are kept in
 * backend/internal/decks/testdata/vectors.json, which the Go tests replay
 * against an in-memory store.
 *
 * Saved-date words use UTC days (the Worker's), so this file runs with TZ=UTC.
 * Regenerate with
 *   UPDATE_GO_VECTORS=1 npx vitest run packages/core/src/goDeckVectors.test.ts
 * then make the Go tests pass again: `cd backend && go test ./internal/decks/`.
 */
import { describe, expect, it } from 'vitest';

type Env = { env: Record<string, string | undefined>; cwd(): string };
const proc = ((globalThis as { process?: Env }).process ?? { env: {}, cwd: () => '.' }) as Env;
proc.env.TZ = 'UTC';

/* ---------- Minimal fetch types (packages/core has no DOM or Node types) ---------- */

interface FetchHeaders {
  forEach(fn: (value: string, key: string) => void): void;
}
interface FetchResponse {
  status: number;
  headers: FetchHeaders;
  text(): Promise<string>;
}
type RequestCtor = new (url: string, init?: { method?: string; headers?: Record<string, string> }) => unknown;
interface Globals {
  Request: RequestCtor;
  crypto: { subtle: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> } };
  TextEncoder: new () => { encode(text: string): Uint8Array };
}
const G = globalThis as unknown as Globals;

interface PublicDeckModule {
  handlePublicDeck(
    request: unknown,
    env: Record<string, unknown>,
    ctx: { waitUntil(promise: Promise<unknown>): void },
    deps: { db?: unknown; now?: () => Date },
  ): Promise<FetchResponse>;
}

/* ---------- State ---------- */

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface ShareState {
  id: string;
  user_id: string;
  deck_id: string;
  token_hash: string;
  revoked_at: string | null;
  expires_at: string | null;
  last_viewed_at: string | null;
}
interface DeckState {
  id: string;
  user_id: string;
  name: string;
  query: Json;
  layout: Json;
}
interface LinkState {
  id: string;
  user_id: string;
  url: string;
  title: string | null;
  description: string | null;
  favicon_url: string | null;
  source: string | null;
  created_at: string;
  tag_id: string | null;
  excerpt: string | null;
  content_meta: Json;
}
interface DeckLinkState {
  user_id: string;
  deck_id: string;
  link_id: string;
  position: number;
  created_at: string;
  hidden: boolean;
}
interface ProfileLinkState {
  profile_id: string;
  link_id: string;
  is_super_favorite: boolean;
  pin_position: number | null;
}
interface State {
  deck_shares: ShareState[];
  decks: DeckState[];
  links: LinkState[];
  deck_links: DeckLinkState[];
  profile_links: ProfileLinkState[];
  link_tags: { link_id: string; tag_id: string }[];
  fail?: string[];
  /** Rows every case shares, kept once in the file: each list is the base's rows, then the case's. */
  base?: 'library' | 'bulk';
}

type Row = Record<string, unknown>;
type Params = Record<string, string>;

/* ---------- A fake PostgREST: just the queries publicDeck.ts sends ---------- */

/** `a,b,embed!inner(c,d)` → columns and embeds. */
const parseSelect = (select: string): { cols: string[]; embeds: { name: string; inner: boolean; cols: string[] }[] } => {
  const cols: string[] = [];
  const embeds: { name: string; inner: boolean; cols: string[] }[] = [];
  let depth = 0;
  let current = '';
  const parts: string[] = [];
  for (const ch of select) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  if (current) parts.push(current);
  for (const part of parts) {
    const open = part.indexOf('(');
    if (open < 0) cols.push(part);
    else {
      const head = part.slice(0, open);
      embeds.push({ name: head.replace('!inner', ''), inner: head.endsWith('!inner'), cols: part.slice(open + 1, -1).split(',') });
    }
  }
  return { cols, embeds };
};

const pick = (row: Row, cols: string[]): Row => Object.fromEntries(cols.map((col) => [col, row[col] ?? null]));

const compare = (a: unknown, b: unknown): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

const createFakeDb = (state: State, now: Date, touches: { share_id: string; at: string }[]) => {
  const fails = (table: string) => (state.fail ?? []).includes(table);
  const tableRows = (table: string): Row[] => {
    switch (table) {
      case 'deck_shares':
        return state.deck_shares as unknown as Row[];
      case 'decks':
        return state.decks as unknown as Row[];
      case 'deck_links':
        return state.deck_links as unknown as Row[];
      case 'links':
        return state.links as unknown as Row[];
      default:
        throw new Error(`fake db: no table ${table}`);
    }
  };
  const matches = (row: Row, key: string, value: string): boolean => {
    if (value === 'is.null') return row[key] === null || row[key] === undefined;
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3);
    throw new Error(`fake db: filter ${key}=${value}`);
  };
  const embedRows = (table: string, name: string, row: Row): Row[] => {
    if (table === 'deck_links' && name === 'links') return state.links.filter((link) => link.id === row.link_id) as unknown as Row[];
    if (table === 'links' && name === 'profile_links') return state.profile_links.filter((p) => p.link_id === row.id) as unknown as Row[];
    if (table === 'links' && name === 'link_tags') return state.link_tags.filter((t) => t.link_id === row.id) as unknown as Row[];
    throw new Error(`fake db: embed ${table}.${name}`);
  };

  return {
    async select<T>(table: string, params: Params): Promise<T[]> {
      if (fails(table)) throw new Error('fake db: read failed');
      const { cols, embeds } = parseSelect(params.select ?? '*');
      let rows = tableRows(table).filter((row) =>
        Object.entries(params).every(([key, value]) => {
          if (['select', 'order', 'limit', 'offset'].includes(key) || key.includes('.')) return true;
          if (key === 'or') {
            const m = /^\(expires_at\.is\.null,expires_at\.gt\.(.+)\)$/.exec(value);
            if (!m) throw new Error(`fake db: or=${value}`);
            return row.expires_at === null || Date.parse(String(row.expires_at)) > Date.parse(m[1]);
          }
          return matches(row, key, value);
        }),
      );
      const shaped: Row[] = [];
      for (const row of rows) {
        const out = pick(row, cols);
        let keep = true;
        for (const embed of embeds) {
          const filters = Object.entries(params).filter(([key]) => key.startsWith(`${embed.name}.`));
          const found = embedRows(table, embed.name, row).filter((child) =>
            filters.every(([key, value]) => matches(child, key.slice(embed.name.length + 1), value)),
          );
          if (table === 'deck_links') {
            // A to-one embed: the row or null; !inner drops rows without one.
            if (embed.inner && found.length === 0) keep = false;
            out[embed.name] = found.length ? pick(found[0], embed.cols) : null;
          } else {
            out[embed.name] = found.map((child) => pick(child, embed.cols));
          }
        }
        if (keep) shaped.push({ ...out, __row: row });
      }
      if (params.order) {
        const keys = params.order.split(',').map((entry) => entry.split('.')[0]);
        shaped.sort((a, b) => {
          for (const key of keys) {
            const c = compare((a.__row as Row)[key], (b.__row as Row)[key]);
            if (c !== 0) return c;
          }
          return 0;
        });
      }
      rows = shaped.map(({ __row, ...rest }) => {
        void __row;
        return rest;
      });
      const offset = Number(params.offset ?? 0);
      const limit = params.limit ? Number(params.limit) : Infinity;
      return rows.slice(offset, offset + limit) as T[];
    },
    async update(table: string, params: Params, patch: Row): Promise<void> {
      if (table !== 'deck_shares') throw new Error(`fake db: update ${table}`);
      if (fails('touch')) throw new Error('fake db: write failed');
      for (const share of state.deck_shares) {
        if (matches(share as unknown as Row, 'id', params.id) && matches(share as unknown as Row, 'user_id', params.user_id)) {
          share.last_viewed_at = String(patch.last_viewed_at);
          touches.push({ share_id: share.id, at: share.last_viewed_at });
        }
      }
      void now;
    },
    async insert(): Promise<never> {
      throw new Error('fake db: insert');
    },
    async updateReturning(): Promise<never> {
      throw new Error('fake db: updateReturning');
    },
    async delete(): Promise<never> {
      throw new Error('fake db: delete');
    },
  };
};

/* ---------- Synthetic data ---------- */

const NOW = new Date('2026-12-11T12:00:00.000Z');
const OWNER = '00000000-0000-4000-8000-0000000000a1';
const STRANGER = '00000000-0000-4000-8000-0000000000a2';
const pad = (n: number) => String(n).padStart(12, '0');
const linkId = (n: number) => `00000000-0000-4000-8000-${pad(n)}`;
const deckId = (n: number) => `00000000-0000-4000-9000-${pad(n)}`;
const shareId = (n: number) => `00000000-0000-4000-a000-${pad(n)}`;
const spaceId = (n: number) => `00000000-0000-4000-b000-${pad(n)}`;
const tagId = (n: number) => `00000000-0000-4000-8c00-${pad(n)}`;
const token = (n: number) => `mxd_${`share${n}_`.padEnd(43, 'Ab9-')}`.slice(0, 47);

/** PostgREST's text form of a timestamp, `hours` before NOW. */
const ago = (hours: number, extraMs = 0): string => {
  const iso = new Date(NOW.getTime() - hours * 3_600_000 + extraMs).toISOString();
  const [whole, ms] = iso.slice(0, -1).split('.');
  return `${whole}${ms === '000' ? '' : `.${ms.replace(/0+$/, '')}`}+00:00`;
};

const sha256Hex = async (text: string): Promise<string> => {
  const digest = await G.crypto.subtle.digest('SHA-256', new G.TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

const link = (n: number, fields: Partial<LinkState> = {}): LinkState => ({
  id: linkId(n),
  user_id: OWNER,
  url: `https://example.com/item/${n}`,
  title: `Sample item ${n}`,
  description: null,
  favicon_url: null,
  source: null,
  created_at: ago(n),
  tag_id: null,
  excerpt: null,
  content_meta: null,
  ...fields,
});

/** A library with something for every operator. */
const LIBRARY: LinkState[] = [
  link(1, { title: 'Weeknight ramen', description: 'Broth notes', favicon_url: 'https://example.com/favicon.ico', created_at: ago(1) }),
  link(2, { title: 'Café au lait guide', url: 'https://blog.example.org/cafe', created_at: ago(2) }),
  link(3, { title: null, url: 'https://www.example.net/recipes/slow-cooker-ramen', created_at: ago(30) }),
  link(4, { title: 'example.com', url: 'https://example.com/', created_at: ago(50) }),
  link(5, { title: 'A post', url: 'https://x.com/Sample_Author/status/1800000000000000000', source: 'x', created_at: ago(3) }),
  link(6, { title: 'Read as a post', url: 'https://example.com/elsewhere', content_meta: { kind: 'x-post', author: { name: 'Pat &amp; Lee', handle: 'other_author' } }, created_at: ago(4) }),
  link(7, { title: 'Saved from X', url: 'https://twitter.com/home', source: 'x:bookmark', created_at: ago(5) }),
  link(8, { title: 'A page on X', url: 'https://x.com/about', source: 'x', content_meta: { kind: 'page' }, created_at: ago(6) }),
  link(9, { title: 'Video talk', url: 'https://www.youtube.com/watch?v=abc', created_at: ago(7) }),
  link(10, { title: 'Clip file', url: 'https://files.example.com/clip.MP4', created_at: ago(8) }),
  link(11, { title: 'A pin', url: 'https://www.pinterest.co.uk/pin/123/', source: 'pinterest', created_at: ago(9) }),
  link(12, { title: 'Photo', url: 'https://example.com/photo.jpeg?w=2', created_at: ago(10) }),
  link(13, { title: 'News of the day', url: 'https://www.nytimes.com/2026/12/01/story.html', created_at: ago(26) }),
  link(14, { title: 'Sub news', url: 'https://cooking.nytimes.com/recipes/1', created_at: ago(100) }),
  link(15, { title: 'Excerpt only', excerpt: 'The secret is a long &quot;simmer&quot;', created_at: ago(200) }),
  link(16, { title: 'Quoted', content_meta: JSON.stringify({ quoted: { text: 'quoted ramen words' } }), created_at: ago(300) }),
  link(17, { title: 'Pork ramen', created_at: ago(400) }),
  link(18, { title: 'Tagged legacy', tag_id: tagId(1), created_at: ago(500) }),
  link(19, { title: 'Tagged join', created_at: ago(600) }),
  link(20, { title: 'Script', url: 'javascript:alert(1)', created_at: ago(11) }),
  link(21, { title: 'Mail', url: 'mailto:someone@example.invalid', created_at: ago(12) }),
  link(22, { title: 'FTP', url: 'ftp://files.example.com/a.txt', created_at: ago(13) }),
  link(23, { title: '  Spaced\n\ttitle &amp; more  ', favicon_url: 'data:image/png;base64,AAAA', created_at: ago(14) }),
  link(24, { title: '', url: 'HTTPS://WWW.Example.COM/Upper Case/?q=a b', created_at: ago(15) }),
  link(25, { title: 'Same time A', created_at: ago(16) }),
  link(26, { title: 'Same time B', created_at: ago(16) }),
  link(27, { title: 'Old one', created_at: ago(24 * 40) }),
  link(28, { title: 'Last month edge', created_at: ago(24 * 29 + 11) }),
  link(29, { title: 'Yesterday item', created_at: ago(20) }),
  link(30, { title: 'example.com', url: 'https://example.com/caf%C3%A9/men%FCu', created_at: ago(17) }),
  link(31, { title: 'Author by url', url: 'https://mobile.twitter.com/i/web/status/1800000000000000001', created_at: ago(18) }),
  link(32, { title: 'Stranger', user_id: STRANGER, created_at: ago(1) }),
];

const LINK_TAGS = [
  { link_id: linkId(19), tag_id: tagId(1) },
  { link_id: linkId(19), tag_id: tagId(2) },
  { link_id: linkId(17), tag_id: tagId(3) },
];

const PROFILE_LINKS: ProfileLinkState[] = [
  { profile_id: spaceId(1), link_id: linkId(1), is_super_favorite: false, pin_position: null },
  { profile_id: spaceId(1), link_id: linkId(3), is_super_favorite: true, pin_position: 2 },
  { profile_id: spaceId(1), link_id: linkId(17), is_super_favorite: true, pin_position: 1 },
  { profile_id: spaceId(1), link_id: linkId(13), is_super_favorite: true, pin_position: null },
  { profile_id: spaceId(1), link_id: linkId(9), is_super_favorite: false, pin_position: null },
  { profile_id: spaceId(2), link_id: linkId(9), is_super_favorite: true, pin_position: 1 },
  { profile_id: spaceId(2), link_id: linkId(2), is_super_favorite: false, pin_position: null },
];

const deck = (n: number, name: string, query: Json = null, fields: Partial<DeckState> = {}): DeckState => ({
  id: deckId(n),
  user_id: OWNER,
  name,
  query,
  layout: null,
  ...fields,
});

const row = (deck: number, link: number, position: number, fields: Partial<DeckLinkState> = {}): DeckLinkState => ({
  user_id: OWNER,
  deck_id: deckId(deck),
  link_id: linkId(link),
  position,
  created_at: ago(1000 - position),
  hidden: false,
  ...fields,
});

interface Case {
  name: string;
  state: State;
  request: { method: string; path: string; headers: Record<string, string> };
  limited?: boolean;
}

const share = async (n: number, deck: number, fields: Partial<ShareState> = {}): Promise<ShareState> => ({
  id: shareId(n),
  user_id: OWNER,
  deck_id: deckId(deck),
  token_hash: await sha256Hex(token(n)),
  revoked_at: null,
  expires_at: null,
  last_viewed_at: null,
  ...fields,
});

const world = (decks: DeckState[], rows: DeckLinkState[], shares: ShareState[], extra: Partial<State> = {}): State => ({
  base: 'library',
  deck_shares: shares,
  decks,
  links: [],
  deck_links: rows,
  profile_links: [],
  link_tags: [],
  ...extra,
});

const get = (n: number, headers: Record<string, string> = { 'CF-Connecting-IP': '203.0.113.7' }) => ({
  method: 'GET',
  path: `/share/decks/${token(n)}`,
  headers,
});

/** A deck of the whole library by rule, one share on it. */
const ruleCase = async (name: string, query: Json, more: { decks?: DeckState[]; rows?: DeckLinkState[]; layout?: Json } = {}): Promise<Case> => ({
  name,
  state: world([deck(1, 'Rule deck', query, { layout: more.layout ?? null }), ...(more.decks ?? [])], more.rows ?? [], [await share(1, 1)]),
  request: get(1),
});

const buildCases = async (): Promise<Case[]> => {
  const handPicked = [
    deck(1, '  Weekend reading  '),
    deck(2, 'Other deck'),
  ];
  const handRows = [
    row(1, 3, 2),
    row(1, 1, 1, { created_at: ago(500) }),
    row(1, 2, 1, { created_at: ago(500) }),
    row(1, 4, 1, { created_at: ago(600) }),
    row(1, 5, 3, { hidden: true }),
    row(1, 20, 4),
    row(1, 21, 5),
    row(1, 22, 6),
    row(1, 23, 7),
    row(1, 24, 8),
    row(1, 32, 9),
    row(1, 99, 10),
    row(2, 9, 1),
  ];
  const cases: Case[] = [
    { name: 'options', state: world([], [], []), request: { method: 'OPTIONS', path: `/share/decks/${token(1)}`, headers: {} } },
    { name: 'post', state: world([], [], []), request: { method: 'POST', path: `/share/decks/${token(1)}`, headers: {} } },
    { name: 'head', state: world([], [], []), request: { method: 'HEAD', path: `/share/decks/${token(1)}`, headers: {} } },
    { name: 'rate limited', state: world([], [], []), request: get(1, { 'X-Real-IP': '198.51.100.4' }), limited: true },
    { name: 'rate limited, no ip', state: world([], [], []), request: get(1, {}), limited: true },
    { name: 'malformed token', state: world([], [], []), request: { method: 'GET', path: '/share/decks/mxd_short', headers: {} } },
    { name: 'no token', state: world([], [], []), request: { method: 'GET', path: '/share/decks', headers: {} } },
    { name: 'token with extra path', state: world(handPicked, handRows, [await share(1, 1)]), request: { method: 'GET', path: `/share/decks/${token(1)}/x`, headers: {} } },
    { name: 'unknown token', state: world(handPicked, handRows, [await share(2, 1)]), request: get(1) },
    { name: 'revoked', state: world(handPicked, handRows, [await share(1, 1, { revoked_at: ago(1) })]), request: get(1) },
    { name: 'expired', state: world(handPicked, handRows, [await share(1, 1, { expires_at: ago(1) })]), request: get(1) },
    { name: 'expires later', state: world(handPicked, handRows, [await share(1, 1, { expires_at: ago(-24) })]), request: get(1) },
    { name: 'deck deleted', state: world([handPicked[1]], handRows, [await share(1, 1)]), request: get(1) },
    { name: 'deck of another user', state: world([deck(1, 'Theirs', null, { user_id: STRANGER })], handRows, [await share(1, 1)]), request: get(1) },
    { name: 'share id not a uuid', state: world(handPicked, handRows, [await share(1, 1, { id: 'not-a-uuid' })]), request: get(1) },
    { name: 'hand-picked', state: world(handPicked, handRows, [await share(1, 1)]), request: get(1) },
    { name: 'hand-picked, viewed recently', state: world(handPicked, handRows, [await share(1, 1, { last_viewed_at: ago(0, -30_000) })]), request: get(1) },
    { name: 'hand-picked, viewed a minute ago', state: world(handPicked, handRows, [await share(1, 1, { last_viewed_at: ago(0, -60_000) })]), request: get(1) },
    { name: 'hand-picked, touch fails', state: world(handPicked, handRows, [await share(1, 1)], { fail: ['touch'] }), request: get(1) },
    { name: 'hand-picked, blank name', state: world([deck(1, '   ')], handRows, [await share(1, 1)]), request: get(1) },
    { name: 'hand-picked, long name', state: world([deck(1, `${'Long deck name '.repeat(8)}end`)], handRows, [await share(1, 1)]), request: get(1) },
    { name: 'hand-picked, empty', state: world([deck(1, 'Empty')], [], [await share(1, 1)]), request: get(1) },
    { name: 'empty rule is hand-picked', state: world([deck(1, 'Empty rule', { words: ['  '], filters: {} })], handRows, [await share(1, 1)]), request: get(1) },
    { name: 'store error on share', state: world(handPicked, handRows, [await share(1, 1)], { fail: ['deck_shares'] }), request: get(1) },
    { name: 'store error on deck', state: world(handPicked, handRows, [await share(1, 1)], { fail: ['decks'] }), request: get(1) },
    { name: 'store error on rows', state: world(handPicked, handRows, [await share(1, 1)], { fail: ['deck_links'] }), request: get(1) },
    { name: 'store error on links', state: world([deck(1, 'Rule', { words: ['ramen'] })], [], [await share(1, 1)], { fail: ['links'] }), request: get(1) },

    await ruleCase('words', { words: ['ramen'] }),
    await ruleCase('two words', { words: ['RAMEN weeknight'] }),
    await ruleCase('accents', { words: ['cafe'] }),
    await ruleCase('author name word', { words: ['pat & lee'] }),
    await ruleCase('excerpt phrase', { phrases: ['long "simmer"'] }),
    await ruleCase('phrase and exclude', { phrases: ['ramen'], exclude: ['pork', ' '] }),
    await ruleCase('bare host title searches the path', { words: ['slow-cooker'] }),
    await ruleCase('encoded path word', { words: ['café/men%fcu'] }),
    await ruleCase('site suffix', { sites: ['nytimes.com'] }),
    await ruleCase('site label', { sites: ['NYT'] }),
    await ruleCase('site with scheme and path', { sites: ['https://www.example.net/x'] }),
    await ruleCase('type post', { kinds: ['post'] }),
    await ruleCase('type video', { kinds: ['video'] }),
    await ruleCase('type image', { kinds: ['image'] }),
    await ruleCase('type link', { filters: { types: ['link'] }, words: ['sample'] }),
    await ruleCase('type note only', { filters: { types: ['note'] } }),
    await ruleCase('type link or post', { filters: { types: ['task'] }, kinds: ['post', 'image'] }),
    await ruleCase('from author', { authors: ['@Sample_Author'] }),
    await ruleCase('from meta author', { authors: ['other_author', 'not a handle!'] }),
    await ruleCase('from source', { filters: { sources: ['youtube', 'pinterest', 'bogus'] } }),
    await ruleCase('from x source', { filters: { sources: ['x'] } }),
    await ruleCase('saved today', { saved: 'today' }),
    await ruleCase('saved yesterday', { saved: 'yesterday' }),
    await ruleCase('saved week', { saved: 'week' }),
    await ruleCase('saved month', { saved: 'month' }),
    await ruleCase('saved bogus', { saved: 'decade', words: ['ramen'] }),
    await ruleCase('space with pins', { filters: { spaces: [spaceId(1)] } }),
    await ruleCase('space deck from layout', { words: ['e'] }, { layout: { from_space: spaceId(2) } }),
    await ruleCase('two spaces', { filters: { spaces: [spaceId(1), spaceId(2)] } }),
    await ruleCase('unfiled', { filters: { spaces: ['unfiled'] }, words: ['sample'] }),
    await ruleCase('tags', { filters: { tagIds: [tagId(1)] } }),
    await ruleCase('tag or untagged', { filters: { tagIds: [tagId(3)], untagged: true }, sites: ['example.com'] }),
    await ruleCase('rule plus added and hidden', { words: ['ramen'] }, {
      rows: [row(1, 27, 1), row(1, 2, 2), row(1, 17, 0, { hidden: true }), row(1, 1, 3, { hidden: true })],
    }),
    await ruleCase('ties newest first then key', { words: ['same time'] }),
    await ruleCase('deck by name', { decks: ['picks'] }, {
      decks: [deck(2, 'My Picks'), deck(3, 'Picks of the week')],
      rows: [row(2, 9, 1), row(3, 12, 1), row(2, 32, 2)],
    }),
    await ruleCase('deck by exact name', { decks: ['my picks'] }, {
      decks: [deck(2, 'My Picks'), deck(3, 'My Picks extra')],
      rows: [row(2, 9, 1), row(3, 12, 1)],
    }),
    await ruleCase('deck by id', { decks: [deckId(3)] }, {
      decks: [deck(2, 'Alpha'), deck(3, 'Beta', { sites: ['nytimes.com'] })],
      rows: [row(2, 9, 1), row(3, 1, 1), row(3, 13, 0, { hidden: true })],
    }),
    await ruleCase('deck by name contains', { decks: ['ick'] }, { decks: [deck(2, 'Picks')], rows: [row(2, 4, 1)] }),
    await ruleCase('deck unknown', { decks: ['nothing like it'] }, { decks: [deck(2, 'Picks')], rows: [row(2, 4, 1)] }),
    await ruleCase('in a deck', { in: 'deck' }, {
      decks: [deck(2, 'Hand'), deck(3, 'Videos', { kinds: ['video'] }), deck(4, 'Loose ones', { in: 'loose' })],
      rows: [row(2, 2, 1), row(2, 32, 2)],
    }),
    await ruleCase('loose', { in: 'loose', words: ['sample'] }, {
      decks: [deck(2, 'Hand'), deck(3, 'Videos', { kinds: ['video'] })],
      rows: [row(2, 25, 1)],
    }),
    await ruleCase('names itself', { decks: ['rule deck'], words: ['ramen'] }),
    await ruleCase('ring of decks', { decks: [deckId(2)] }, {
      decks: [deck(2, 'Ring', { decks: [deckId(1)], words: ['ramen'] })],
      rows: [row(2, 12, 1)],
    }),
    await ruleCase('stored meta as a string', { words: ['quoted'] }),
  ];

  // Big decks: hand-picked past twice the cap (the first 600 rows can't be
  // opened, so the 1,000-row read leaves 400), and a rule matching more than the cap.
  const bulk = (decks: DeckState[], shares: ShareState[]): State => ({
    base: 'bulk', deck_shares: shares, decks, links: [], deck_links: [], profile_links: [], link_tags: [],
  });
  cases.push({ name: 'hand-picked over the cap', state: bulk([deck(1, 'Big')], [await share(1, 1)]), request: get(1) });
  cases.push({ name: 'rule over the cap', state: bulk([deck(1, 'Big'), deck(2, 'Big rule', { sites: ['bulk.example.com'] })], [await share(1, 2)]), request: get(1) });
  return cases;
};

const BULK_LINKS: LinkState[] = [];
const BULK_ROWS: DeckLinkState[] = [];
for (let n = 1000; n < 2200; n += 1) {
  const url = n < 1600 ? `ftp://bulk.example.com/${n}` : `https://bulk.example.com/${n}`;
  BULK_LINKS.push(link(n, { title: null, url, created_at: ago(n % 97, (n % 3) * 1000) }));
  BULK_ROWS.push(row(1, n, n));
}

const BASES: Record<'library' | 'bulk', Pick<State, 'links' | 'deck_links' | 'profile_links' | 'link_tags'>> = {
  library: { links: LIBRARY, deck_links: [], profile_links: PROFILE_LINKS, link_tags: LINK_TAGS },
  bulk: { links: BULK_LINKS, deck_links: BULK_ROWS, profile_links: [], link_tags: [] },
};

/** A case's whole state: its base's rows, then its own. */
const fullState = (state: State): State => {
  const base = state.base ? BASES[state.base] : { links: [], deck_links: [], profile_links: [], link_tags: [] };
  return JSON.parse(
    JSON.stringify({
      ...state,
      links: [...base.links, ...state.links],
      deck_links: [...base.deck_links, ...state.deck_links],
      profile_links: [...base.profile_links, ...state.profile_links],
      link_tags: [...base.link_tags, ...state.link_tags],
    }),
  );
};

/** JSON for the file: null members dropped (the Go side reads a missing member as null). */
const compact = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v === null ? undefined : v));

/* ---------- Run ---------- */

interface Vector extends Case {
  response: { status: number; headers: Record<string, string>; body: string };
  limiterKeys: string[];
  touches: { share_id: string; at: string }[];
}

const run = async (mod: PublicDeckModule, c: Case): Promise<Vector> => {
  const state = fullState(c.state);
  const touches: { share_id: string; at: string }[] = [];
  const pending: Promise<unknown>[] = [];
  const limiterKeys: string[] = [];
  const env: Record<string, unknown> = c.limited
    ? {
        SHARE_RATE_LIMITER: {
          limit: async ({ key }: { key: string }) => {
            limiterKeys.push(key);
            return { success: false };
          },
        },
      }
    : {};
  const request = new G.Request(`https://api.example.invalid${c.request.path}`, { method: c.request.method, headers: c.request.headers });
  const response = await mod.handlePublicDeck(request, env, { waitUntil: (p) => pending.push(p) }, { db: createFakeDb(state, NOW, touches), now: () => NOW });
  await Promise.all(pending);
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return { ...c, response: { status: response.status, headers, body: await response.text() }, limiterKeys, touches };
};

describe('Go deck vectors', () => {
  it('match backend/internal/decks/testdata/vectors.json', async () => {
    const modName = '../../../api/src/publicDeck.ts';
    const mod = (await import(/* @vite-ignore */ modName)) as PublicDeckModule;
    const cases = await buildCases();
    const fresh: Vector[] = [];
    for (const c of cases) fresh.push(await run(mod, c));

    // A few anchors, so a broken fake can't pass silently.
    const byName = new Map(fresh.map((v) => [v.name, v]));
    expect(byName.get('options')?.response.status).toBe(204);
    expect(byName.get('rate limited')?.limiterKeys).toEqual(['share:198.51.100.4']);
    expect(byName.get('hand-picked')?.response.status).toBe(200);
    expect(JSON.parse(byName.get('hand-picked over the cap')?.response.body ?? '{}').links).toHaveLength(400);
    expect(JSON.parse(byName.get('rule over the cap')?.response.body ?? '{}').links).toHaveLength(500);
    expect(JSON.parse(byName.get('words')?.response.body ?? '{}').links.length).toBeGreaterThan(2);
    expect(byName.get('store error on links')?.response.status).toBe(404);

    const fsName = 'node:fs';
    const fs = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync(path: string, encoding: string): string;
      writeFileSync(path: string, data: string): void;
    };
    const path = `${proc.cwd()}/backend/internal/decks/testdata/vectors.json`;
    const text = [
      '{',
      `"bases": ${compact(BASES)},`,
      '"cases": [',
      fresh.map((v) => compact(v)).join(',\n'),
      ']}',
      '',
    ].join('\n');
    if (proc.env.UPDATE_GO_VECTORS === '1') {
      fs.writeFileSync(path, text);
      return;
    }
    expect(JSON.parse(fs.readFileSync(path, 'utf8'))).toEqual(JSON.parse(text));
  });
});
