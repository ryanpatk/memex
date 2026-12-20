import { hashKey, notifyManager, type QueryClient } from '@tanstack/react-query';
import { sortLinksNewestFirst } from '@memex/core';

/*
 * This browser's copy of the library (docs/scale-20k.md): IndexedDB, so a
 * reload or a hard refresh paints every card at once instead of starting
 * empty. localStorage held it before and silently stopped saving past about
 * 3,500 links (its ~5 MB quota); this holds 25,000+ (10–25 MB) comfortably.
 *
 * - Per account: every entry is under its user's id. Signing out forgets that
 *   account's copy; another account never sees it.
 * - Links are kept one row per entry, so a delta (linkSync.ts) writes only
 *   the rows that changed; the other lists are one entry each. The links'
 *   meta (the watermark the delta starts from, the row count) is written in
 *   the same transaction as the last rows, so a copy cut short by a closed
 *   tab is noticed on the way back in and read again in full.
 * - A cache, never the truth: any failure (private browsing, a corrupt
 *   database, a full disk, a browser without IndexedDB) leaves the app
 *   working from the network, as if this were empty.
 * - CACHE_SCHEMA_VERSION is the database's version: bumping it throws every
 *   stored copy away on the next open.
 *
 * Zero dependencies: the browser's own `indexedDB`, injectable for tests.
 */

export const CACHE_DB_NAME = 'hypergarden-cache';
/** Bump when what's stored changes shape: every copy is dropped on the next open. */
export const CACHE_SCHEMA_VERSION = 1;
/** Where React Query's copy used to live (one JSON blob in localStorage). Removed on start. */
export const LEGACY_CACHE_KEY = 'EX_P02_REACT_QUERY_OFFLINE_CACHE';
/** The account whose copy to start reading before the session is known (a hard refresh). */
export const CACHE_OWNER_KEY = 'hypergarden.cache.owner';
/** A copy older than this isn't shown: it is read again from scratch. */
export const CACHE_MAX_AGE_MS = 30 * 24 * 3_600_000;

const ROWS = 'rows';
const LISTS = 'lists';
const META = 'meta';
const STORES = [ROWS, LISTS, META] as const;
const SEP = '\u0001';
const END = '￿';
const LINKS_TABLE = 'links';
const OPEN_TIMEOUT_MS = 3_000;
/** The longest a sync waits for the copy to be read back before reading the network alone. */
const READY_TIMEOUT_MS = 4_000;
const READ_CHUNK = 4_000;
const WRITE_CHUNK = 1_500;
const WRITE_DELAY_MS = 800;

/** What the links' copy is complete up to (linkSync.ts), kept beside its rows. */
export interface LinkCacheMeta {
  watermark: string | null;
  lastFullSyncAt: number | null;
}

interface StoredLinkMeta extends LinkCacheMeta {
  version: number;
  rowCount: number;
  savedAt: number;
}

interface StoredList {
  key: readonly unknown[];
  data: unknown;
  updatedAt: number;
}

interface Row {
  id: string;
  created_at: string;
}

interface Snapshot {
  lists: StoredList[];
  links: { rows: Row[]; meta: StoredLinkMeta } | null;
}

type KeyRangeFactory = { bound(lower: string, upper: string, lowerOpen?: boolean, upperOpen?: boolean): IDBKeyRange };
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface LocalCacheOptions {
  queryClient: QueryClient;
  /** The links list's query key: kept row by row. */
  linksKey: readonly unknown[];
  /** The other lists kept whole. */
  listKeys: readonly (readonly unknown[])[];
  /** The browser's `indexedDB` (default); null: no copy at all. */
  indexedDB?: IDBFactory | null;
  keyRange?: KeyRangeFactory | null;
  /** localStorage (default): the last owner, and the old copy to remove. */
  storage?: StorageLike | null;
  /** Runs a write when the page is idle (default requestIdleCallback; tests: at once). */
  idle?: (run: () => void) => void;
  writeDelayMs?: number;
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
  /** CACHE_SCHEMA_VERSION (default); tests bump it. */
  schemaVersion?: number;
}

export interface LocalCache {
  /** Whose copy is shown and kept (SessionContext): null when signed out. Switching drops the last one's lists from memory; signing out forgets its copy. */
  setOwner(userId: string | null): void;
  owner(): string | null;
  /** Resolves once the owner's copy has been put in the cache (or there was none, or it failed, or it took too long). */
  ready(): Promise<void>;
  /** What the links in the cache are complete up to; null when unknown (read everything). */
  linkMeta(): LinkCacheMeta | null;
  /** A link sync finished: its watermark is written with the rows it produced. */
  noteLinkSync(meta: LinkCacheMeta): void;
  /** Writes what's waiting now. */
  flush(): Promise<void>;
  /** Forgets this device's copy for every account (dev data switch, a reset). */
  clearAll(): Promise<void>;
  /** False once IndexedDB turned out to be unavailable or broken; null before it's been tried. */
  available(): boolean | null;
  /** Stops listening (tests). */
  dispose(): void;
}

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && typeof (value as Row).id === 'string' && typeof (value as Row).created_at === 'string';

const isStoredList = (value: unknown): value is StoredList =>
  typeof value === 'object' && value !== null && Array.isArray((value as StoredList).key) && 'data' in value && typeof (value as StoredList).updatedAt === 'number';

const isLinkMeta = (value: unknown, version: number): value is StoredLinkMeta =>
  typeof value === 'object' &&
  value !== null &&
  (value as StoredLinkMeta).version === version &&
  typeof (value as StoredLinkMeta).rowCount === 'number' &&
  typeof (value as StoredLinkMeta).savedAt === 'number';

/** A mark on the page's timeline (DevTools Performance, scripts/bench-grid.mjs). */
export const markTimeline = (name: string, detail: Record<string, unknown>) => {
  try {
    globalThis.performance?.mark?.(name, { detail });
  } catch {
    /* an old browser without mark details: nothing to measure */
  }
};

const defaultIdle = (run: () => void) => {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 2_000 });
  else setTimeout(run, 0);
};

export const createLocalCache = (options: LocalCacheOptions): LocalCache => {
  const { queryClient } = options;
  const factory = options.indexedDB === undefined ? (globalThis.indexedDB ?? null) : options.indexedDB;
  const keyRange = options.keyRange === undefined ? ((globalThis as { IDBKeyRange?: KeyRangeFactory }).IDBKeyRange ?? null) : options.keyRange;
  const storage = options.storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : options.storage;
  const idle = options.idle ?? defaultIdle;
  const now = options.now ?? Date.now;
  const writeDelay = options.writeDelayMs ?? WRITE_DELAY_MS;
  const log = options.log ?? ((message: string, error?: unknown) => console.warn(message, error));
  const version = options.schemaVersion ?? CACHE_SCHEMA_VERSION;

  const linksHash = hashKey(options.linksKey as unknown[]);
  const listByHash = new Map(options.listKeys.map((key) => [hashKey(key as unknown[]), key]));

  const prefix = (user: string) => `${user}${SEP}`;
  const rowKey = (user: string, id: string) => `${user}${SEP}${LINKS_TABLE}${SEP}${id}`;
  const rowsFrom = (user: string) => `${user}${SEP}${LINKS_TABLE}${SEP}`;
  const linkMetaKey = (user: string) => `${user}${SEP}${LINKS_TABLE}`;
  const range = (lower: string, upper: string, lowerOpen = false) => (keyRange as KeyRangeFactory).bound(lower, upper, lowerOpen, false);

  const storageGet = (key: string) => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const storageSet = (key: string, value: string | null) => {
    try {
      if (value === null) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch {
      /* storage unavailable: nothing to remember */
    }
  };

  // The old localStorage copy: gone, whoever it belonged to (one-time; a no-op after)
  storageSet(LEGACY_CACHE_KEY, null);

  /* ---------- The database ---------- */

  let usable: boolean | null = factory && keyRange ? null : false;
  let opening: Promise<IDBDatabase | null> | null = null;
  let warned = false;
  const fail = (message: string, error?: unknown) => {
    if (!warned) log(message, error);
    warned = true;
  };

  const database = (): Promise<IDBDatabase | null> => {
    if (usable === false || !factory) return Promise.resolve(null);
    if (opening) return opening;
    opening = new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const settle = (db: IDBDatabase | null, error?: unknown) => {
        if (settled) {
          db?.close();
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (!db) {
          usable = false;
          fail('This browser can’t keep a copy of your cards; they’ll load from the network each time.', error);
        } else usable = true;
        resolve(db);
      };
      const timer = setTimeout(() => settle(null, new Error('IndexedDB took too long to open')), OPEN_TIMEOUT_MS);
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(CACHE_DB_NAME, version);
      } catch (error) {
        settle(null, error);
        return;
      }
      req.onupgradeneeded = () => {
        // A new schema: what was kept before is dropped, not migrated (it's a cache)
        const db = req.result;
        for (const name of Array.from(db.objectStoreNames)) db.deleteObjectStore(name);
        for (const name of STORES) db.createObjectStore(name);
      };
      req.onsuccess = () => {
        const db = req.result;
        // Another tab opening a newer schema: let it
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        settle(db);
      };
      req.onerror = () => settle(null, req.error);
    });
    return opening;
  };

  /* ---------- Reading a copy back ---------- */

  const readRows = async (db: IDBDatabase, user: string): Promise<Row[]> => {
    const from = rowsFrom(user);
    const rows: Row[] = [];
    let lower = from;
    let lowerOpen = false;
    // A few thousand at a time, so no single read blocks the page for long
    for (;;) {
      const tx = db.transaction(ROWS, 'readonly');
      const got = await request(tx.objectStore(ROWS).getAll(range(lower, from + END, lowerOpen), READ_CHUNK));
      for (const value of got) if (isRow(value)) rows.push(value);
      if (got.length < READ_CHUNK) break;
      const last = got[got.length - 1] as Row;
      if (!isRow(last)) break;
      lower = from + last.id;
      lowerOpen = true;
    }
    return rows;
  };

  const readSnapshot = async (user: string): Promise<Snapshot | null> => {
    const db = await database();
    if (!db) return null;
    try {
      const tx = db.transaction([LISTS, META], 'readonly');
      const [lists, meta] = await Promise.all([
        request(tx.objectStore(LISTS).getAll(range(prefix(user), prefix(user) + END))),
        request(tx.objectStore(META).get(linkMetaKey(user))),
      ]);
      const fresh = (at: number) => now() - at < CACHE_MAX_AGE_MS;
      const keptLists = (lists as unknown[]).filter(isStoredList).filter((entry) => fresh(entry.updatedAt) && listByHash.has(hashKey(entry.key as unknown[])));
      let links: Snapshot['links'] = null;
      if (isLinkMeta(meta, version) && fresh(meta.savedAt)) {
        const rows = await readRows(db, user);
        // Cut short (a tab closed mid-write, a full disk): not shown, read again in full
        if (rows.length === meta.rowCount) links = { rows: sortLinksNewestFirst(rows), meta };
      }
      return { lists: keptLists, links };
    } catch (error) {
      fail('This device’s copy of your cards couldn’t be read; loading from the network.', error);
      void clearUser(user);
      return null;
    }
  };

  /* ---------- Whose copy ---------- */

  let owner: string | null = null;
  let ownerKnown = false;
  let generation = 0;
  let readyPromise: Promise<void> = Promise.resolve();
  /** The links rows as IndexedDB has them (by id), to write only what changed. */
  let written = new Map<string, unknown>();
  /** The other lists as IndexedDB has them (by query hash). */
  let writtenLists = new Map<string, unknown>();
  /** The watermark the links in the cache are complete up to (written with them). */
  let currentLinkMeta: LinkCacheMeta | null = null;
  let restoring = false;

  // A hard refresh: start reading the last owner's copy before the session is known
  const lastOwner = storageGet(CACHE_OWNER_KEY);
  let primed: { user: string; snapshot: Promise<Snapshot | null> } | null = lastOwner ? { user: lastOwner, snapshot: readSnapshot(lastOwner) } : null;

  const apply = (snapshot: Snapshot | null, gen: number) => {
    if (!snapshot || gen !== generation) return;
    restoring = true;
    let lists = 0;
    let links = 0;
    try {
      notifyManager.batch(() => {
        for (const entry of snapshot.lists) {
          const hash = hashKey(entry.key as unknown[]);
          // Fresher data from this visit wins
          if (queryClient.getQueryState(entry.key as unknown[])?.data !== undefined) continue;
          queryClient.setQueryData(entry.key as unknown[], entry.data, { updatedAt: entry.updatedAt });
          writtenLists.set(hash, entry.data);
          lists += 1;
        }
        if (snapshot.links && queryClient.getQueryState(options.linksKey as unknown[])?.data === undefined) {
          const { rows, meta } = snapshot.links;
          queryClient.setQueryData(options.linksKey as unknown[], rows, { updatedAt: meta.savedAt });
          written = new Map(rows.map((row) => [row.id, row]));
          currentLinkMeta = { watermark: meta.watermark, lastFullSyncAt: meta.lastFullSyncAt };
          links = rows.length;
        }
      });
    } finally {
      restoring = false;
    }
    markTimeline('hypergarden:cache-restored', { links, lists });
  };

  const withTimeout = (promise: Promise<void>) =>
    Promise.race([promise, new Promise<void>((resolve) => setTimeout(resolve, READY_TIMEOUT_MS))]);
  /** Syncs that asked before anyone was signed in: told once an owner's copy is in. */
  let ownerWaiters: (() => void)[] = [];

  const clearUser = async (user: string) => {
    const db = await database();
    if (!db) return;
    try {
      const tx = db.transaction([...STORES], 'readwrite');
      for (const name of STORES) tx.objectStore(name).delete(range(prefix(user), prefix(user) + END));
      await finished(tx);
    } catch (error) {
      fail('This device’s copy of your cards couldn’t be cleared.', error);
    }
  };

  const setOwner = (userId: string | null) => {
    if (ownerKnown && userId === owner) return;
    const previous = ownerKnown ? owner : null;
    ownerKnown = true;
    owner = userId;
    generation += 1;
    const gen = generation;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    if (listTimer) clearTimeout(listTimer);
    listTimer = null;
    dirtyLists.clear();
    linksDirty = false;
    if (previous && previous !== userId) {
      // Another account's (or no account's) lists never show
      queryClient.removeQueries();
      written = new Map();
      writtenLists = new Map();
      currentLinkMeta = null;
      // Signed out: this device forgets that account's copy
      if (userId === null) void clearUser(previous);
    }
    storageSet(CACHE_OWNER_KEY, userId);
    if (!userId) {
      readyPromise = Promise.resolve();
      return;
    }
    const snapshot = primed && primed.user === userId ? primed.snapshot : readSnapshot(userId);
    primed = null;
    readyPromise = withTimeout(snapshot.then((value) => apply(value, gen), () => undefined));
    const waiting = ownerWaiters;
    ownerWaiters = [];
    waiting.forEach((tell) => tell());
  };

  // A page's first read can start before the session is known (child effects
  // run before the provider's): it waits for the owner, briefly
  const ready = (): Promise<void> => {
    if (owner) return readyPromise;
    return withTimeout(new Promise<void>((resolve) => ownerWaiters.push(() => void readyPromise.then(resolve))));
  };

  /* ---------- Keeping it up to date ---------- */

  const dirtyLists = new Set<string>();
  let linksDirty = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let listTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> | null = null;
  let writesOff = false;

  const schedule = () => {
    if (flushTimer || writesOff) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      idle(() => void flush());
    }, writeDelay);
  };

  // The lists are small, and a change to one is usually the person's own (a
  // deck's density, a note renamed): written on the next task, not batched,
  // so a reload right after shows it instead of the copy before it. The
  // links (thousands of rows) wait for the batch above.
  const writeListsSoon = () => {
    if (listTimer || writesOff) return;
    listTimer = setTimeout(() => {
      listTimer = null;
      void exclusive((db, user) => writeLists(db, user));
    }, 0);
  };

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (restoring || !owner || event.type !== 'updated' || event.action.type !== 'success') return;
    const hash = event.query.queryHash;
    if (hash === linksHash) {
      linksDirty = true;
      schedule();
    } else if (listByHash.has(hash)) {
      dirtyLists.add(hash);
      writeListsSoon();
    }
  });

  const writeLists = async (db: IDBDatabase, user: string) => {
    if (dirtyLists.size === 0) return;
    const hashes = [...dirtyLists];
    dirtyLists.clear();
    const puts: [string, StoredList][] = [];
    for (const hash of hashes) {
      const query = queryClient.getQueryCache().get(hash);
      const data = query?.state.data;
      if (!query || data === undefined || writtenLists.get(hash) === data) continue;
      puts.push([hash, { key: query.queryKey, data, updatedAt: query.state.dataUpdatedAt || now() }]);
    }
    if (puts.length === 0) return;
    const tx = db.transaction(LISTS, 'readwrite');
    const store = tx.objectStore(LISTS);
    for (const [hash, entry] of puts) store.put(entry, prefix(user) + hash);
    await finished(tx);
    for (const [hash, entry] of puts) writtenLists.set(hash, entry.data);
  };

  const writeLinks = async (db: IDBDatabase, user: string, gen: number) => {
    if (!linksDirty) return;
    linksDirty = false;
    // The rows and the watermark together, as they are now (both change only between tasks)
    const rows = queryClient.getQueryData<Row[]>(options.linksKey as unknown[]);
    const meta = currentLinkMeta;
    if (!rows) return;
    const puts: Row[] = [];
    const present = new Set<string>();
    for (const row of rows) {
      present.add(row.id);
      if (written.get(row.id) !== row) puts.push(row);
    }
    const deletes: string[] = [];
    for (const id of written.keys()) if (!present.has(id)) deletes.push(id);
    const stored: StoredLinkMeta = {
      version,
      rowCount: rows.length,
      savedAt: now(),
      watermark: meta?.watermark ?? null,
      lastFullSyncAt: meta?.lastFullSyncAt ?? null,
    };
    // Rows a chunk at a time; the meta rides with the last chunk, so a copy cut short is never trusted
    let next = 0;
    do {
      if (gen !== generation) return;
      const chunk = puts.slice(next, next + WRITE_CHUNK);
      next += WRITE_CHUNK;
      const last = next >= puts.length;
      const tx = db.transaction(last ? [ROWS, META] : [ROWS], 'readwrite');
      const store = tx.objectStore(ROWS);
      for (const row of chunk) store.put(row, rowKey(user, row.id));
      if (last) {
        for (const id of deletes) store.delete(rowKey(user, id));
        tx.objectStore(META).put(stored, linkMetaKey(user));
      }
      await finished(tx);
      for (const row of chunk) written.set(row.id, row);
      if (last) for (const id of deletes) written.delete(id);
    } while (next < puts.length);
  };

  /** Runs one write at a time, for the account it started for. */
  const exclusive = async (work: (db: IDBDatabase, user: string, gen: number) => Promise<void>): Promise<void> => {
    while (flushing) await flushing;
    const user = owner;
    const gen = generation;
    if (!user || writesOff) return;
    flushing = (async () => {
      const db = await database();
      if (!db || gen !== generation) return;
      try {
        await work(db, user, gen);
      } catch (error) {
        // A full disk, a quota, a closed database: stop writing this visit. The
        // copy on disk keeps its old meta, so it is read again in full next time
        writesOff = true;
        fail('This device couldn’t keep a copy of your cards (storage may be full).', error);
      }
    })().finally(() => {
      flushing = null;
    });
    await flushing;
  };

  const flush = async (): Promise<void> => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    await exclusive(async (db, user, gen) => {
      await writeLists(db, user);
      await writeLinks(db, user, gen);
    });
    if ((linksDirty || dirtyLists.size) && !writesOff) schedule();
  };

  // Leaving the page (or the app going to the background on a phone): write now
  const onHide = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onHide);
  }

  return {
    setOwner,
    owner: () => owner,
    ready,
    linkMeta: () => currentLinkMeta,
    noteLinkSync: (meta) => {
      currentLinkMeta = { watermark: meta.watermark, lastFullSyncAt: meta.lastFullSyncAt };
      linksDirty = true;
      schedule();
    },
    flush,
    clearAll: async () => {
      written = new Map();
      writtenLists = new Map();
      currentLinkMeta = null;
      const db = await database();
      if (!db) return;
      try {
        const tx = db.transaction([...STORES], 'readwrite');
        for (const name of STORES) tx.objectStore(name).clear();
        await finished(tx);
      } catch (error) {
        fail('This device’s copy of your cards couldn’t be cleared.', error);
      }
    },
    available: () => usable,
    dispose: () => {
      unsubscribe();
      if (flushTimer) clearTimeout(flushTimer);
      if (listTimer) clearTimeout(listTimer);
      if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onHide);
      }
    },
  };
};
