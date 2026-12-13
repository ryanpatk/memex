import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateDeckShareToken } from './deckShares';
import worker, { type Env } from './index';
import { MAX_SHARED_LINKS } from './publicDeck';
import { sha256Hex } from './mcp/auth';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DECK_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DECK_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = new Date('2026-12-11T12:00:00Z');

interface Share {
  id: string;
  user_id: string;
  deck_id: string;
  token_hash: string;
  revoked_at: string | null;
  expires_at: string | null;
  last_viewed_at: string | null;
}
interface Link {
  id: string;
  user_id: string;
  url: string;
  title: string | null;
  favicon_url: string | null;
  description?: string;
  notes?: string;
  source?: string | null;
  created_at?: string;
  tag_id?: string | null;
  excerpt?: string | null;
  content_meta?: unknown;
}
interface DeckLinkRow {
  user_id: string;
  deck_id: string;
  link_id: string;
  position: number;
  created_at: string;
  hidden?: boolean;
}
interface DeckState {
  id: string;
  user_id: string;
  name: string;
  query?: unknown;
  layout?: unknown;
  color?: string | null;
  kind?: string;
}
interface ProfileLink {
  profile_id: string;
  link_id: string;
  is_super_favorite?: boolean;
  pin_position?: number | null;
}
interface State {
  shares: Share[];
  decks: DeckState[];
  links: Link[];
  deckLinks: DeckLinkRow[];
  profileLinks?: ProfileLink[];
  linkTags?: { link_id: string; tag_id: string }[];
}

const linkId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const shareId = (n: number) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;

/** A tiny PostgREST that honours the filters this route sends, so the tests check the query too. */
function fakeDb(state: State, opts: { failOn?: string; maxRows?: number } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = [];
  const eq = (params: URLSearchParams, key: string, value: string) => !params.has(key) || params.get(key) === `eq.${value}`;
  /** limit and offset, under the server's own row cap (PostgREST max_rows). */
  const page = <T,>(params: URLSearchParams, rows: T[]) => {
    const offset = Number(params.get('offset') ?? 0);
    const limit = Math.min(Number(params.get('limit') ?? Infinity), opts.maxRows ?? 1000);
    return new Response(JSON.stringify(rows.slice(offset, offset + limit)));
  };
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const method = init.method ?? 'GET';
      calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const p = url.searchParams;
      const table = url.pathname.replace('/rest/v1/', '');
      if (opts.failOn === table) return new Response('{"message":"boom"}', { status: 500 });
      if (method === 'PATCH') return new Response(null, { status: 204 });
      if (table === 'deck_shares') {
        const gt = /expires_at\.gt\.([^,)]+)/.exec(p.get('or') ?? '')?.[1];
        const rows = state.shares.filter(
          (s) =>
            eq(p, 'token_hash', s.token_hash) &&
            (p.get('revoked_at') !== 'is.null' || s.revoked_at === null) &&
            (!gt || s.expires_at === null || s.expires_at > gt),
        );
        return new Response(JSON.stringify(rows.slice(0, 1).map(({ id, user_id, deck_id, last_viewed_at }) => ({ id, user_id, deck_id, last_viewed_at }))));
      }
      if (table === 'decks') {
        const rows = state.decks.filter((d) => eq(p, 'id', d.id) && eq(p, 'user_id', d.user_id));
        // Every column, as the table has them; the route must pick what it lets out.
        return page(
          p,
          rows.sort((a, b) => byText(a.id, b.id)).map((d) => ({ id: d.id, name: d.name, query: d.query ?? null, layout: d.layout ?? {}, color: d.color ?? null, kind: d.kind ?? 'manual' })),
        );
      }
      if (table === 'links') {
        const select = p.get('select') ?? '';
        const rows = state.links
          .filter((l) => eq(p, 'user_id', l.user_id))
          .sort((a, b) => byText(a.id, b.id))
          .map((l) => ({
            id: l.id,
            url: l.url,
            title: l.title,
            description: l.description ?? null,
            favicon_url: l.favicon_url,
            source: l.source ?? null,
            created_at: l.created_at ?? '2026-11-01T00:00:00Z',
            notes: l.notes,
            // Only when asked for, as PostgREST would
            ...(select.split(',').includes('excerpt') ? { excerpt: l.excerpt ?? null } : {}),
            ...(select.split(',').includes('content_meta') ? { content_meta: l.content_meta ?? null } : {}),
            ...(select.includes('profile_links(')
              ? { profile_links: (state.profileLinks ?? []).filter((r) => r.link_id === l.id).map((r) => ({ profile_id: r.profile_id, is_super_favorite: r.is_super_favorite ?? false, pin_position: r.pin_position ?? null })) }
              : {}),
            ...(select.includes('link_tags(') ? { tag_id: l.tag_id ?? null, link_tags: (state.linkTags ?? []).filter((r) => r.link_id === l.id).map((r) => ({ tag_id: r.tag_id })) } : {}),
          }));
        return page(p, rows);
      }
      if (table === 'deck_links' && !(p.get('select') ?? '').includes('links!inner')) {
        const rows = state.deckLinks
          .filter((r) => eq(p, 'deck_id', r.deck_id) && eq(p, 'user_id', r.user_id))
          .sort((a, b) => byText(a.deck_id, b.deck_id) || byText(a.link_id, b.link_id))
          .map((r) => ({ deck_id: r.deck_id, link_id: r.link_id, position: r.position, created_at: r.created_at, hidden: r.hidden ?? false }));
        return page(p, rows);
      }
      if (table === 'deck_links') {
        const rows = state.deckLinks
          .filter((r) => eq(p, 'deck_id', r.deck_id) && eq(p, 'user_id', r.user_id) && (p.get('hidden') !== 'eq.false' || !r.hidden))
          .map((r) => {
            const link = state.links.find((l) => l.id === r.link_id && eq(p, 'links.user_id', l.user_id));
            // PostgREST returns every column of the embed it was asked for; give it extra to prove they're dropped.
            return link ? { ...r, links: { url: link.url, title: link.title, favicon_url: link.favicon_url, description: link.description, notes: link.notes } } : null;
          })
          .filter(Boolean)
          .sort((a, b) => a!.position - b!.position);
        return page(p, rows);
      }
      return new Response('[]');
    }),
  );
  return calls;
}

const env: Env = { SUPABASE_URL: 'https://db.example.co', SUPABASE_SERVICE_KEY: 'k', SCRAPER_URL: '' };

function makeCtx() {
  const waited: Promise<unknown>[] = [];
  return { ctx: { waitUntil: (p: Promise<unknown>) => waited.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext, waited };
}

async function get(token: string, opts: { env?: Env; method?: string; ip?: string } = {}) {
  const { ctx, waited } = makeCtx();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  try {
    const res = await worker.fetch(
      new Request(`https://api.example/share/decks/${token}`, { method: opts.method ?? 'GET', headers: { 'CF-Connecting-IP': opts.ip ?? '203.0.113.9' } }),
      opts.env ?? env,
      ctx,
    );
    return { res, waited, text: await res.text(), headers: Object.fromEntries(res.headers) };
  } finally {
    vi.useRealTimers();
  }
}

const SECURITY_HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
};

async function world() {
  const live = generateDeckShareToken();
  const revoked = generateDeckShareToken();
  const expired = generateDeckShareToken();
  const deckGone = generateDeckShareToken();
  const forB = generateDeckShareToken();
  const share = async (n: number, token: string, extra: Partial<Share> = {}): Promise<Share> => ({
    id: shareId(n),
    user_id: OWNER,
    deck_id: DECK_A,
    token_hash: await sha256Hex(token),
    revoked_at: null,
    expires_at: '2027-01-01T00:00:00.000Z',
    last_viewed_at: null,
    ...extra,
  });
  const state = {
    shares: [
      await share(1, live),
      await share(2, revoked, { revoked_at: '2026-12-01T00:00:00.000Z' }),
      await share(3, expired, { expires_at: '2026-12-10T00:00:00.000Z' }),
      await share(4, deckGone, { deck_id: '99999999-9999-4999-8999-999999999999' }),
      await share(5, forB, { deck_id: DECK_B, expires_at: null }),
    ],
    decks: [
      { id: DECK_A, user_id: OWNER, name: '  Morning reads ' },
      { id: DECK_B, user_id: OWNER, name: 'Deck B' },
    ],
    links: [
      { id: linkId(1), user_id: OWNER, url: 'https://example.com/one', title: 'One', favicon_url: 'https://example.com/favicon.ico', description: 'secret description', notes: 'private' },
      { id: linkId(2), user_id: OWNER, url: 'https://www.example.org/two', title: '', favicon_url: 'javascript:alert(1)' },
      { id: linkId(3), user_id: OWNER, url: 'javascript:alert(1)', title: 'Evil', favicon_url: null },
      { id: linkId(4), user_id: OWNER, url: 'data:text/html,hi', title: 'Data', favicon_url: null },
      { id: linkId(5), user_id: OWNER, url: 'https://b.example/only-in-b', title: 'B link', favicon_url: null },
      { id: linkId(6), user_id: OTHER, url: 'https://other.example/not-yours', title: 'Other user', favicon_url: null },
    ] as Link[],
    deckLinks: [
      { user_id: OWNER, deck_id: DECK_A, link_id: linkId(2), position: 2, created_at: '2026-12-01T00:00:00Z' },
      { user_id: OWNER, deck_id: DECK_A, link_id: linkId(1), position: 1, created_at: '2026-12-01T00:00:00Z' },
      { user_id: OWNER, deck_id: DECK_A, link_id: linkId(3), position: 3, created_at: '2026-12-01T00:00:00Z' },
      { user_id: OWNER, deck_id: DECK_A, link_id: linkId(4), position: 4, created_at: '2026-12-01T00:00:00Z' },
      { user_id: OWNER, deck_id: DECK_B, link_id: linkId(5), position: 1, created_at: '2026-12-01T00:00:00Z' },
      // Rows in deck A that belong to another user (impossible past the same-owner trigger; still excluded)
      { user_id: OTHER, deck_id: DECK_A, link_id: linkId(6), position: 5, created_at: '2026-12-01T00:00:00Z' },
      { user_id: OWNER, deck_id: DECK_A, link_id: linkId(6), position: 6, created_at: '2026-12-01T00:00:00Z' },
    ],
  };
  return { state, tokens: { live, revoked, expired, deckGone, forB } };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /share/decks/<token>', () => {
  it('returns exactly the deck name and each link’s title, url and icon, in order, with the security headers', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const { res, text, headers } = await get(tokens.live);
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toStrictEqual({
      name: 'Morning reads',
      links: [
        { title: 'One', url: 'https://example.com/one', favicon_url: 'https://example.com/favicon.ico' },
        // Empty title falls back to the host; a javascript: icon is dropped
        { title: 'example.org', url: 'https://www.example.org/two', favicon_url: null },
      ],
    });
    expect(Object.keys(JSON.parse(text))).toEqual(['name', 'links']);
    for (const link of JSON.parse(text).links) expect(Object.keys(link)).toEqual(['title', 'url', 'favicon_url']);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('private');
    expect(text).not.toContain(OWNER);
    expect(headers).toEqual(SECURITY_HEADERS);
  });

  it('decodes HTML entities in shared deck link titles without mutating stored rows', async () => {
    const { state, tokens } = await world();
    state.links[0].title = 'Don&#x27;t rush &amp; limewash &ndash; &amp;#x27;notes&amp;#x27;';
    fakeDb(state);
    const { res, text } = await get(tokens.live);
    expect(res.status).toBe(200);
    expect(JSON.parse(text).links[0].title).toBe(`Don't rush & limewash – 'notes'`);
  });

  it('answers revoked, expired, deleted-deck, malformed and unknown tokens with one identical 404', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const never = await get(generateDeckShareToken());
    expect(never.res.status).toBe(404);
    expect(JSON.parse(never.text)).toEqual({ success: false, error: 'Not found' });
    expect(never.headers).toEqual(SECURITY_HEADERS);
    for (const token of [tokens.revoked, tokens.expired, tokens.deckGone, 'mxd_short', `mx_${'A'.repeat(43)}`]) {
      const other = await get(token);
      expect(other.res.status).toBe(404);
      expect(other.text).toBe(never.text);
      expect(other.headers).toEqual(never.headers);
    }
  });

  it('answers a database error with the same 404, logging nothing about the token', async () => {
    const { state, tokens } = await world();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeDb(state);
    const never = await get(generateDeckShareToken());
    for (const table of ['deck_shares', 'decks', 'deck_links']) {
      fakeDb(state, { failOn: table });
      const res = await get(tokens.live);
      expect(res.res.status).toBe(404);
      expect(res.text).toBe(never.text);
      expect(res.headers).toEqual(never.headers);
    }
    const logged = JSON.stringify(errors.mock.calls);
    expect(logged).not.toContain(tokens.live);
    expect(logged).not.toContain(await sha256Hex(tokens.live));
  });

  it('refuses malformed tokens without touching the database', async () => {
    const { state } = await world();
    fakeDb(state);
    const good = generateDeckShareToken();
    for (const token of ['', 'mxd_', 'mxd_example', `mxd_${'A'.repeat(42)}`, `mxd_${'A'.repeat(44)}`, `${good}/extra`, `${good.slice(0, -1)}%21`, `mxa_${'A'.repeat(43)}`]) {
      const { res } = await get(token);
      expect(res.status).toBe(404);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never shows another deck’s links, and scopes every read to the share’s owner and deck', async () => {
    const { state, tokens } = await world();
    const calls = fakeDb(state);
    const a = JSON.parse((await get(tokens.live)).text);
    expect(a.links.map((l: { url: string }) => l.url)).not.toContain('https://b.example/only-in-b');
    expect(JSON.stringify(a)).not.toContain('other.example');

    const reads = calls.filter((c) => c.method === 'GET');
    const deck = reads.find((c) => c.url.pathname.endsWith('/decks'))!;
    expect(deck.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
    expect(deck.url.searchParams.get('id')).toBe(`eq.${DECK_A}`);
    expect(deck.url.searchParams.get('select')).toBe('id,name,query,layout');
    const links = reads.find((c) => c.url.pathname.endsWith('/deck_links'))!;
    expect(links.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
    expect(links.url.searchParams.get('deck_id')).toBe(`eq.${DECK_A}`);
    expect(links.url.searchParams.get('links.user_id')).toBe(`eq.${OWNER}`);
    expect(links.url.searchParams.get('hidden')).toBe('eq.false');
    // A hand-picked deck never reads the library
    expect(reads.some((c) => c.url.pathname.endsWith('/links'))).toBe(false);
    expect(links.url.searchParams.get('select')).toBe('position,created_at,link_id,links!inner(url,title,favicon_url)');
    const share = reads.find((c) => c.url.pathname.endsWith('/deck_shares'))!;
    expect(share.url.searchParams.get('token_hash')).toBe(`eq.${await sha256Hex(tokens.live)}`);
    expect(share.url.searchParams.get('revoked_at')).toBe('is.null');
    expect(share.url.searchParams.get('or')).toBe(`(expires_at.is.null,expires_at.gt.${NOW.toISOString()})`);
    // The plaintext token never leaves the Worker
    expect(JSON.stringify(calls.map((c) => [c.url.href, c.body]))).not.toContain(tokens.live);

    const b = JSON.parse((await get(tokens.forB)).text);
    expect(b).toStrictEqual({ name: 'Deck B', links: [{ title: 'B link', url: 'https://b.example/only-in-b', favicon_url: null }] });
  });

  it('drops a link removed from the deck at the next view (nothing cached)', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    expect(JSON.parse((await get(tokens.live)).text).links).toHaveLength(2);
    state.deckLinks = state.deckLinks.filter((r) => r.link_id !== linkId(1));
    const after = JSON.parse((await get(tokens.live)).text);
    expect(after.links.map((l: { url: string }) => l.url)).toEqual(['https://www.example.org/two']);
    // Revoking takes effect at once, too
    state.shares[0].revoked_at = NOW.toISOString();
    expect((await get(tokens.live)).res.status).toBe(404);
  });

  it('drops javascript: and data: links', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const text = (await get(tokens.live)).text;
    expect(text).not.toContain('javascript:');
    expect(text).not.toContain('data:');
  });

  it('rate-limits per IP before any lookup, after the global per-IP limiter', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const seen: string[] = [];
    const limited: Env = {
      ...env,
      IP_RATE_LIMITER: { limit: async ({ key }) => (seen.push(key), { success: true }) },
      SHARE_RATE_LIMITER: { limit: async ({ key }) => (seen.push(key), { success: false }) },
    };
    const { res, headers, text } = await get(tokens.live, { env: limited, ip: '198.51.100.4' });
    expect(res.status).toBe(429);
    expect(headers).toEqual({ ...SECURITY_HEADERS, 'retry-after': '60' });
    expect(JSON.parse(text)).toEqual({ success: false, error: 'Too many requests, slow down' });
    expect(seen).toEqual(['ip:198.51.100.4', 'share:198.51.100.4']);
    expect(fetch).not.toHaveBeenCalled();

    // The global limiter still runs first and answers with the share headers
    const ipLimited: Env = { ...env, IP_RATE_LIMITER: { limit: async () => ({ success: false }) }, SHARE_RATE_LIMITER: { limit: async () => { throw new Error('should not run'); } } };
    const first = await get(tokens.live, { env: ipLimited });
    expect(first.res.status).toBe(429);
    expect(first.headers).toEqual({ ...SECURITY_HEADERS, 'retry-after': '60' });
    expect(fetch).not.toHaveBeenCalled();

    // A broken limiter fails open
    const broken: Env = { ...env, SHARE_RATE_LIMITER: { limit: async () => { throw new Error('down'); } } };
    expect((await get(tokens.live, { env: broken })).res.status).toBe(200);
  });

  it('answers preflights and refuses other methods, with the same headers', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const pre = await get(tokens.live, { method: 'OPTIONS' });
    expect(pre.res.status).toBe(204);
    expect(pre.headers).toEqual(SECURITY_HEADERS);
    for (const method of ['POST', 'HEAD', 'DELETE']) {
      const res = await get(tokens.live, { method });
      expect(res.res.status).toBe(405);
      expect(res.headers).toMatchObject(SECURITY_HEADERS);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('records a view at most once a minute, without waiting for it', async () => {
    const { state, tokens } = await world();
    const calls = fakeDb(state);
    const first = await get(tokens.live);
    expect(first.waited).toHaveLength(1);
    await Promise.all(first.waited);
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.url.pathname).toBe('/rest/v1/deck_shares');
    expect(patch.url.searchParams.get('id')).toBe(`eq.${shareId(1)}`);
    expect(patch.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
    expect(patch.body).toEqual({ last_viewed_at: NOW.toISOString() });

    state.shares[0].last_viewed_at = new Date(NOW.getTime() - 30_000).toISOString();
    const recent = await get(tokens.live);
    expect(recent.res.status).toBe(200);
    expect(recent.waited).toHaveLength(0);

    state.shares[0].last_viewed_at = new Date(NOW.getTime() - 61_000).toISOString();
    expect((await get(tokens.live)).waited).toHaveLength(1);
  });

  it('serves the share even when recording the view fails', async () => {
    const { state, tokens } = await world();
    fakeDb(state);
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => (init?.method === 'PATCH' ? new Response('{}', { status: 500 }) : original(input, init)));
    const { res, waited } = await get(tokens.live);
    expect(res.status).toBe(200);
    await expect(Promise.all(waited)).resolves.toBeDefined();
  });
});

/* ---------- Decks with a rule (rule matches + added by hand − hidden) ---------- */

const DECK_R = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DECK_S = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DECK_F = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const DECK_L = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const SPACE = '77777777-7777-4777-8777-777777777777';
const TAG = '88888888-8888-4888-8888-888888888888';

async function ruleWorld() {
  const tokens = { ramen: generateDeckShareToken(), space: generateDeckShareToken(), follows: generateDeckShareToken(), loose: generateDeckShareToken() };
  const share = async (n: number, token: string, deck_id: string): Promise<Share> => ({
    id: shareId(n), user_id: OWNER, deck_id, token_hash: await sha256Hex(token), revoked_at: null, expires_at: null, last_viewed_at: null,
  });
  const link = (n: number, user_id: string, url: string, title: string, created_at: string, extra: Partial<Link> = {}): Link => ({
    id: linkId(n), user_id, url, title, favicon_url: null, created_at, ...extra,
  });
  const state: State = {
    shares: [await share(1, tokens.ramen, DECK_R), await share(2, tokens.space, DECK_S), await share(3, tokens.follows, DECK_F), await share(4, tokens.loose, DECK_L)],
    decks: [
      { id: DECK_R, user_id: OWNER, name: 'Ramen', kind: 'smart', color: '#aabbcc', query: { words: ['ramen'], exclude: ['instant', 'unspoken-word'] } },
      { id: DECK_S, user_id: OWNER, name: 'Kitchen', kind: 'smart', query: { filters: { spaces: [SPACE] } }, layout: { from_space: SPACE } },
      { id: DECK_F, user_id: OWNER, name: 'Follows ramen', kind: 'smart', query: { decks: [DECK_R], sites: ['noodles.example'] } },
      { id: DECK_L, user_id: OWNER, name: 'Loose', kind: 'smart', query: { in: 'loose' } },
      // Another user's deck with the same rule: never read
      { id: 'abababab-abab-4bab-8bab-abababababab', user_id: OTHER, name: 'Ramen', kind: 'smart', query: { words: ['other'] } },
    ],
    links: [
      link(1, OWNER, 'https://noodles.example/old', 'Old ramen shop', '2026-10-01T00:00:00Z'),
      link(2, OWNER, 'https://noodles.example/new', 'New ramen shop', '2026-12-01T00:00:00Z', { favicon_url: 'https://noodles.example/icon.png' }),
      link(3, OWNER, 'https://broth.example/mid', 'Broth notes', '2026-11-01T00:00:00Z', { description: 'ramen broth, slowly', notes: 'private' }),
      link(4, OWNER, 'https://hidden.example/secret-ramen', 'Ramen left out', '2026-11-15T00:00:00Z'),
      link(5, OWNER, 'https://bread.example/sourdough', 'Sourdough', '2026-09-01T00:00:00Z'),
      link(6, OWNER, 'https://cup.example/instant', 'Instant ramen', '2026-11-20T00:00:00Z'),
      link(7, OWNER, 'javascript:alert("ramen")', 'ramen script', '2026-11-25T00:00:00Z'),
      link(8, OTHER, 'https://other.example/ramen', 'Another user’s ramen', '2026-12-05T00:00:00Z'),
      link(9, OWNER, 'https://knives.example/gyuto', 'Knife', '2026-08-01T00:00:00Z'),
      link(10, OWNER, 'https://pans.example/steel', 'Pan', '2026-08-02T00:00:00Z', { tag_id: TAG }),
    ],
    deckLinks: [
      // Added by hand; doesn't match the rule
      { user_id: OWNER, deck_id: DECK_R, link_id: linkId(5), position: 1, created_at: '2026-12-01T00:00:00Z' },
      // Left out of the rule's matches
      { user_id: OWNER, deck_id: DECK_R, link_id: linkId(4), position: 0, created_at: '2026-12-01T00:00:00Z', hidden: true },
      // Another user's link in the owner's deck (impossible past the trigger; still excluded)
      { user_id: OWNER, deck_id: DECK_R, link_id: linkId(8), position: 2, created_at: '2026-12-01T00:00:00Z' },
    ],
    profileLinks: [
      { profile_id: SPACE, link_id: linkId(9) },
      { profile_id: SPACE, link_id: linkId(10), is_super_favorite: true, pin_position: 1 },
      { profile_id: SPACE, link_id: linkId(1) },
      // Another user's link filed in the same space id
      { profile_id: SPACE, link_id: linkId(8) },
    ],
    linkTags: [],
  };
  return { state, tokens };
}

/** Every key anywhere in a JSON value. */
const keysDeep = (value: unknown, found = new Set<string>()): Set<string> => {
  if (Array.isArray(value)) value.forEach((entry) => keysDeep(entry, found));
  else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      found.add(key);
      keysDeep(entry, found);
    }
  }
  return found;
};

describe('GET /share/decks/<token> for a deck with a rule', () => {
  it('returns the deck’s current cards: hand-added first, then matches newest saved first', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    const { res, text, headers } = await get(tokens.ramen);
    expect(res.status).toBe(200);
    expect(headers).toEqual(SECURITY_HEADERS);
    expect(JSON.parse(text)).toStrictEqual({
      name: 'Ramen',
      links: [
        // Added by hand, though it doesn't match
        { title: 'Sourdough', url: 'https://bread.example/sourdough', favicon_url: null },
        { title: 'New ramen shop', url: 'https://noodles.example/new', favicon_url: 'https://noodles.example/icon.png' },
        // Matched by its description
        { title: 'Broth notes', url: 'https://broth.example/mid', favicon_url: null },
        { title: 'Old ramen shop', url: 'https://noodles.example/old', favicon_url: null },
      ],
    });
  });

  it('follows the rule at each view (nothing cached)', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    state.links.push({ id: linkId(11), user_id: OWNER, url: 'https://fresh.example/ramen', title: 'Fresh', favicon_url: null, created_at: '2026-12-10T00:00:00Z' });
    const urls = JSON.parse((await get(tokens.ramen)).text).links.map((l: { url: string }) => l.url);
    expect(urls.slice(0, 2)).toEqual(['https://bread.example/sourdough', 'https://fresh.example/ramen']);
  });

  it('never shows a hidden card, another user’s card, an excluded match or a non-http(s) link', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    const text = (await get(tokens.ramen)).text;
    expect(text).not.toContain('hidden.example');
    expect(text).not.toContain('other.example');
    expect(text).not.toContain('cup.example');
    expect(text).not.toContain('javascript:');
    expect(text).not.toContain('private');
    expect(text).not.toContain(OWNER);
  });

  it('never shows a hidden row of a hand-picked deck either', async () => {
    const { state, tokens } = await world();
    state.deckLinks.find((r) => r.link_id === linkId(1) && r.deck_id === DECK_A)!.hidden = true;
    fakeDb(state);
    const body = JSON.parse((await get(tokens.live)).text);
    expect(body.links.map((l: { url: string }) => l.url)).toEqual(['https://www.example.org/two']);
  });

  it('lets out no rule, search words, colour, kind or ids: exactly name and links, each exactly title, url and icon', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    for (const token of [tokens.ramen, tokens.space, tokens.follows, tokens.loose]) {
      const { res, text } = await get(token);
      expect(res.status).toBe(200);
      const body = JSON.parse(text);
      expect(Object.keys(body)).toEqual(['name', 'links']);
      expect(body.links.length).toBeGreaterThan(0);
      for (const link of body.links) expect(Object.keys(link)).toEqual(['title', 'url', 'favicon_url']);
      expect([...keysDeep(body)].sort()).toEqual(['favicon_url', 'links', 'name', 'title', 'url']);
      for (const secret of ['query', 'filters', 'words', 'exclude', 'unspoken-word', '"hidden"', 'kind', 'smart', 'color', '#aabbcc', 'layout', 'from_space', SPACE, DECK_R, 'description', 'slowly', 'created_at', 'source']) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('scopes every read to the share’s owner, with named columns', async () => {
    const { state, tokens } = await ruleWorld();
    const calls = fakeDb(state);
    await get(tokens.follows);
    const reads = calls.filter((c) => c.method === 'GET');
    expect(reads.map((c) => c.url.pathname.replace('/rest/v1/', ''))).toEqual(['deck_shares', 'decks', 'decks', 'decks', 'deck_links', 'deck_links', 'links', 'links']);
    for (const read of reads.slice(1)) {
      expect(read.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
      expect(read.url.searchParams.get('select')).not.toContain('*');
    }
    const selects = new Set(reads.slice(1).map((c) => `${c.url.pathname.replace('/rest/v1/', '')}: ${c.url.searchParams.get('select')}`));
    expect([...selects]).toEqual(['decks: id,name,query,layout', 'deck_links: deck_id,link_id,position,created_at,hidden', // Another of the owner's decks follows a space, so spaces ride along under the owner's links
      'links: id,url,title,description,favicon_url,source,created_at,excerpt,content_meta,profile_links(profile_id,is_super_favorite,pin_position)',
    ]);
    expect(JSON.stringify(calls.map((c) => [c.url.href, c.body]))).not.toContain(tokens.follows);
  });

  it('reads only what the rule needs', async () => {
    const { state, tokens } = await ruleWorld();
    const calls = fakeDb(state);
    await get(tokens.ramen);
    const reads = calls.filter((c) => c.method === 'GET');
    // A plain rule: this deck's rows only, no other decks, no spaces, no tags
    expect(reads.filter((c) => c.url.pathname.endsWith('/decks'))).toHaveLength(1);
    expect(reads.filter((c) => c.url.pathname.endsWith('/deck_links')).every((c) => c.url.searchParams.get('deck_id') === `eq.${DECK_R}`)).toBe(true);
    // Its rule has words, and words are looked for in a link's fetched text too
    expect(reads.find((c) => c.url.pathname.endsWith('/links'))!.url.searchParams.get('select')).toBe('id,url,title,description,favicon_url,source,created_at,excerpt,content_meta');

    calls.length = 0;
    await get(tokens.space);
    const links = calls.find((c) => c.url.pathname.endsWith('/links'))!;
    expect(links.url.searchParams.get('select')).toBe('id,url,title,description,favicon_url,source,created_at,profile_links(profile_id,is_super_favorite,pin_position)');
    expect(links.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
  });

  it('shares a deck made from a space: what’s filed there, its pins first, never another user’s', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    const body = JSON.parse((await get(tokens.space)).text);
    expect(body).toStrictEqual({
      name: 'Kitchen',
      links: [
        { title: 'Pan', url: 'https://pans.example/steel', favicon_url: null },
        { title: 'Old ramen shop', url: 'https://noodles.example/old', favicon_url: null },
        { title: 'Knife', url: 'https://knives.example/gyuto', favicon_url: null },
      ],
    });
  });

  it('works out a rule that follows another deck or asks for loose cards, hidden rows still left out', async () => {
    const { state, tokens } = await ruleWorld();
    fakeDb(state);
    const follows = JSON.parse((await get(tokens.follows)).text);
    // What the Ramen deck shows, on noodles.example
    expect(follows.links.map((l: { url: string }) => l.url)).toEqual(['https://noodles.example/new', 'https://noodles.example/old']);
    const loose = JSON.parse((await get(tokens.loose)).text).links.map((l: { url: string }) => l.url);
    // In no deck: the hidden one and the excluded one are in none; the filed and matched ones are in one
    expect(loose).toEqual(['https://cup.example/instant', 'https://hidden.example/secret-ramen']);
    expect(JSON.stringify(loose)).not.toContain('other.example');
  });

  it('matches by tag when the rule asks, reading tags only under the owner’s links', async () => {
    const { state, tokens } = await ruleWorld();
    state.decks[0].query = { filters: { tagIds: [TAG] } };
    state.deckLinks = [];
    state.linkTags = [{ link_id: linkId(9), tag_id: TAG }, { link_id: linkId(8), tag_id: TAG }];
    const calls = fakeDb(state);
    const body = JSON.parse((await get(tokens.ramen)).text);
    expect(body.links.map((l: { url: string }) => l.url)).toEqual(['https://pans.example/steel', 'https://knives.example/gyuto']);
    expect(calls.find((c) => c.url.pathname.endsWith('/links'))!.url.searchParams.get('select')).toBe('id,url,title,description,favicon_url,source,created_at,tag_id,link_tags(tag_id)');
  });

  it(`returns at most ${MAX_SHARED_LINKS} links, reading past the database’s row cap`, async () => {
    expect(MAX_SHARED_LINKS).toBe(500);
    const { state, tokens } = await ruleWorld();
    state.deckLinks = [];
    state.links = Array.from({ length: 1234 }, (_, i) => ({
      id: linkId(1000 + i),
      user_id: OWNER,
      url: `https://many.example/ramen/${i}`,
      title: `Ramen ${i}`,
      favicon_url: null,
      created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
    }));
    const calls = fakeDb(state, { maxRows: 300 });
    const body = JSON.parse((await get(tokens.ramen)).text);
    expect(body.links).toHaveLength(MAX_SHARED_LINKS);
    // Newest first: the newest lies past the first pages, so every page was read
    expect(body.links[0].url).toBe('https://many.example/ramen/1233');
    expect(body.links[499].url).toBe('https://many.example/ramen/734');
    expect(calls.filter((c) => c.url.pathname.endsWith('/links')).map((c) => c.url.searchParams.get('offset'))).toEqual(['0', '300', '600', '900', '1200', '1234']);
  });

  it('caps a hand-picked deck too', async () => {
    const { state, tokens } = await world();
    state.links = Array.from({ length: 620 }, (_, i) => ({ id: linkId(2000 + i), user_id: OWNER, url: `https://picked.example/${i}`, title: `Picked ${i}`, favicon_url: null }));
    state.deckLinks = state.links.map((l, i) => ({ user_id: OWNER, deck_id: DECK_A, link_id: l.id, position: i + 1, created_at: '2026-12-01T00:00:00Z' }));
    fakeDb(state);
    const body = JSON.parse((await get(tokens.live)).text);
    expect(body.links).toHaveLength(MAX_SHARED_LINKS);
    expect(body.links[0].url).toBe('https://picked.example/0');
    expect(body.links[499].url).toBe('https://picked.example/499');
  });

  it('answers a database error while working out a rule with the same 404', async () => {
    const { state, tokens } = await ruleWorld();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fakeDb(state);
    const never = await get(generateDeckShareToken());
    for (const table of ['decks', 'deck_links', 'links']) {
      fakeDb(state, { failOn: table });
      const res = await get(tokens.follows);
      expect(res.res.status).toBe(404);
      expect(res.text).toBe(never.text);
      expect(res.headers).toEqual(never.headers);
    }
  });

  it('treats a broken stored rule as no rule (a hand-picked deck)', async () => {
    const { state, tokens } = await ruleWorld();
    state.decks[0].query = { filters: 'nonsense', words: 7 };
    const calls = fakeDb(state);
    const body = JSON.parse((await get(tokens.ramen)).text);
    expect(body.links.map((l: { url: string }) => l.url)).toEqual(['https://bread.example/sourdough']);
    expect(calls.some((c) => c.url.pathname.endsWith('/links'))).toBe(false);
  });

  /* ---------- Rules that ask about what a link says (Milestone B1) ---------- */

  const POSTS = [
    { n: 11, url: 'https://x.com/lee_sample/status/1860000000000000001', title: 'Lee Sample (@lee_sample) on X', at: '2026-12-02T00:00:00Z', excerpt: 'Limewash wants three thin coats.', content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'Lee_Sample', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' }, quoted: { text: 'quoted-secret words', author_handle: 'dana_example' } } },
    // An older row: no content yet, the handle is only in the address
    { n: 12, url: 'https://twitter.com/lee_sample/status/1860000000000000002', title: 'An older post', at: '2026-12-01T00:00:00Z' },
    { n: 13, url: 'https://x.com/sam_invented/status/1860000000000000003', title: 'Sam Invented (@sam_invented) on X', at: '2026-12-03T00:00:00Z', excerpt: 'A good tool disappears.', content_meta: { kind: 'x-post', source: 'extension', author: { name: 'Sam Invented', handle: 'sam_invented' } } },
    // A page whose only mention of the word is in its fetched text
    { n: 14, url: 'https://walls.example/guide', title: 'A guide to walls', at: '2026-11-30T00:00:00Z', excerpt: 'Start with limewash on a damp wall.', content_meta: { kind: 'page', source: 'page' } },
  ];

  async function contentWorld(query: unknown) {
    const { state, tokens } = await ruleWorld();
    state.decks[0].query = query;
    state.deckLinks = [];
    for (const post of POSTS) {
      state.links.push({ id: linkId(post.n), user_id: OWNER, url: post.url, title: post.title, favicon_url: null, created_at: post.at, excerpt: post.excerpt, content_meta: post.content_meta });
    }
    // Another user's post by the same author: never read
    state.links.push({ id: linkId(20), user_id: OTHER, url: 'https://x.com/lee_sample/status/1860000000000000009', title: 'Not the owner’s', favicon_url: null, created_at: '2026-12-04T00:00:00Z' });
    return { state, token: tokens.ramen };
  }

  const urlsOf = (text: string) => (JSON.parse(text) as { links: { url: string }[] }).links.map((l) => l.url);

  it('works out from:@handle, for new rows by their author and old rows by the address', async () => {
    const { state, token } = await contentWorld({ authors: ['lee_sample'] });
    const calls = fakeDb(state);
    const { res, text } = await get(token);
    expect(res.status).toBe(200);
    expect(urlsOf(text)).toEqual([POSTS[0].url, POSTS[1].url]);
    // The author is read; the text isn't needed for this rule
    expect(calls.find((c) => c.url.pathname.endsWith('/links'))!.url.searchParams.get('select')).toBe('id,url,title,description,favicon_url,source,created_at,content_meta');
  });

  it('works out type:post and words found only in a link’s fetched text', async () => {
    const posts = await contentWorld({ kinds: ['post'] });
    fakeDb(posts.state);
    expect(urlsOf((await get(posts.token)).text)).toEqual([POSTS[2].url, POSTS[0].url, POSTS[1].url]);

    const words = await contentWorld({ words: ['limewash'] });
    fakeDb(words.state);
    expect(urlsOf((await get(words.token)).text)).toEqual([POSTS[0].url, POSTS[3].url]);
  });

  it('never lets a link’s text, author or content details out: the answer is still name and links of title, url and icon', async () => {
    for (const query of [{ authors: ['lee_sample'] }, { kinds: ['post'] }, { words: ['limewash'] }]) {
      const { state, token } = await contentWorld(query);
      fakeDb(state);
      const { text } = await get(token);
      const body = JSON.parse(text);
      expect(Object.keys(body)).toEqual(['name', 'links']);
      expect(body.links.length).toBeGreaterThan(0);
      for (const link of body.links) expect(Object.keys(link)).toEqual(['title', 'url', 'favicon_url']);
      expect([...keysDeep(body)].sort()).toEqual(['favicon_url', 'links', 'name', 'title', 'url']);
      for (const secret of ['excerpt', 'content_meta', 'content_status', 'author', 'avatar', 'pbs.twimg.com', 'fxtwitter', 'quoted', 'quoted-secret', 'thin coats', 'damp wall', 'x-post', 'handle']) {
        expect(text).not.toContain(secret);
      }
    }
  });
});
