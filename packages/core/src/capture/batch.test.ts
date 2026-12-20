import { describe, expect, it } from 'vitest';
import { captureBatch, MAX_BATCH_ITEMS, MAX_RUN_ITEMS, parseCaptureBatch, type ParsedBatch } from './batch';
import { createMemoryCaptureStore } from './memoryStore';
import { createCaptureService, type CapturedLink, type CaptureStore } from './service';
import { parseCaptureInput } from './input';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
// (ms − X epoch) << 22: invented Snowflake post ids for known instants.
const flake = (iso: string) => ((BigInt(Date.parse(iso)) - 1288834974657n) << 22n).toString();
const OPTIONS = { defaultCapturedBy: 'resync' as const, allowedCapturedBy: ['resync', 'extension'] as const, now: NOW };
const parse = (body: unknown): ParsedBatch => {
  const r = parseCaptureBatch(body, OPTIONS);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

const xItem = (id: string, savedAt?: string, extra: Record<string, unknown> = {}) => ({
  url: `https://x.com/lee_sample/status/${id}`,
  source: 'x',
  sourceId: id,
  list: 'bookmarked',
  title: 'Lee Sample (@lee_sample) on X',
  excerpt: `Invented post ${id}`,
  authorName: 'Lee Sample',
  authorHandle: 'lee_sample',
  ...(savedAt ? { savedAt } : {}),
  ...extra,
});
const ytItem = (id: string, position: number) => ({
  url: `https://www.youtube.com/watch?v=${id}`,
  source: 'youtube',
  sourceId: id,
  list: 'liked',
  title: `Invented video ${id}`,
  authorName: 'Invented Channel',
  image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  position,
});

/** Counts store calls, to prove a batch stays a few round trips. */
const counting = (store: CaptureStore) => {
  const calls: string[] = [];
  return {
    calls,
    store: new Proxy(store, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        return typeof value === 'function' ? (...args: unknown[]) => (calls.push(String(key)), value.apply(target, args)) : value;
      },
    }) as CaptureStore,
  };
};

describe('parseCaptureBatch', () => {
  it('caps the batch, defaults capturedBy to resync, and fails items one by one', () => {
    expect(parseCaptureBatch({ items: [] }, OPTIONS)).toEqual({ ok: false, error: 'items is empty' });
    expect(parseCaptureBatch({ items: Array.from({ length: MAX_BATCH_ITEMS + 1 }, (_, i) => xItem(String(1000 + i))) }, OPTIONS)).toEqual({
      ok: false,
      error: `At most ${MAX_BATCH_ITEMS} items per batch`,
    });
    expect(parseCaptureBatch([], OPTIONS).ok).toBe(false);

    const batch = parse({
      items: [xItem('1001'), { url: 'javascript:alert(1)' }, xItem('1002', '2099-01-01T00:00:00.000Z'), { ...xItem('1003'), spaceId: '6f1c2a4e-1d2b-4c3d-8e9f-0a1b2c3d4e5f' }, { ...xItem('1004'), capturedBy: 'agent' }],
    });
    expect(batch.items.map((i) => i.ok)).toEqual([true, false, false, false, false]);
    expect(batch.items[0]).toMatchObject({ ok: true, position: 0, input: { capturedBy: 'resync', lists: ['bookmarked'] } });
    expect(batch.items[2]).toMatchObject({ error: 'savedAt is in the future' });
    expect(batch.items[3]).toMatchObject({ error: 'spaceId and tagIds are not accepted in a batch' });
  });

  it('takes a run anchor no older than a day, and a whole orderBase', () => {
    expect(parse({ items: [xItem('1')], run: { startedAt: '2026-12-18T11:00:00.000Z', orderBase: -100 } }).run).toEqual({ startedAt: '2026-12-18T11:00:00.000Z', orderBase: -100 });
    expect(parse({ items: [xItem('1')], run: { startedAt: '2026-11-01T00:00:00.000Z' } }).run.startedAt).toBe(new Date(NOW).toISOString());
    expect(parseCaptureBatch({ items: [xItem('1')], run: { orderBase: 1.5 } }, OPTIONS).ok).toBe(false);
    expect(parse({ items: [{ ...xItem('1'), position: MAX_RUN_ITEMS }] }).items[0].ok).toBe(false);
  });

  it('accepts a Pinterest board as a named list', () => {
    const item = parse({ items: [{ url: 'https://www.pinterest.com/pin/4400000000000001/', lists: ['saved', 'board:Kitchen ideas'] }] }).items[0];
    expect(item).toMatchObject({ ok: true, input: { lists: ['saved', 'board:Kitchen ideas'] } });
    expect(parse({ items: [{ url: 'https://example.com', lists: ['board:'] }] }).items[0].ok).toBe(false);
    expect(parse({ items: [{ url: 'https://example.com', lists: ['board:a\u0000b'] }] }).items[0].ok).toBe(false);
  });
});

describe('captureBatch', () => {
  it('files X posts under when they were posted, never a sortIndex savedAt, in the list’s order, with no page reads', async () => {
    const store = createMemoryCaptureStore({}, () => new Date(NOW).toISOString());
    const { store: counted, calls } = counting(store);
    const [a, b, c] = [flake('2023-03-03T00:00:00.000Z'), flake('2021-02-02T00:00:00.000Z'), flake('2025-01-01T00:00:00.000Z')];
    // Bookmarked newest first; an older extension also sends X's sortIndex as savedAt, which says nothing.
    const result = await captureBatch(
      counted,
      parse({ items: [xItem(a, '2026-03-03T00:00:00.000Z'), xItem(b, '2026-02-02T00:00:00.000Z'), xItem(c)] }),
    );
    expect(result).toMatchObject({ inserted: 3, skipped: 0, errors: 0 });
    const rows = store.links as (CapturedLink & { order_index: number; updated_at: string; posted_at?: string; platform_saved_at?: string })[];
    expect(rows.map((r) => [r.source_id, r.created_at, r.updated_at, r.posted_at, r.platform_saved_at])).toEqual([
      [a, '2023-03-03T00:00:00.000Z', '2023-03-03T00:00:00.000Z', '2023-03-03T00:00:00.000Z', undefined],
      [b, '2021-02-02T00:00:00.000Z', '2021-02-02T00:00:00.000Z', '2021-02-02T00:00:00.000Z', undefined],
      [c, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z', undefined],
    ]);
    expect(rows[0].order_index).toBeLessThan(rows[1].order_index);
    expect(rows[1].order_index).toBeLessThan(rows[2].order_index);
    expect(rows.every((r) => r.captured_by === 'resync' && r.content_status === 'done' && r.excerpt)).toBe(true);
    // One candidate read, one top read, one insert: no per-item round trips and nothing fetched.
    expect(calls).toEqual(['findCandidatesMany', 'topOrderIndex', 'insertLinks']);
    expect(result.run.orderBase).toBe(1 - 1 - MAX_RUN_ITEMS);
  });

  it('skips items already saved without touching created_at or the person’s edits, only adding a new list', async () => {
    const existing: CapturedLink = {
      id: '00000000-0000-4000-8000-00000000aaaa',
      url: 'https://x.com/lee_sample/status/1002',
      title: 'My own title',
      description: 'My own note',
      favicon_url: null,
      preview_image_url: null,
      source: 'x',
      source_id: '1002',
      lists: [],
      captured_by: 'app',
      captured_client: null,
      url_key: 'x.com/lee_sample/status/1002',
      created_at: '2026-12-01T00:00:00.000Z',
    };
    const store = createMemoryCaptureStore({ links: [existing] });
    const result = await captureBatch(store, parse({ items: [xItem('1002', '2020-01-01T00:00:00.000Z')] }));
    expect(result).toMatchObject({ inserted: 0, skipped: 1, results: [{ status: 'skipped', id: existing.id, listsAdded: ['bookmarked'] }] });
    expect(store.links[0]).toMatchObject({ title: 'My own title', description: 'My own note', created_at: '2026-12-01T00:00:00.000Z', lists: ['bookmarked'] });

    // Again: nothing to add, nothing written.
    const { store: counted, calls } = counting(store);
    await captureBatch(counted, parse({ items: [xItem('1002')] }));
    expect(calls).toEqual(['findCandidatesMany']);
  });

  it('dedupes on url_key as well as source id, and inside the batch', async () => {
    const store = createMemoryCaptureStore();
    const first = await captureBatch(store, parse({ items: [xItem('1001'), { ...xItem('1001'), url: 'https://twitter.com/i/web/status/1001' }] }));
    expect(first.results.map((r) => r.status)).toEqual(['inserted', 'skipped']);
    const again = await captureBatch(store, parse({ items: [{ url: 'https://x.com/lee_sample/status/1001?s=20' }] }));
    expect(again.results[0].status).toBe('skipped');
    expect(store.links).toHaveLength(1);
  });

  it('keeps an undated list in its exact order across batches of one run, with no invented date', async () => {
    const store = createMemoryCaptureStore();
    const one = await captureBatch(store, parse({ items: [ytItem('aaaaaaaaaa1', 0), ytItem('aaaaaaaaaa2', 1)], run: { startedAt: '2026-12-18T11:59:00.000Z' } }));
    const two = await captureBatch(store, parse({ items: [ytItem('aaaaaaaaaa3', 2)], run: one.run }));
    expect(two.run).toEqual(one.run);
    const rows = store.links as (CapturedLink & { order_index: number })[];
    expect(rows.map((r) => r.created_at)).toEqual(['2026-12-18T11:59:00.000Z', '2026-12-18T11:58:59.999Z', '2026-12-18T11:58:59.998Z']);
    expect(rows.map((r) => r.order_index)).toEqual([one.run.orderBase, one.run.orderBase! + 1, one.run.orderBase! + 2]);
    // No text from the platform: nothing claims a read happened, and none was started.
    expect(rows.every((r) => r.content_status === undefined && r.excerpt === undefined)).toBe(true);
    expect(rows[0]).toMatchObject({ title: 'Invented video aaaaaaaaaa1', lists: ['liked'], captured_by: 'resync' });
  });

  it('reports a row that lost a race as the link that won', async () => {
    const store = createMemoryCaptureStore();
    const racing: CaptureStore = {
      ...store,
      findCandidatesMany: async () => [], // didn't see it…
      insertLinks: store.insertLinks,
      findCandidates: store.findCandidates,
    };
    await store.insertLink({ url: 'https://x.com/lee_sample/status/1001', title: null, description: null, favicon_url: null, preview_image_url: null, source: 'x', source_id: '1001', lists: [], captured_by: 'extension', captured_client: null, url_key: 'x.com/lee_sample/status/1001' });
    const result = await captureBatch(racing, parse({ items: [xItem('1001'), xItem('1002')] }));
    expect(result.results.map((r) => r.status)).toEqual(['skipped', 'inserted']);
    expect(store.links).toHaveLength(2);
  });
});

const pinItem = (id: string, dates: Record<string, string> = {}) => ({
  url: `https://www.pinterest.com/pin/${id}/`,
  source: 'pinterest',
  sourceId: id,
  lists: ['saved'],
  title: `Invented pin ${id}`,
  ...dates,
});

describe('the three dates in a batch', () => {
  it('files a Pinterest save under when it was saved there, from platformSavedAt or an older extension’s savedAt', async () => {
    const store = createMemoryCaptureStore({}, () => new Date(NOW).toISOString());
    await captureBatch(
      store,
      parse({
        items: [
          pinItem('4400000000000001', { platformSavedAt: '2020-03-05T18:21:33.000Z', savedAt: '2020-03-05T18:21:33.000Z' }),
          pinItem('4400000000000002', { savedAt: '2019-01-02T03:04:05.000Z' }),
          pinItem('4400000000000003', { platformSavedAt: '2018-01-01T00:00:00.000Z', postedAt: '2017-06-01T00:00:00.000Z' }),
        ],
      }),
    );
    const rows = store.links as (CapturedLink & { posted_at?: string; platform_saved_at?: string })[];
    expect(rows.map((r) => [r.created_at, r.platform_saved_at, r.posted_at])).toEqual([
      ['2020-03-05T18:21:33.000Z', '2020-03-05T18:21:33.000Z', undefined],
      ['2019-01-02T03:04:05.000Z', '2019-01-02T03:04:05.000Z', undefined],
      ['2018-01-01T00:00:00.000Z', '2018-01-01T00:00:00.000Z', '2017-06-01T00:00:00.000Z'],
    ]);
  });

  it('files an item with neither date under the run’s own time, keeping its place', async () => {
    const store = createMemoryCaptureStore({}, () => new Date(NOW).toISOString());
    const startedAt = '2026-12-18T11:00:00.000Z';
    // A post older than Snowflakes, with no legacy.created_at read; a YouTube like with a published time.
    await captureBatch(store, parse({ items: [xItem('20'), { ...ytItem('aaaaaaaaaa1', 1), postedAt: '2015-05-05T05:05:05.000Z' }], run: { startedAt } }));
    const rows = store.links as (CapturedLink & { posted_at?: string })[];
    expect(rows.map((r) => [r.created_at, r.posted_at])).toEqual([
      ['2026-12-18T11:00:00.000Z', undefined],
      ['2015-05-05T05:05:05.000Z', '2015-05-05T05:05:05.000Z'],
    ]);
  });

  it('takes a client’s postedAt for an X post only when its id says nothing', () => {
    const own = parse({ items: [{ ...xItem(flake('2023-03-03T00:00:00.000Z')), postedAt: '2010-01-01T00:00:00.000Z' }] }).items[0];
    expect(own).toMatchObject({ ok: true, input: { postedAt: '2023-03-03T00:00:00.000Z', platformSavedAt: null } });
    const old = parse({ items: [{ ...xItem('20'), postedAt: '2006-03-21T20:50:14.000Z', platformSavedAt: '2026-01-01T00:00:00.000Z' }] }).items[0];
    expect(old).toMatchObject({ ok: true, input: { postedAt: '2006-03-21T20:50:14.000Z', platformSavedAt: null } });
    expect(parse({ items: [{ ...pinItem('1'), postedAt: 'yesterday' }] }).items[0]).toMatchObject({ ok: false, error: 'postedAt must be an ISO 8601 date-time with a time zone' });
    expect(parse({ items: [{ ...pinItem('1'), platformSavedAt: '2004-01-01T00:00:00.000Z' }] }).items[0]).toMatchObject({ ok: false, error: 'platformSavedAt is before 2005-01-01' });
  });
});

describe('single capture dates', () => {
  it('files a Pinterest save under its platform time on a new link and never overwrites it on a repeat', async () => {
    const store = createMemoryCaptureStore({}, () => '2026-12-18T12:00:00.000Z');
    const service = createCaptureService(store);
    const input = (platformSavedAt: string) => {
      const r = parseCaptureInput(pinItem('2001', { platformSavedAt }), { defaultCapturedBy: 'api', allowedCapturedBy: ['extension'], now: NOW });
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    const first = await service.capture(input('2025-06-01T08:00:00.000Z'));
    expect(first.link.created_at).toBe('2025-06-01T08:00:00.000Z');
    const again = await service.capture(input('2019-01-01T00:00:00.000Z'));
    expect(again.duplicate).toBe(true);
    expect(store.links[0].created_at).toBe('2025-06-01T08:00:00.000Z');
  });

  it('saves a live X capture now, recording when the post was written', async () => {
    const store = createMemoryCaptureStore({}, () => '2026-12-18T12:00:00.000Z');
    const service = createCaptureService(store);
    const r = parseCaptureInput({ ...xItem(flake('2019-11-28T10:00:00.000Z')), savedAt: '2024-01-01T00:00:00.000Z' }, { defaultCapturedBy: 'extension', now: NOW });
    if (!r.ok) throw new Error(r.error);
    const { link } = await service.capture(r.value);
    expect(link.created_at).toBe('2026-12-18T12:00:00.000Z');
    expect(store.links[0]).toMatchObject({ posted_at: '2019-11-28T10:00:00.000Z' });
    expect(store.links[0]).not.toHaveProperty('platform_saved_at');
  });
});
