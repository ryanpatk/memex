import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { CACHE_MAX_AGE_MS, CACHE_OWNER_KEY, LEGACY_CACHE_KEY, createLocalCache, type LocalCache } from './localCache';
import { createFakeIndexedDB, createFakeStorage, fakeKeyRange, type FakeIndexedDB } from './fakeIndexedDB';
import { shareRows } from '../utils/shareRows';

const LINKS = ['links', 'list'] as const;
const NOTES = ['notes', 'list'] as const;
const DECKS = ['decks', 'list'] as const;
const COUNTS = ['item-counts'] as const;
const NOT_KEPT = ['proposals', 'list'] as const;

const A = 'user-a';
const B = 'user-b';
const T0 = Date.parse('2026-12-19T12:00:00.000Z');

const link = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `link-${String(i).padStart(6, '0')}`,
  url: `https://example.test/${i}`,
  title: `[test] ${i}`,
  // newest first by index
  created_at: new Date(T0 - i * 1000).toISOString(),
  updated_at: new Date(T0 - i * 1000).toISOString(),
  ...extra,
});
const links = (n: number) => Array.from({ length: n }, (_, i) => link(i));

const caches: LocalCache[] = [];
afterEach(() => {
  caches.splice(0).forEach((cache) => cache.dispose());
});

/** One "page load": a fresh QueryClient and cache over the same IndexedDB and localStorage. */
const visit = (
  idb: FakeIndexedDB | null,
  storage = createFakeStorage(),
  extra: { now?: () => number; schemaVersion?: number; log?: (m: string, e?: unknown) => void; writeDelayMs?: number; idle?: (run: () => void) => void } = {},
) => {
  // Rows shared by id, as useRows does: a row that didn't change keeps its identity
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, structuralSharing: shareRows<{ id: string }>((row) => row.id) } },
  });
  const cache = createLocalCache({
    queryClient,
    linksKey: LINKS,
    listKeys: [NOTES, DECKS, COUNTS],
    indexedDB: idb as unknown as IDBFactory | null,
    keyRange: fakeKeyRange as unknown as { bound(lower: string, upper: string, lowerOpen?: boolean, upperOpen?: boolean): IDBKeyRange },
    storage,
    idle: extra.idle ?? ((run) => run()),
    writeDelayMs: extra.writeDelayMs ?? 0,
    now: extra.now ?? (() => T0),
    log: extra.log ?? (() => {}),
    schemaVersion: extra.schemaVersion,
  });
  caches.push(cache);
  // What a successful fetch does (the cache only keeps data that arrived as a success)
  const arrive = (key: readonly unknown[], data: unknown) => queryClient.setQueryData(key as unknown[], data);
  return { queryClient, cache, storage, arrive };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('the legacy copy', () => {
  it('is removed from localStorage on start, whoever it belonged to', () => {
    const storage = createFakeStorage({ [LEGACY_CACHE_KEY]: '{"clientState":{"queries":[]}}', other: 'kept' });
    visit(createFakeIndexedDB(), storage);
    expect(storage.map.has(LEGACY_CACHE_KEY)).toBe(false);
    expect(storage.map.get('other')).toBe('kept');
  });
});

describe('hydration', () => {
  it('writes the lists and every link, and a hard refresh paints them before any fetch', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(30));
    first.arrive(NOTES, [{ id: 'n1', title: '[test] note' }]);
    first.arrive(COUNTS, { links: 30, notes: 1, tasks: 0, openTasks: 0, jots: 0 });
    first.arrive(NOT_KEPT, [{ id: 'p1' }]);
    first.cache.noteLinkSync({ watermark: '2026-12-19T11:59:00.000Z', lastFullSyncAt: T0 });
    await first.cache.flush();
    expect(storage.map.get(CACHE_OWNER_KEY)).toBe(A);

    // Reload: the last owner's copy is read before the session is known
    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toEqual(links(30));
    expect(second.queryClient.getQueryData(NOTES as unknown as unknown[])).toEqual([{ id: 'n1', title: '[test] note' }]);
    expect(second.queryClient.getQueryData(COUNTS as unknown as unknown[])).toMatchObject({ links: 30 });
    expect(second.queryClient.getQueryData(NOT_KEPT as unknown as unknown[])).toBeUndefined();
    expect(second.cache.linkMeta()).toEqual({ watermark: '2026-12-19T11:59:00.000Z', lastFullSyncAt: T0 });
  });

  it('writes a list change on the next task, without waiting for the links’ batch', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    // The links' batch never comes in this visit
    const first = visit(idb, storage, { writeDelayMs: 60_000, idle: () => {} });
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(3));
    first.arrive(DECKS, [{ id: 'd1', layout: { density: 'compact' } }]);
    await settle();
    // A deck's density changed, then the page is reloaded at once
    first.arrive(DECKS, [{ id: 'd1', layout: { density: 'dense' } }]);
    await settle();

    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    expect(second.queryClient.getQueryData(DECKS as unknown as unknown[])).toEqual([{ id: 'd1', layout: { density: 'dense' } }]);
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
  });

  it('round-trips 25,000 links, read back a few thousand at a time and in order', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    const many = links(25_000);
    first.arrive(LINKS, many);
    first.cache.noteLinkSync({ watermark: 'w', lastFullSyncAt: T0 });
    await first.cache.flush();
    expect(idb.store('rows').size).toBe(25_000);

    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    const back = second.queryClient.getQueryData<{ id: string }[]>(LINKS as unknown as unknown[]);
    expect(back).toHaveLength(25_000);
    expect(back?.map((row) => row.id)).toEqual(many.map((row) => row.id));
  });

  it('never overwrites what this visit already fetched', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(NOTES, [{ id: 'old' }]);
    await first.cache.flush();

    const second = visit(idb, createFakeStorage());
    second.arrive(NOTES, [{ id: 'fresh' }]);
    second.cache.setOwner(A);
    await second.cache.ready();
    expect(second.queryClient.getQueryData(NOTES as unknown as unknown[])).toEqual([{ id: 'fresh' }]);
  });

  it('waits for the owner when a read starts before the session is known', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(3));
    await first.cache.flush();

    const second = visit(idb, createFakeStorage());
    let done = false;
    const waiting = second.cache.ready().then(() => {
      done = true;
    });
    await settle();
    expect(done).toBe(false);
    second.cache.setOwner(A);
    await waiting;
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toHaveLength(3);
  });

  it('doesn’t show a copy older than a month', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    // The lists carry React Query's own time (the real clock), so this test runs on it too
    const first = visit(idb, storage, { now: () => Date.now() });
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(3));
    first.arrive(NOTES, [{ id: 'n' }]);
    await first.cache.flush();

    const later = visit(idb, storage, { now: () => Date.now() + CACHE_MAX_AGE_MS + 3_600_000 });
    later.cache.setOwner(A);
    await later.cache.ready();
    expect(later.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
    expect(later.queryClient.getQueryData(NOTES as unknown as unknown[])).toBeUndefined();
  });
});

describe('writing only what changed', () => {
  it('writes a changed row, a new row and a deletion, not the whole list', async () => {
    const idb = createFakeIndexedDB();
    const { cache, arrive, queryClient } = visit(idb);
    cache.setOwner(A);
    await cache.ready();
    const rows = links(1000);
    arrive(LINKS, rows);
    await cache.flush();
    expect(idb.puts.filter((p) => p.startsWith('rows:'))).toHaveLength(1000);

    idb.puts.length = 0;
    // Structural sharing keeps untouched rows' identity: only these are new objects
    const next = [link(-1), ...rows.slice(0, 5), { ...rows[5], title: '[test] renamed' }, ...rows.slice(7)];
    arrive(LINKS, next);
    await cache.flush();
    const rowPuts = idb.puts.filter((p) => p.startsWith('rows:'));
    expect(rowPuts).toHaveLength(2);
    expect(idb.store('rows').size).toBe(1000);
    expect([...idb.store('rows').keys()].some((key) => key.endsWith(rows[6].id))).toBe(false);
    expect(queryClient.getQueryData<unknown[]>(LINKS as unknown as unknown[])).toHaveLength(1000);
  });

  it('writes an unchanged list once', async () => {
    const idb = createFakeIndexedDB();
    const { cache, arrive } = visit(idb);
    cache.setOwner(A);
    await cache.ready();
    const decks = [{ id: 'd1' }];
    arrive(DECKS, decks);
    await cache.flush();
    arrive(DECKS, decks);
    await cache.flush();
    expect(idb.puts.filter((p) => p.startsWith('lists:'))).toHaveLength(1);
  });

  it('doesn’t trust a copy cut short: the links are read again in full, the lists still show', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(50));
    first.arrive(NOTES, [{ id: 'n' }]);
    await first.cache.flush();
    // A tab closed between two chunks: a row is missing for the meta's count
    const rows = idb.store('rows');
    rows.delete([...rows.keys()][10]);

    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
    expect(second.cache.linkMeta()).toBeNull();
    expect(second.queryClient.getQueryData(NOTES as unknown as unknown[])).toEqual([{ id: 'n' }]);
  });
});

describe('per account', () => {
  it('never shows one account’s copy to another', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(5));
    await first.cache.flush();

    const other = visit(idb, storage);
    other.cache.setOwner(B);
    await other.cache.ready();
    expect(other.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
  });

  it('drops the lists from memory on an account switch, and forgets the copy on sign-out', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const { cache, arrive, queryClient } = visit(idb, storage);
    cache.setOwner(A);
    await cache.ready();
    arrive(LINKS, links(5));
    await cache.flush();

    cache.setOwner(B);
    expect(queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
    await cache.ready();

    cache.setOwner(null);
    await settle();
    expect(storage.map.has(CACHE_OWNER_KEY)).toBe(false);
    // Signing out of B: B had nothing. A's copy is still there until A signs out
    const back = visit(idb, storage);
    back.cache.setOwner(A);
    await back.cache.ready();
    expect(back.queryClient.getQueryData(LINKS as unknown as unknown[])).toHaveLength(5);

    back.cache.setOwner(null);
    await settle();
    expect([...idb.store('rows').keys()].filter((key) => key.startsWith(A))).toHaveLength(0);
    expect([...idb.store('meta').keys()].filter((key) => key.startsWith(A))).toHaveLength(0);
  });

  it('forgets every account on clearAll', async () => {
    const idb = createFakeIndexedDB();
    const { cache, arrive } = visit(idb);
    cache.setOwner(A);
    await cache.ready();
    arrive(LINKS, links(5));
    await cache.flush();
    await cache.clearAll();
    expect(idb.store('rows').size).toBe(0);
    expect(cache.linkMeta()).toBeNull();
  });
});

describe('schema versions', () => {
  it('drops every stored copy when the schema version goes up', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage, { schemaVersion: 1 });
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(5));
    first.arrive(NOTES, [{ id: 'n' }]);
    await first.cache.flush();

    const upgraded = visit(idb, storage, { schemaVersion: 2 });
    upgraded.cache.setOwner(A);
    await upgraded.cache.ready();
    expect(upgraded.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
    expect(upgraded.queryClient.getQueryData(NOTES as unknown as unknown[])).toBeUndefined();
    expect(idb.databases.get('hypergarden-cache')?.version).toBe(2);
    expect(idb.store('rows').size).toBe(0);
  });
});

describe('when IndexedDB fails', () => {
  it('works without it: no IndexedDB at all', async () => {
    const { cache, arrive, queryClient } = visit(null);
    cache.setOwner(A);
    await cache.ready();
    arrive(LINKS, links(2));
    await cache.flush();
    expect(cache.available()).toBe(false);
    expect(queryClient.getQueryData(LINKS as unknown as unknown[])).toHaveLength(2);
  });

  it('works without it when opening fails or throws, and says so once', async () => {
    for (const breakIt of [(idb: FakeIndexedDB) => (idb.failOpen = true), (idb: FakeIndexedDB) => (idb.throwOnOpen = true)]) {
      const idb = createFakeIndexedDB();
      breakIt(idb);
      const log = vi.fn();
      const { cache, arrive } = visit(idb, createFakeStorage(), { log });
      cache.setOwner(A);
      await cache.ready();
      arrive(LINKS, links(2));
      await cache.flush();
      expect(cache.available()).toBe(false);
      expect(log).toHaveBeenCalledTimes(1);
    }
  });

  it('stops writing for the visit when a write fails, and keeps the last good copy', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const log = vi.fn();
    const first = visit(idb, storage, { log });
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(5));
    await first.cache.flush();

    idb.failWrites = true;
    first.arrive(LINKS, links(8));
    await first.cache.flush();
    first.arrive(LINKS, links(9));
    await first.cache.flush();
    expect(log).toHaveBeenCalledTimes(1);

    idb.failWrites = false;
    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toHaveLength(5);
  });

  it('a copy with a broken row isn’t shown: the app reads the network', async () => {
    const idb = createFakeIndexedDB();
    const storage = createFakeStorage();
    const first = visit(idb, storage);
    first.cache.setOwner(A);
    await first.cache.ready();
    first.arrive(LINKS, links(5));
    await first.cache.flush();
    // Garbage where a row should be
    const rows = idb.store('rows');
    rows.set([...rows.keys()][0], 'not a row');

    const second = visit(idb, storage);
    second.cache.setOwner(A);
    await second.cache.ready();
    // 4 good rows against a meta that says 5: not trusted
    expect(second.queryClient.getQueryData(LINKS as unknown as unknown[])).toBeUndefined();
  });
});
