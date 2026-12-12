import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateDeckShareToken } from './deckShares';
import worker, { type Env } from './index';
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
}
interface DeckLinkRow {
  user_id: string;
  deck_id: string;
  link_id: string;
  position: number;
  created_at: string;
}

const linkId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const shareId = (n: number) => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;

/** A tiny PostgREST that honours the filters this route sends, so the tests check the query too. */
function fakeDb(state: { shares: Share[]; decks: { id: string; user_id: string; name: string }[]; links: Link[]; deckLinks: DeckLinkRow[] }, opts: { failOn?: string } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = [];
  const eq = (params: URLSearchParams, key: string, value: string) => !params.has(key) || params.get(key) === `eq.${value}`;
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
        return new Response(JSON.stringify(rows.map((d) => ({ name: d.name }))));
      }
      if (table === 'deck_links') {
        const rows = state.deckLinks
          .filter((r) => eq(p, 'deck_id', r.deck_id) && eq(p, 'user_id', r.user_id))
          .map((r) => {
            const link = state.links.find((l) => l.id === r.link_id && eq(p, 'links.user_id', l.user_id));
            // PostgREST returns every column of the embed it was asked for; give it extra to prove they're dropped.
            return link ? { ...r, links: { url: link.url, title: link.title, favicon_url: link.favicon_url, description: link.description, notes: link.notes } } : null;
          })
          .filter(Boolean)
          .sort((a, b) => a!.position - b!.position);
        return new Response(JSON.stringify(rows));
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
    expect(deck.url.searchParams.get('select')).toBe('name');
    const links = reads.find((c) => c.url.pathname.endsWith('/deck_links'))!;
    expect(links.url.searchParams.get('user_id')).toBe(`eq.${OWNER}`);
    expect(links.url.searchParams.get('deck_id')).toBe(`eq.${DECK_A}`);
    expect(links.url.searchParams.get('links.user_id')).toBe(`eq.${OWNER}`);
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
