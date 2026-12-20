import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { candidateFilters, resetCaptureDateColumns } from './store';
import { linkMatchFor } from '../../packages/core/src/capture';

const USER = '11111111-1111-4111-8111-111111111111';
const TOKEN = `mx_${'a'.repeat(43)}`;
const PROJECT = '44444444-4444-4444-8444-444444444444';
const env: Env = { SUPABASE_URL: 'https://db.example.co', SUPABASE_SERVICE_KEY: 'k', SCRAPER_URL: 'https://scraper.example' };

interface Row { [key: string]: unknown }

/**
 * Fake PostgREST holding links; records every request. `withoutDates`: a
 * database from before migration 20261220120000, which refuses an insert
 * naming posted_at or platform_saved_at as PostgREST does (PGRST204).
 */
function fakeDb(existing: Row[] = [], { withoutDates = false } = {}) {
  const links: Row[] = [...existing];
  const requests: { method: string; url: URL; body?: unknown }[] = [];
  let seq = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const method = init.method ?? 'GET';
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, url, body });
      const table = url.pathname.split('/').pop();
      if (table === 'api_tokens') return new Response(method === 'PATCH' ? null : JSON.stringify([{ id: 'tok', user_id: USER }]), { status: method === 'PATCH' ? 204 : 200 });
      if (table === 'projects') return new Response(JSON.stringify([{ id: PROJECT }]));
      if (table === 'links' && method === 'GET') {
        if (url.searchParams.get('select') === 'order_index') return new Response(JSON.stringify([{ order_index: -3 }]));
        const or = url.searchParams.get('or') ?? '';
        return new Response(JSON.stringify(links.filter((l) => or.includes(`source_id.eq."${l.source_id}"`) || or.includes(`url_key.eq."${l.url_key}"`))));
      }
      if (table === 'links' && method === 'POST') {
        const sent = (Array.isArray(body) ? body : [body]) as Row[];
        if (withoutDates && sent.some((r) => 'posted_at' in r || 'platform_saved_at' in r)) {
          return new Response(JSON.stringify({ code: 'PGRST204', message: "Could not find the 'posted_at' column of 'links' in the schema cache" }), { status: 400 });
        }
        const rows = (Array.isArray(body) ? body : [body]).map((r: Row) => ({ ...r, id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}` }));
        links.push(...rows);
        return new Response(JSON.stringify(rows), { status: 201 });
      }
      if (table === 'links' && method === 'PATCH') return new Response(null, { status: 204 });
      return new Response('[]');
    }),
  );
  return { links, requests };
}

const waitUntil = vi.fn();
const ctx = { waitUntil, passThroughOnException: () => {} } as unknown as ExecutionContext;
const post = (body: unknown) =>
  worker.fetch(new Request('https://api.example/api/capture/batch', { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${TOKEN}` } }), env, ctx);

/** When a post id says it was written. */
const postedOf = (id: string) => new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString();

const xItem = (id: string, savedAt?: string) => ({
  url: `https://x.com/lee_sample/status/${id}`,
  source: 'x',
  sourceId: id,
  list: 'bookmarked',
  excerpt: `Invented post ${id}`,
  authorHandle: 'lee_sample',
  ...(savedAt ? { savedAt } : {}),
});

afterEach(() => {
  resetCaptureDateColumns();
  vi.unstubAllGlobals();
  waitUntil.mockClear();
});

describe('POST /api/capture/batch', () => {
  it('needs the same access token as /api/capture', async () => {
    fakeDb();
    const res = await worker.fetch(new Request('https://api.example/api/capture/batch', { method: 'POST', body: '{"items":[]}' }), env, ctx);
    expect(res.status).toBe(401);
  });

  it('inserts 25 items in one write, each X post filed under when it was posted, captured_by resync, and no scraper fan-out', async () => {
    const { links, requests } = fakeDb();
    // An older extension's savedAt (decoded from X's sortIndex) is ignored on X.
    const items = Array.from({ length: 25 }, (_, i) => xItem(`18600000000000001${String(99 - i).padStart(2, "0")}`, new Date(Date.UTC(2025, 0, 25 - i)).toISOString()));
    const res = await post({ items });
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { inserted: number; skipped: number; errors: number; results: { status: string }[]; run: { orderBase: number } } };
    expect(data).toMatchObject({ inserted: 25, skipped: 0, errors: 0 });
    expect(data.results).toHaveLength(25);

    const inserts = requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/links'));
    expect(inserts).toHaveLength(1);
    const posted = postedOf('1860000000000000199');
    expect(links[0]).toMatchObject({ captured_by: 'resync', created_at: posted, updated_at: posted, posted_at: posted, user_id: USER, project_id: PROJECT });
    expect(links.every((l) => !('platform_saved_at' in l) && !('hg_saved_at' in l))).toBe(true);
    expect(links.every((l) => l.content_status === 'done')).toBe(true);
    // Every row has the same keys (a PostgREST bulk insert needs that).
    const keys = (inserts[0].body as Row[]).map((r) => Object.keys(r).sort().join(','));
    expect(new Set(keys).size).toBe(1);
    // Newest first in the manual order.
    expect((links[0].order_index as number) < (links[24].order_index as number)).toBe(true);
    // Nothing read behind the answer, no scraper call, and a small, fixed number of subrequests.
    expect(waitUntil.mock.calls.length).toBe(1); // only the token's last_used_at
    expect(requests.some((r) => r.url.hostname === 'scraper.example')).toBe(false);
    expect(requests.length).toBeLessThanOrEqual(10);
    expect(requests.every((r) => r.url.toString().length < 7500)).toBe(true);
  });

  it('skips what is already saved and says so per item, for the watermark', async () => {
    fakeDb([{ id: '00000000-0000-4000-8000-0000000000aa', url: 'https://x.com/lee_sample/status/2002', source: 'x', source_id: '2002', url_key: 'x.com/lee_sample/status/2002', lists: ['bookmarked'], created_at: '2026-01-01T00:00:00.000Z', title: 'Kept' }]);
    const res = await post({ items: [xItem('2003'), xItem('2002'), { url: 'not a url' }] });
    const { data } = (await res.json()) as { data: { inserted: number; skipped: number; errors: number; results: { status: string; id?: string; error?: string }[] } };
    expect(data).toMatchObject({ inserted: 1, skipped: 1, errors: 1 });
    expect(data.results.map((r) => r.status)).toEqual(['inserted', 'skipped', 'error']);
    expect(data.results[1].id).toBe('00000000-0000-4000-8000-0000000000aa');
  });

  it('refuses more than 25 items and a body that isn’t a batch', async () => {
    const { requests } = fakeDb();
    const res = await post({ items: Array.from({ length: 26 }, (_, i) => xItem(String(3000 + i))) });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'At most 25 items per batch' });
    expect((await post({ url: 'https://example.com' })).status).toBe(400);
    expect(requests.filter((r) => r.method === 'POST')).toEqual([]);
  });

  it('saves to a database without the date columns yet, leaving them out', async () => {
    const { links, requests } = fakeDb([], { withoutDates: true });
    const res = await post({ items: [xItem('1860000000000000301'), xItem('1860000000000000302')] });
    const { data } = (await res.json()) as { data: { inserted: number } };
    expect(data.inserted).toBe(2);
    expect(links.map((l) => l.created_at)).toEqual([postedOf('1860000000000000301'), postedOf('1860000000000000302')]);
    expect(links.every((l) => !('posted_at' in l))).toBe(true);
    // The next batch on this isolate leaves them out at once.
    await post({ items: [xItem('1860000000000000303')] });
    const inserts = requests.filter((r) => r.method === 'POST' && r.url.pathname.endsWith('/links'));
    expect(inserts.map((r) => (r.body as Row[]).some((row) => 'posted_at' in row))).toEqual([true, false, false]);
  });

  it('refuses a savedAt in the future for that item only', async () => {
    fakeDb();
    const res = await post({ items: [xItem('4001', '2999-01-01T00:00:00.000Z'), xItem('4002', '2024-01-01T00:00:00.000Z')] });
    const { data } = (await res.json()) as { data: { results: { status: string; error?: string }[] } };
    expect(data.results).toMatchObject([{ status: 'error', error: 'savedAt is in the future' }, { status: 'inserted' }]);
  });
});

describe('candidateFilters', () => {
  it('covers every match in a few short filters', () => {
    const matches = Array.from({ length: 25 }, (_, i) => linkMatchFor(`https://www.youtube.com/watch?v=abcdefghi${String(i).padStart(2, '0')}`));
    const filters = candidateFilters(matches);
    expect(filters.length).toBeGreaterThan(0);
    expect(filters.length).toBeLessThanOrEqual(6);
    expect(filters.every((f) => f.length < 6000)).toBe(true);
    for (let i = 0; i < 25; i++) expect(filters.some((f) => f.includes(`abcdefghi${String(i).padStart(2, '0')}`))).toBe(true);
  });
});
