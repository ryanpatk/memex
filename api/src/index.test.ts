import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';

const USER = '11111111-1111-4111-8111-111111111111';
const TOKEN = `mx_${'a'.repeat(43)}`;
const env: Env = { SUPABASE_URL: 'https://db.example.co', SUPABASE_SERVICE_KEY: 'k', SCRAPER_URL: '' };
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

/** Fake PostgREST: a valid token, no links yet. */
const fakeDb = (onRequest: (url: URL, init: RequestInit) => Response | undefined = () => undefined) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const custom = onRequest(url, init);
      if (custom) return custom;
      if (url.pathname.endsWith('/api_tokens')) {
        return new Response(init.method === 'PATCH' ? null : JSON.stringify([{ id: 'tok', user_id: USER }]), { status: init.method === 'PATCH' ? 204 : 200 });
      }
      return new Response('[]');
    }),
  );

const call = (path: string, init: RequestInit = {}, token = TOKEN) =>
  worker.fetch(new Request(`https://api.example${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } }), env, ctx);

afterEach(() => vi.unstubAllGlobals());

describe('memex-api routes', () => {
  it('rejects missing and malformed tokens before touching the database', async () => {
    fakeDb();
    expect((await call('/api/tags', {}, '')).status).toBe(401);
    expect((await call('/api/tags', {}, 'mx_short')).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers 400 for invalid capture bodies and ids', async () => {
    fakeDb();
    const post = (body: unknown) => call('/api/capture', { method: 'POST', body: JSON.stringify(body) });
    expect((await post({ url: 'javascript:alert(1)' })).status).toBe(400);
    expect(await (await post({ url: 'https://example.com', spaceId: 'nope' })).json()).toEqual({ success: false, error: 'spaceId must be a UUID' });
    expect((await call('/api/capture', { method: 'POST', body: '{nope' })).status).toBe(400);
    expect((await call('/api/links/not-a-uuid', { method: 'DELETE' })).status).toBe(400);
    expect((await call('/api/lookup?url=ftp://x')).status).toBe(400);
  });

  it('looks up without writing', async () => {
    fakeDb();
    const res = await call(`/api/lookup?url=${encodeURIComponent('https://youtu.be/dQw4w9WgXcQ')}`);
    expect(await res.json()).toEqual({ success: true, data: { found: false } });
    const methods = vi.mocked(fetch).mock.calls.map(([, init]) => init?.method ?? 'GET');
    expect(methods.filter((m) => m !== 'GET' && m !== 'PATCH')).toEqual([]);
  });

  it('returns 429 when the rate limiter says so', async () => {
    fakeDb();
    const limited = { ...env, RATE_LIMITER: { limit: async () => ({ success: false }) } };
    const res = await worker.fetch(new Request('https://api.example/api/tags', { headers: { Authorization: `Bearer ${TOKEN}` } }), limited, ctx);
    expect(res.status).toBe(429);
  });

  it('hides database details behind a generic 502', async () => {
    fakeDb((url) => (url.pathname.endsWith('/tags') ? new Response('{"message":"secret detail"}', { status: 500 }) : undefined));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call('/api/tags');
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });

  it('refuses oversized bodies with 413, declared or streamed', async () => {
    fakeDb();
    const big = JSON.stringify({ url: 'https://example.com', note: 'x'.repeat(70 * 1024) });
    const res = await call('/api/capture', { method: 'POST', body: big });
    expect(res.status).toBe(413);
    expect((await call('/api/links/11111111-1111-4111-8111-111111111111/spaces', { method: 'POST', body: big })).status).toBe(413);
    const writes = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(writes).toEqual([]);
  });

  it('limits each IP before looking up any token, on every route', async () => {
    fakeDb();
    const seen: string[] = [];
    const limited: Env = { ...env, IP_RATE_LIMITER: { limit: async ({ key }) => (seen.push(key), { success: false }) } };
    const req = (path: string, init: RequestInit = {}) =>
      worker.fetch(
        new Request(`https://api.example${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'CF-Connecting-IP': '203.0.113.7' } }),
        limited,
        ctx,
      );
    expect((await req('/api/tags')).status).toBe(429);
    const mcp = await req('/mcp', { method: 'POST', body: '{}' });
    expect(mcp.status).toBe(429);
    expect(await mcp.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });
    expect((await req('/agent-tokens', { method: 'POST', body: '{}' })).status).toBe(429);
    expect(seen).toEqual(['ip:203.0.113.7', 'ip:203.0.113.7', 'ip:203.0.113.7']);
    expect(fetch).not.toHaveBeenCalled();
    // CORS preflights are never limited.
    expect((await req('/api/tags', { method: 'OPTIONS' })).status).toBe(204);
  });

  it('scopes every query to the token owner and refuses another user\'s space', async () => {
    // Another user's space id: under user_id=eq.<owner> PostgREST finds nothing.
    fakeDb();
    const OTHER_SPACE = '99999999-9999-4999-8999-999999999999';
    const res = await call('/api/links/11111111-1111-4111-8111-111111111111/spaces', {
      method: 'POST',
      body: JSON.stringify({ spaceId: OTHER_SPACE, user_id: '00000000-0000-4000-8000-000000000000' }),
    });
    expect(res.status).toBe(404);
    const calls = vi.mocked(fetch).mock.calls.map(([input, init]) => ({ url: new URL(String(input)), method: init?.method ?? 'GET' }));
    const userReads = calls.filter((c) => c.method === 'GET' && !c.url.pathname.endsWith('/api_tokens'));
    expect(userReads.length).toBeGreaterThan(0);
    expect(userReads.every((c) => c.url.searchParams.get('user_id') === `eq.${USER}`)).toBe(true);
    expect(calls.some((c) => c.url.pathname.endsWith('/profile_links'))).toBe(false);
  });
});

describe('POST /api/share (the iOS Shortcut)', () => {
  const LINK_ID = '22222222-2222-4222-8222-222222222222';
  const JOT_ID = '33333333-3333-4333-8333-333333333333';
  const share = (body: unknown, token = TOKEN) => call('/api/share', { method: 'POST', body: JSON.stringify(body) }, token);
  /** Fake PostgREST that records writes; `saved` is a link already there. */
  const backend = (saved: Record<string, unknown> | null = null) => {
    const writes: { table: string; body: Record<string, unknown> }[] = [];
    fakeDb((url, init) => {
      const table = url.pathname.split('/').pop() ?? '';
      if (init.method === 'POST') {
        const body = JSON.parse(String(init.body));
        writes.push({ table, body });
        const row = { ...body, id: table === 'self_messages' ? JOT_ID : LINK_ID, created_at: '2026-12-11T12:00:00Z' };
        return new Response(JSON.stringify([row]), { status: 201 });
      }
      if (table === 'links' && saved) return new Response(JSON.stringify([saved]));
      return undefined;
    });
    return writes;
  };

  it('saves a shared URL as a link, captured by the share sheet', async () => {
    const writes = backend();
    const res = await share({ text: 'https://example.com/kyoto-guide' });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({ success: true, message: 'Saved to memex: example.com', data: { kind: 'link', duplicate: false } });
    const link = writes.find((w) => w.table === 'links')!.body;
    expect(link).toMatchObject({ url: 'https://example.com/kyoto-guide', captured_by: 'share', captured_client: 'iOS Shortcut', user_id: USER });
  });

  it('says so when the link is already saved, and writes nothing', async () => {
    const writes = backend({ id: LINK_ID, url: 'https://example.com/kyoto-guide', title: 'Kyoto guide', lists: [], url_key: null, source: null, source_id: null });
    const res = await share({ url: 'https://example.com/kyoto-guide', text: 'https://example.com/kyoto-guide' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ message: 'Already in memex: Kyoto guide', data: { kind: 'link', duplicate: true, link: { id: LINK_ID } } });
    expect(writes.filter((w) => w.table === 'links')).toEqual([]);
  });

  it('keeps a short line shared with the URL as the note', async () => {
    const writes = backend();
    await share({ text: 'Look at this https://example.com/kyoto-guide' });
    expect(writes.find((w) => w.table === 'links')!.body).toMatchObject({ description: 'Look at this' });
  });

  it('saves shared text as a jot in the Journal', async () => {
    const writes = backend();
    const res = await share({ text: 'Ask the plasterer about lime in the hallway' });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, message: 'Saved to your Journal', data: { kind: 'jot', id: JOT_ID } });
    expect(writes).toEqual([
      { table: 'self_messages', body: { body: 'Ask the plasterer about lime in the hallway', profile_id: null, captured_by: 'share', captured_client: 'iOS Shortcut', user_id: USER } },
    ]);
  });

  it('answers with a message the Shortcut can show when it can’t save', async () => {
    const writes = backend();
    const empty = await share({ text: '   ' });
    expect(empty.status).toBe(400);
    expect((await empty.json()).message).toMatch(/^Not saved: /);
    const denied = await share({ text: 'https://example.com' }, 'mx_short');
    expect(denied.status).toBe(401);
    expect((await denied.json()).message).toContain('Settings → Access tokens');
    const broken = await call('/api/share', { method: 'POST', body: '{nope' });
    expect(broken.status).toBe(400);
    expect((await broken.json()).message).toMatch(/^Not saved: /);
    expect(writes).toEqual([]);
  });

  it('keeps a plain client name and replaces anything else', async () => {
    const writes = backend();
    await share({ text: 'one', client: 'iPad Shortcut' });
    await share({ text: 'two', client: '<script>' });
    expect(writes.map((w) => w.body.captured_client)).toEqual(['iPad Shortcut', 'iOS Shortcut']);
  });
});

/* ---------- Capture answers at once; the page is read after (Milestone B1) ---------- */

type Row = Record<string, unknown> & { id: string };

/** A small PostgREST with a links table that remembers, a scraper binding, and the work handed to waitUntil. */
function world(scraper: (body: { url: string; known?: Record<string, string> }) => Promise<Response> | Response, seed: Row[] = []) {
  const links: Row[] = [...seed];
  const writes: { method: string; table: string; params: URLSearchParams; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const table = url.pathname.replace('/rest/v1/', '');
      const method = init.method ?? 'GET';
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (method !== 'GET' && table !== 'api_tokens') writes.push({ method, table, params: url.searchParams, body });
      if (table === 'api_tokens') return new Response(method === 'PATCH' ? null : JSON.stringify([{ id: 'tok', user_id: USER }]), { status: method === 'PATCH' ? 204 : 200 });
      if (table === 'projects') return new Response(JSON.stringify([{ id: 'project-1' }]));
      if (table === 'self_messages' && method === 'POST') return new Response(JSON.stringify([{ id: 'jot-1', created_at: '2026-12-13T10:00:00Z' }]), { status: 201 });
      if (table === 'links') {
        const id = url.searchParams.get('id')?.replace(/^eq\./, '');
        if (method === 'POST') {
          const row = { ...body, id: `00000000-0000-4000-8000-${String(links.length + 1).padStart(12, '0')}`, created_at: '2026-12-13T10:00:00Z' };
          links.push(row);
          return new Response(JSON.stringify([row]), { status: 201 });
        }
        if (method === 'PATCH') {
          const row = links.find((l) => l.id === id);
          if (row) Object.assign(row, body);
          return new Response(null, { status: 204 });
        }
        if (method === 'DELETE') return new Response('[]');
        if (url.searchParams.has('or')) return new Response(JSON.stringify(links)); // candidates: over-fetching is allowed
        if (id) return new Response(JSON.stringify(links.filter((l) => l.id === id)));
        return new Response('[]');
      }
      return new Response('[]');
    }),
  );
  const waited: Promise<unknown>[] = [];
  const bg = { waitUntil: (p: Promise<unknown>) => void waited.push(p), passThroughOnException: () => {} } as unknown as ExecutionContext;
  const SCRAPER = { fetch: vi.fn(async (_input: string, init?: RequestInit) => scraper(JSON.parse(String(init?.body)))) };
  const post = (path: string, body: unknown) =>
    worker.fetch(new Request(`https://api.example${path}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }), { ...env, SCRAPER }, bg);
  const settle = async () => {
    while (waited.length) await waited.shift();
  };
  const linkWrites = () => writes.filter((w) => w.table === 'links');
  return { links, writes, linkWrites, SCRAPER, post, settle };
}

const scrapedOk = (data: Record<string, unknown>) => new Response(JSON.stringify({ success: true, data }));
const POST_URL = 'https://x.com/lee_sample/status/1860000000000000001';
const AVATAR = 'https://pbs.twimg.com/profile_images/1000000000000000001/lee_normal.jpg';
const xPost = {
  title: 'Lee Sample (@lee_sample) on X',
  description: 'Limewash wants three thin coats.',
  image: '',
  logo: 'https://abs.twimg.com/favicons/twitter.3.ico',
  url: POST_URL,
  excerpt: 'Limewash wants three thin coats.',
  kind: 'x-post',
  source: 'fxtwitter',
  author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR },
};

describe('POST /api/capture: instant, enriched after the answer', () => {
  it('answers 201 before a deliberately slow scraper resolves, then writes what it read', async () => {
    let release!: (res: Response) => void;
    let resolved = false;
    const slow = new Promise<Response>((resolve) => (release = resolve)).then((res) => {
      resolved = true;
      return res;
    });
    const w = world(() => slow);

    const res = await w.post('/api/capture', { url: POST_URL, capturedBy: 'extension' });
    // The answer is here and the scraper has not answered yet
    expect(resolved).toBe(false);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { success: boolean; data: { duplicate: boolean; link: Row } };
    expect(body.data.duplicate).toBe(false);
    expect(body.data.link).toMatchObject({ url: POST_URL, title: null, content_status: 'pending', excerpt: null });
    expect(w.linkWrites().map((x) => x.method)).toEqual(['POST']);
    expect(w.linkWrites()[0].body).toMatchObject({ content_status: 'pending', user_id: USER });

    release(scrapedOk(xPost));
    await w.settle();
    expect(resolved).toBe(true);
    expect(w.SCRAPER.fetch).toHaveBeenCalledTimes(1);
    expect(w.linkWrites().map((x) => x.method)).toEqual(['POST', 'PATCH']);
    const patch = w.linkWrites()[1];
    expect(patch.params.get('user_id')).toBe(`eq.${USER}`);
    expect(patch.body).toEqual({
      excerpt: 'Limewash wants three thin coats.',
      content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'lee_sample', avatar: AVATAR }, attempts: 1, fetched_by: 'api' },
      content_status: 'done',
      content_fetched_at: expect.stringMatching(/^\d{4}-/),
      title: 'Lee Sample (@lee_sample) on X',
      description: 'Limewash wants three thin coats.',
      favicon_url: 'https://abs.twimg.com/favicons/twitter.3.ico',
    });
    // No picture was written: the only image X offers for a post with no photo is the avatar
    expect(w.links[0].preview_image_url).toBeNull();
  });

  it('fills only what is empty: a title and note the client sent are never overwritten', async () => {
    const w = world(() => scrapedOk({ ...xPost, image: 'https://pbs.twimg.com/media/Invented.jpg' }));
    const res = await w.post('/api/capture', { url: POST_URL, title: '[test] my title', note: 'why I kept it', image: 'https://example.com/mine.jpg', favicon: 'https://example.com/mine.ico' });
    expect(res.status).toBe(201);
    await w.settle();
    const patch = w.linkWrites()[1].body;
    expect(Object.keys(patch).sort()).toEqual(['content_fetched_at', 'content_meta', 'content_status', 'excerpt']);
    expect(w.links[0]).toMatchObject({ title: '[test] my title', description: 'why I kept it', preview_image_url: 'https://example.com/mine.jpg', favicon_url: 'https://example.com/mine.ico', excerpt: 'Limewash wants three thin coats.', content_status: 'done' });
  });

  it('never stores an avatar as the picture, even when the scraper offers it', async () => {
    const w = world(() => scrapedOk({ ...xPost, image: AVATAR }));
    await w.post('/api/capture', { url: POST_URL });
    await w.settle();
    expect(w.links[0].preview_image_url).toBeNull();
    expect(JSON.stringify(w.linkWrites()[1].body.content_meta)).toContain('profile_images'); // it is the author's avatar, kept there
  });

  it('keeps the capture when the scraper fails, times out or answers nonsense: status failed, attempts 1', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failures = [
      () => new Response('{"success":false,"error":"blocked"}', { status: 502 }),
      () => new Response('<html>not json</html>'),
      () => Promise.reject(new Error('binding down')),
    ];
    for (const failure of failures) {
      const w = world(failure);
      const res = await w.post('/api/capture', { url: 'https://example.com/page', title: '[test] kept' });
      expect(res.status).toBe(201);
      await w.settle();
      expect(w.linkWrites()[1].body).toEqual({ excerpt: null, content_meta: { attempts: 1, fetched_by: 'api' }, content_status: 'failed', content_fetched_at: expect.any(String) });
      expect(w.links[0]).toMatchObject({ title: '[test] kept', content_status: 'failed' });
    }
  });

  it('a database error while writing the read never reaches the client or throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = world(() => scrapedOk(xPost));
    const res = await w.post('/api/capture', { url: `${POST_URL}?s=20&token=sekrit` });
    expect(res.status).toBe(201);
    w.links.length = 0; // gone by the time the read lands (Undo)
    await expect(w.settle()).resolves.toBeUndefined();
    expect(w.linkWrites().map((x) => x.method)).toEqual(['POST']);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/sekrit|Limewash/);
  });

  it('takes the text the extension read as the excerpt and sends it to the scraper as known', async () => {
    const seen: unknown[] = [];
    const w = world((body) => {
      seen.push(body);
      // The scraper keeps the extension's text and adds the author's avatar
      return scrapedOk({ ...xPost, excerpt: body.known?.text, source: 'extension' });
    });
    const res = await w.post('/api/capture', {
      url: POST_URL,
      source: 'x',
      sourceId: '1860000000000000001',
      list: 'bookmarked',
      capturedBy: 'extension',
      title: 'Lee Sample (@lee_sample) on X',
      excerpt: '  Read on the page:   three thin coats. ',
      authorName: 'Lee Sample',
      authorHandle: 'lee_sample',
    });
    expect(res.status).toBe(201);
    expect(w.linkWrites()[0].body).toMatchObject({
      excerpt: 'Read on the page: three thin coats.',
      content_meta: { kind: 'x-post', source: 'extension', author: { name: 'Lee Sample', handle: 'lee_sample' } },
      content_status: 'pending',
      description: null,
    });
    await w.settle();
    expect(seen).toEqual([{ url: POST_URL, known: { text: 'Read on the page: three thin coats.', author_name: 'Lee Sample', author_handle: 'lee_sample' } }]);
    expect(w.links[0]).toMatchObject({ excerpt: 'Read on the page: three thin coats.', content_status: 'done', content_meta: { source: 'extension', author: { avatar: AVATAR } } });
  });

  it('refuses an excerpt that is not text', async () => {
    const w = world(() => scrapedOk(xPost));
    const res = await w.post('/api/capture', { url: POST_URL, excerpt: { html: '<b>x</b>' } });
    expect(res.status).toBe(400);
    expect(w.linkWrites()).toEqual([]);
    expect(w.SCRAPER.fetch).not.toHaveBeenCalled();
  });

  const saved = (over: Row | Record<string, unknown> = {}): Row => ({
    id: '00000000-0000-4000-8000-00000000aaaa',
    url: POST_URL,
    title: 'Lee Sample (@lee_sample) on X',
    description: null,
    favicon_url: null,
    preview_image_url: null,
    source: 'x',
    source_id: '1860000000000000001',
    lists: ['bookmarked'],
    captured_by: 'extension',
    captured_client: null,
    url_key: 'x.com/lee_sample/status/1860000000000000001',
    created_at: '2026-12-01T00:00:00Z',
    excerpt: 'Already here',
    content_meta: { kind: 'x-post', source: 'fxtwitter', attempts: 1 },
    content_status: 'done',
    content_fetched_at: '2026-12-01T00:00:05Z',
    ...over,
  });

  it('saved again: a link that is done is not read again and nothing is written', async () => {
    const w = world(() => scrapedOk(xPost), [saved()]);
    const res = await w.post('/api/capture', { url: POST_URL, list: 'bookmarked', excerpt: 'A newer reading' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { duplicate: boolean } }).data.duplicate).toBe(true);
    await w.settle();
    expect(w.SCRAPER.fetch).not.toHaveBeenCalled();
    expect(w.linkWrites()).toEqual([]);
    expect(w.links[0].excerpt).toBe('Already here');
  });

  it('saved again: a link with no text gets it, and its title and note stay', async () => {
    const old = saved({ excerpt: null, content_meta: null, content_status: null, content_fetched_at: null, description: 'my old note', preview_image_url: AVATAR });
    const w = world(() => scrapedOk(xPost), [old]);
    const res = await w.post('/api/capture', { url: POST_URL, list: 'bookmarked' });
    expect(res.status).toBe(200);
    await w.settle();
    expect(w.SCRAPER.fetch).toHaveBeenCalledTimes(1);
    expect(w.linkWrites().map((x) => x.method)).toEqual(['PATCH']);
    expect(Object.keys(w.linkWrites()[0].body).sort()).toEqual(['content_fetched_at', 'content_meta', 'content_status', 'excerpt', 'favicon_url']);
    expect(w.links[0]).toMatchObject({ excerpt: 'Limewash wants three thin coats.', content_status: 'done', title: 'Lee Sample (@lee_sample) on X', description: 'my old note' });
  });

  it('saved again after a failed read: one more try, attempts counted', async () => {
    const failed = saved({ excerpt: null, content_meta: { attempts: 1, fetched_by: 'api' }, content_status: 'failed' });
    const w = world(() => scrapedOk(xPost), [failed]);
    await w.post('/api/capture', { url: POST_URL });
    await w.settle();
    expect(w.links[0]).toMatchObject({ content_status: 'done', content_meta: { attempts: 2, source: 'fxtwitter' } });
  });
});

describe('POST /api/share: instant, enriched after the answer', () => {
  it('answers the Shortcut before the page is read, then fills the link in', async () => {
    let release!: (res: Response) => void;
    const slow = new Promise<Response>((resolve) => (release = resolve));
    const w = world(() => slow);
    const res = await w.post('/api/share', { url: 'https://walls.example/guide', text: 'https://walls.example/guide' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { message: string; data: { kind: string; duplicate: boolean; link: { id: string; title: string | null } } };
    // No title yet, so the message names the site
    expect(body.message).toBe('Saved to memex: walls.example');
    expect(body.data).toMatchObject({ kind: 'link', duplicate: false, link: { title: null } });
    expect(w.linkWrites()[0].body).toMatchObject({ captured_by: 'share', captured_client: 'iOS Shortcut', content_status: 'pending' });

    release(scrapedOk({ title: 'A guide to walls', description: 'How to limewash', image: 'https://walls.example/cover.jpg', logo: null, url: 'https://walls.example/guide', excerpt: 'Start with a damp wall.', kind: 'page', source: 'page' }));
    await w.settle();
    expect(w.links[0]).toMatchObject({
      title: 'A guide to walls',
      description: 'How to limewash',
      preview_image_url: 'https://walls.example/cover.jpg',
      excerpt: 'Start with a damp wall.',
      content_status: 'done',
      content_meta: { kind: 'page', source: 'page', attempts: 1, fetched_by: 'api' },
    });
  });

  it('shared text is still a jot and reads no page', async () => {
    const w = world(() => scrapedOk(xPost));
    const res = await w.post('/api/share', { text: 'A thought with no link in it at all' });
    expect(res.status).toBe(201);
    await w.settle();
    expect(w.SCRAPER.fetch).not.toHaveBeenCalled();
    expect(w.writes.map((x) => x.table)).toEqual(['self_messages']);
  });

  it('a page with nothing to read is skipped, not failed', async () => {
    const w = world(() => scrapedOk({ title: 'App', url: 'https://app.example/', kind: 'page', source: 'page' }));
    await w.post('/api/share', { url: 'https://app.example/' });
    await w.settle();
    expect(w.links[0]).toMatchObject({ content_status: 'skipped', title: 'App', excerpt: null });
  });
});
