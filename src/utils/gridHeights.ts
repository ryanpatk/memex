/*
 * Measured card heights for the virtualized grid (components/stream/
 * MasonryLayout), kept so a card reached once is laid out at its real size
 * from then on: scrolling back up, coming back from a note, a reload, a new
 * tab. A card's estimate is only ever a first guess.
 *
 * - Keyed by (scope, width, card): `scope` is the density (a Compact card is
 *   a different size from a Cozy one), the width is rounded to the pixel, so
 *   switching density or opening the Deck Builder and back finds each set
 *   again. Each entry also keeps a hash of the card's size token (its content
 *   version, its picture's ratio): a card that changed is measured afresh.
 * - In memory first; IndexedDB behind it, one record per (scope, width),
 *   written when the browser is idle a moment after the last measurement and
 *   when the page is hidden. sessionStorage held these before and stopped
 *   saving past a few thousand cards (its ~5 MB quota).
 * - A cache, never the truth: without IndexedDB (private browsing, tests) it
 *   is memory only, and a lost copy costs a few re-measured cards.
 * - Only numbers and card ids (no titles or words).
 */

export interface MeasuredHeight {
  height: number;
  /** The exact width it was measured at. */
  width: number;
  /** tokenHash of the card's size token when it was measured. */
  token: number;
}

const DB_NAME = 'hypergarden-grid-heights';
const DB_VERSION = 1;
const STORE = 'buckets';
/** The buckets read back at start, newest first (localStorage). */
const RECENT_KEY = 'hypergarden.gridHeights.recent';
/** What the grid kept before (one JSON blob per tab). Removed on start. */
const LEGACY_SESSION_KEY = 'memex.gridHeights.v1';
/** (scope, width) sets kept: a phone, a laptop, a monitor, each density, the Deck Builder open. */
const MAX_BUCKETS = 8;
/** Cards per set: past this the longest unseen go first. */
const MAX_ENTRIES = 40_000;
const SAVE_DELAY_MS = 2_000;

/** FNV-1a over a size token: a 32-bit number stands in for a ~70-character string. */
const fnv = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};
/* Tokens are memoized per row by the page, so the same string comes back
   for every layout: its hash is worked out once (a bounded memo). */
const TOKEN_MEMO_LIMIT = 60_000;
const tokenHashes = new Map<string, number>();
export const tokenHash = (token: string): number => {
  let hash = tokenHashes.get(token);
  if (hash === undefined) {
    hash = fnv(token);
    if (tokenHashes.size >= TOKEN_MEMO_LIMIT) tokenHashes.delete(tokenHashes.keys().next().value as string);
    tokenHashes.set(token, hash);
  }
  return hash;
};

/** The set a card measured at this width belongs to. */
export const heightBucket = (scope: string, width: number) => `${scope}|${Math.round(width)}`;

const buckets = new Map<string, Map<string, MeasuredHeight>>();
const dirty = new Set<string>();
const loading = new Map<string, Promise<void>>();
const listeners = new Set<(bucket: string) => void>();

/** The heights measured in one (scope, width) set: read it, add to it with setHeight. */
export const heightsIn = (bucket: string): Map<string, MeasuredHeight> => {
  let map = buckets.get(bucket);
  if (!map) {
    map = new Map();
    buckets.set(bucket, map);
  }
  return map;
};

/** Records a card's measured height. */
export const setHeight = (bucket: string, key: string, entry: MeasuredHeight) => {
  const map = heightsIn(bucket);
  map.delete(key); // re-insert: the most recently seen survive trimming
  map.set(key, entry);
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value as string);
  dirty.add(bucket);
  scheduleSave();
};

/** Hears when a set's heights arrive from IndexedDB (after the grid first laid it out). */
export const subscribeHeights = (listener: (bucket: string) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/* ---------- IndexedDB ---------- */

interface StoredBucket {
  at: number;
  keys: string[];
  heights: Float32Array;
  widths: Float32Array;
  tokens: Uint32Array;
}

const idb = (): IDBFactory | null => {
  try {
    return typeof indexedDB === 'undefined' ? null : indexedDB;
  } catch {
    return null;
  }
};

let dbPromise: Promise<IDBDatabase | null> | null = null;
const openDb = (): Promise<IDBDatabase | null> => {
  if (dbPromise) return dbPromise;
  const factory = idb();
  dbPromise = !factory
    ? Promise.resolve(null)
    : new Promise((resolve) => {
        try {
          const req = factory.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
  return dbPromise;
};

const recentBuckets = (): string[] => {
  try {
    const raw = globalThis.localStorage?.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((b): b is string => typeof b === 'string').slice(0, MAX_BUCKETS) : [];
  } catch {
    return [];
  }
};

const touchRecent = (bucket: string): string[] => {
  const recent = [bucket, ...recentBuckets().filter((b) => b !== bucket)];
  try {
    globalThis.localStorage?.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_BUCKETS)));
  } catch {
    /* storage unavailable: the next start reads nothing ahead */
  }
  return recent;
};

/**
 * Reads a set back from IndexedDB (once per set). Heights measured since
 * start win over the stored ones. Listeners hear when it lands.
 */
export const loadHeights = (bucket: string): Promise<void> => {
  const existing = loading.get(bucket);
  if (existing) return existing;
  const promise = openDb().then(
    (db) =>
      new Promise<void>((resolve) => {
        if (!db) return resolve();
        try {
          const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(bucket);
          req.onsuccess = () => {
            const stored = req.result as StoredBucket | undefined;
            if (stored && Array.isArray(stored.keys)) {
              const map = heightsIn(bucket);
              let added = 0;
              const merged = new Map<string, MeasuredHeight>();
              for (let i = 0; i < stored.keys.length; i += 1) {
                const key = stored.keys[i];
                if (map.has(key)) continue;
                merged.set(key, { height: stored.heights[i], width: stored.widths[i], token: stored.tokens[i] });
                added += 1;
              }
              if (added) {
                // Stored entries are older than anything measured this session
                for (const [key, value] of map) merged.set(key, value);
                buckets.set(bucket, merged);
                listeners.forEach((listener) => listener(bucket));
              }
            }
            resolve();
          };
          req.onerror = () => resolve();
        } catch {
          resolve();
        }
      }),
  );
  loading.set(bucket, promise);
  return promise;
};

/** The grid starts using a set: remember it for the next start and read it back. */
export const openHeights = (bucket: string): Promise<void> => {
  if (recentBuckets()[0] !== bucket) touchRecent(bucket);
  return loadHeights(bucket);
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const idle = (run: () => void) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(run, { timeout: 4_000 });
  else run();
};

const scheduleSave = () => {
  if (saveTimer || !idb()) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    idle(() => void saveHeights());
  }, SAVE_DELAY_MS);
};

/** Writes every set changed since the last write (and forgets sets past MAX_BUCKETS). */
export const saveHeights = async (): Promise<void> => {
  if (!dirty.size) return;
  const db = await openDb();
  if (!db) return;
  const now = Date.now();
  const writes: [string, StoredBucket][] = [];
  for (const bucket of dirty) {
    const map = buckets.get(bucket);
    if (!map) continue;
    const keys: string[] = [];
    const heights = new Float32Array(map.size);
    const widths = new Float32Array(map.size);
    const tokens = new Uint32Array(map.size);
    let i = 0;
    for (const [key, entry] of map) {
      keys.push(key);
      heights[i] = entry.height;
      widths[i] = entry.width;
      tokens[i] = entry.token;
      i += 1;
    }
    writes.push([bucket, { at: now, keys, heights, widths, tokens }]);
  }
  dirty.clear();
  let recent: string[] = [];
  for (const [bucket] of writes) recent = touchRecent(bucket);
  const keep = new Set(recent.slice(0, MAX_BUCKETS));
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const [bucket, record] of writes) store.put(record, bucket);
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      for (const key of keysReq.result) if (typeof key === 'string' && !keep.has(key)) store.delete(key);
    };
  } catch {
    /* quota, a closed database: memory only until the next write */
  }
};

/* Read the sets this device used last before the grid asks for them, so a
   reload lays out at measured sizes from its first frame. */
if (typeof window !== 'undefined') {
  try {
    window.sessionStorage?.removeItem(LEGACY_SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
  for (const bucket of recentBuckets().slice(0, 3)) void loadHeights(bucket);
  const flush = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    void saveHeights();
  };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}
