import { afterEach, describe, expect, it, vi } from 'vitest';
import { DECK_SHARE_LIMITS, DECK_SHARE_TOKEN_RE } from '../../packages/core/src/decks';
import { generateDeckShareToken, handleDeckShares, parseCreateDeckShare } from './deckShares';
import { createDb } from './db';
import worker, { type Env } from './index';
import { sha256Hex } from './mcp/auth';

const USER = '11111111-1111-4111-8111-111111111111';
const DECK = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_DECK = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SHARE_ID = '55555555-5555-4555-8555-555555555555';
const env = { SUPABASE_URL: 'https://db.example.co', SUPABASE_SERVICE_KEY: 'service-key' };
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2lnbmF0dXJl';
const NOW = new Date('2026-12-11T12:00:00Z');

/** Fake Supabase: the session's user owns DECK only; `live` lists the user's live shares by deck. */
function backend(opts: { live?: string[]; authOk?: boolean; failInsert?: boolean } = {}) {
  const calls: { method: string; path: string; params: URLSearchParams; body: unknown; headers: Headers }[] = [];
  const fetcher = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    calls.push({ method, path: url.pathname, params: url.searchParams, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
    if (url.pathname === '/auth/v1/user') {
      return opts.authOk === false ? new Response('{}', { status: 401 }) : new Response(JSON.stringify({ id: USER }));
    }
    if (url.pathname === '/rest/v1/decks') {
      const mine = url.searchParams.get('user_id') === `eq.${USER}` && url.searchParams.get('id') === `eq.${DECK}`;
      return new Response(JSON.stringify(mine ? [{ id: DECK }] : []));
    }
    if (url.pathname === '/rest/v1/deck_shares' && method === 'GET') {
      return new Response(JSON.stringify((opts.live ?? []).map((deck_id) => ({ deck_id }))));
    }
    if (url.pathname === '/rest/v1/deck_shares' && method === 'POST') {
      if (opts.failInsert) return new Response('{"message":"duplicate key value token_hash"}', { status: 500 });
      const body = JSON.parse(String(init.body));
      return new Response(JSON.stringify([{ ...body, id: SHARE_ID, created_at: NOW.toISOString(), revoked_at: null, last_viewed_at: null }]), { status: 201 });
    }
    return new Response('[]');
  });
  return { calls, fetcher: fetcher as unknown as typeof fetch };
}

const request = (body: unknown, auth: string | null = `Bearer ${JWT}`) =>
  new Request('https://api.example/deck-shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

const run = (req: Request, b: ReturnType<typeof backend>, extraEnv: Record<string, unknown> = {}) =>
  handleDeckShares(req, { ...env, ...extraEnv }, { db: createDb(env, b.fetcher), fetcher: b.fetcher, now: () => NOW });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('POST /deck-shares', () => {
  it('creates a share server-side, stores only the token’s hash and returns the token once', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    const warn = vi.spyOn(console, 'warn');
    const b = backend();
    const res = await run(request({ deckId: DECK, label: '  For   the  team ', expiresInDays: 7 }), b);
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = (await res.json()) as { success: boolean; data: { token: string; share: Record<string, unknown> } };
    expect(json.success).toBe(true);
    const { token, share } = json.data;
    expect(token).toMatch(DECK_SHARE_TOKEN_RE);
    expect(share).toStrictEqual({
      id: SHARE_ID,
      deck_id: DECK,
      label: 'For the team',
      created_at: NOW.toISOString(),
      expires_at: '2026-12-18T12:00:00.000Z',
      revoked_at: null,
      last_viewed_at: null,
    });

    const insert = b.calls.find((c) => c.path === '/rest/v1/deck_shares' && c.method === 'POST')!;
    expect(insert.body).toStrictEqual({
      deck_id: DECK,
      token_hash: await sha256Hex(token),
      label: 'For the team',
      expires_at: '2026-12-18T12:00:00.000Z',
      user_id: USER,
    });
    // The plaintext is nowhere but the response: not in any request sent, not in any log line.
    expect(JSON.stringify(b.calls.map((c) => [c.path, c.params.toString(), c.body]))).not.toContain(token);
    expect(JSON.stringify([log.mock.calls, error.mock.calls, warn.mock.calls])).not.toContain(token);
    // The session was checked by Supabase Auth with the caller's own token.
    expect(b.calls[0].path).toBe('/auth/v1/user');
    expect(b.calls[0].headers.get('Authorization')).toBe(`Bearer ${JWT}`);
    // Ownership and caps are read under the caller's user_id.
    for (const read of b.calls.filter((c) => c.method === 'GET' && c.path.startsWith('/rest/'))) {
      expect(read.params.get('user_id')).toBe(`eq.${USER}`);
    }
    const live = b.calls.find((c) => c.path === '/rest/v1/deck_shares' && c.method === 'GET')!;
    expect(live.params.get('revoked_at')).toBe('is.null');
    expect(live.params.get('or')).toBe(`(expires_at.is.null,expires_at.gt.${NOW.toISOString()})`);
  });

  it('expires in 30 days by default, never with an explicit null', async () => {
    const def = backend();
    await run(request({ deckId: DECK }), def);
    expect(def.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ label: null, expires_at: '2027-01-10T12:00:00.000Z' });
    const never = backend();
    await run(request({ deckId: DECK, label: '   ', expiresInDays: null }), never);
    expect(never.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ label: null, expires_at: null });
  });

  it('refuses callers without a session, including extension, agent and share tokens, before calling Supabase', async () => {
    for (const auth of [null, `Bearer mx_${'a'.repeat(43)}`, `Bearer mxa_${'a'.repeat(43)}`, `Bearer ${generateDeckShareToken()}`, 'Basic abc']) {
      const b = backend();
      const res = await run(request({ deckId: DECK }, auth), b);
      expect(res.status).toBe(401);
      expect(b.calls).toEqual([]);
    }
    const b = backend({ authOk: false });
    expect((await run(request({ deckId: DECK }), b)).status).toBe(401);
    expect(b.calls.map((c) => c.path)).toEqual(['/auth/v1/user']);
  });

  it('404s for a deck that isn’t the caller’s, and writes nothing', async () => {
    const b = backend();
    const res = await run(request({ deckId: OTHER_DECK }), b);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Deck not found' });
    expect(b.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('caps live shares at 5 per deck and 50 per user', async () => {
    const perDeck = backend({ live: Array(DECK_SHARE_LIMITS.perDeck).fill(DECK) });
    expect((await run(request({ deckId: DECK }), perDeck)).status).toBe(409);
    expect(perDeck.calls.some((c) => c.method === 'POST')).toBe(false);

    const fourHere = backend({ live: [...Array(DECK_SHARE_LIMITS.perDeck - 1).fill(DECK), ...Array(10).fill(OTHER_DECK)] });
    expect((await run(request({ deckId: DECK }), fourHere)).status).toBe(201);

    const perUser = backend({ live: Array(DECK_SHARE_LIMITS.perUser).fill(OTHER_DECK) });
    const res = await run(request({ deckId: DECK }), perUser);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/50 live share links/);
    expect(perUser.calls.some((c) => c.method === 'POST')).toBe(false);
    expect(perUser.calls.find((c) => c.path === '/rest/v1/deck_shares')!.params.get('limit')).toBe(String(DECK_SHARE_LIMITS.perUser + 1));
  });

  it('validates the body', async () => {
    const bad = [
      {},
      { deckId: 'not-a-uuid' },
      { deckId: DECK, expiresInDays: 1 },
      { deckId: DECK, expiresInDays: '30' },
      { deckId: DECK, expiresInDays: 365 },
      { deckId: DECK, label: 42 },
      { deckId: DECK, label: 'x'.repeat(81) },
      { deckId: DECK, user_id: '00000000-0000-4000-8000-000000000000' },
      [DECK],
      'null',
      '{nope',
    ];
    for (const body of bad) {
      const b = backend();
      expect((await run(request(body), b)).status).toBe(400);
      expect(b.calls.filter((c) => c.path.startsWith('/rest/'))).toEqual([]);
    }
    expect(parseCreateDeckShare({ deckId: DECK, label: 'é'.repeat(80) })).toMatchObject({ ok: true });
    for (const d of [7, 30, 90, null]) expect(parseCreateDeckShare({ deckId: DECK, expiresInDays: d })).toEqual({ ok: true, value: { deckId: DECK, label: null, expiresInDays: d } });
  });

  it('refuses oversized bodies with 413', async () => {
    const b = backend();
    expect((await run(request({ deckId: DECK, label: 'x'.repeat(5000) }), b)).status).toBe(413);
    expect(b.calls.filter((c) => c.path.startsWith('/rest/'))).toEqual([]);
  });

  it('rate-limits per user', async () => {
    const seen: string[] = [];
    const b = backend();
    const res = await run(request({ deckId: DECK }), b, { RATE_LIMITER: { limit: async ({ key }: { key: string }) => (seen.push(key), { success: false }) } });
    expect(res.status).toBe(429);
    expect(seen).toEqual([`deck-shares:${USER}`]);
    expect(b.calls.filter((c) => c.path.startsWith('/rest/'))).toEqual([]);
  });

  it('hides database failures behind a generic 502 that logs no token', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const b = backend({ failInsert: true });
    const res = await run(request({ deckId: DECK }), b);
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toMatch(/duplicate|token_hash/);
    const hash = (b.calls.find((c) => c.method === 'POST')!.body as { token_hash: string }).token_hash;
    expect(JSON.stringify(error.mock.calls)).not.toContain(hash);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/mxd_/);
  });

  it('answers preflights and refuses other methods', async () => {
    const b = backend();
    const pre = await run(new Request('https://api.example/deck-shares', { method: 'OPTIONS' }), b);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Methods')).toBe('POST, OPTIONS');
    expect((await run(new Request('https://api.example/deck-shares'), b)).status).toBe(405);
    expect(b.calls).toEqual([]);
  });

  it('is routed by the Worker before the access-token check', async () => {
    const b = backend();
    vi.stubGlobal('fetch', b.fetcher);
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    const res = await worker.fetch(request({ deckId: DECK, expiresInDays: null }), { ...env, SCRAPER_URL: '' } as Env, ctx);
    expect(res.status).toBe(201);
    expect(b.calls.some((c) => c.path === '/rest/v1/api_tokens')).toBe(false);
  });

  it('generates full-entropy tokens in the share shape', () => {
    const a = generateDeckShareToken();
    expect(a).toMatch(DECK_SHARE_TOKEN_RE);
    expect(generateDeckShareToken()).not.toBe(a);
  });
});
