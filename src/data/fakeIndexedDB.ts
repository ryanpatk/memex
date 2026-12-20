/*
 * A small in-memory IndexedDB for tests (localCache.test.ts): out-of-line
 * string keys, bound key ranges, get / getAll(range, count) / put / delete /
 * clear, transactions that complete once their requests have, versioned
 * opens with upgradeneeded, and switches to make an open or a write fail.
 * Values are copied in and out, as structured clone would.
 */

type Listener = (() => void) | null;

const copy = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

export interface FakeKeyRange {
  lower: string;
  upper: string;
  lowerOpen: boolean;
  upperOpen: boolean;
}

const inRange = (key: string, range: FakeKeyRange) =>
  (range.lowerOpen ? key > range.lower : key >= range.lower) && (range.upperOpen ? key < range.upper : key <= range.upper);

export const fakeKeyRange = {
  bound: (lower: string, upper: string, lowerOpen = false, upperOpen = false): FakeKeyRange => ({ lower, upper, lowerOpen, upperOpen }),
};

class FakeRequest<T = unknown> {
  result: T = undefined as T;
  error: unknown = null;
  onsuccess: Listener = null;
  onerror: Listener = null;
  onupgradeneeded: Listener = null;
}

class FakeTransaction {
  oncomplete: Listener = null;
  onerror: Listener = null;
  onabort: Listener = null;
  error: unknown = null;
  private pending = 0;
  private done = false;
  private failed = false;

  constructor(
    readonly db: FakeDatabase,
    private readonly names: string[],
    readonly mode: string,
  ) {
    // A transaction with nothing asked of it completes too
    setTimeout(() => this.settle(), 0);
  }

  objectStore(name: string) {
    if (!this.names.includes(name)) throw new Error(`NotFoundError: ${name} is not in this transaction`);
    const store = this.db.stores.get(name);
    if (!store) throw new Error(`NotFoundError: no store ${name}`);
    return new FakeStore(store, this, name);
  }

  run<T>(work: () => T, write: boolean): FakeRequest<T> {
    const req = new FakeRequest<T>();
    this.pending += 1;
    setTimeout(() => {
      try {
        if (write && this.mode !== 'readwrite') throw new Error('ReadOnlyError');
        if (write && this.db.server.failWrites) throw new Error('QuotaExceededError');
        req.result = work();
        req.onsuccess?.();
      } catch (error) {
        req.error = error;
        this.error = error;
        this.failed = true;
        req.onerror?.();
      }
      this.pending -= 1;
      this.settle();
    }, 0);
    return req;
  }

  private settle() {
    if (this.done || this.pending > 0) return;
    this.done = true;
    setTimeout(() => {
      if (this.failed) {
        this.onerror?.();
        this.onabort?.();
      } else this.oncomplete?.();
    }, 0);
  }
}

class FakeStore {
  constructor(
    private readonly data: Map<string, unknown>,
    private readonly tx: FakeTransaction,
    private readonly name: string,
  ) {}

  private keys(range?: FakeKeyRange) {
    return [...this.data.keys()].filter((key) => !range || inRange(key, range)).sort();
  }

  get(key: string) {
    return this.tx.run(() => copy(this.data.get(key)), false);
  }

  getAll(range?: FakeKeyRange, count?: number) {
    return this.tx.run(() => {
      const keys = this.keys(range);
      return (count ? keys.slice(0, count) : keys).map((key) => copy(this.data.get(key)));
    }, false);
  }

  put(value: unknown, key: string) {
    return this.tx.run(() => {
      this.tx.db.server.puts.push(`${this.name}:${key}`);
      this.data.set(key, copy(value));
      return key;
    }, true);
  }

  delete(key: string | FakeKeyRange) {
    return this.tx.run(() => {
      if (typeof key === 'string') this.data.delete(key);
      else for (const k of this.keys(key)) this.data.delete(k);
      return undefined;
    }, true);
  }

  clear() {
    return this.tx.run(() => {
      this.data.clear();
      return undefined;
    }, true);
  }
}

class FakeDatabase {
  onversionchange: Listener = null;
  closed = false;
  constructor(
    readonly server: FakeIndexedDB,
    readonly stores: Map<string, Map<string, unknown>>,
  ) {}

  get objectStoreNames() {
    return [...this.stores.keys()];
  }

  createObjectStore(name: string) {
    this.stores.set(name, new Map());
  }

  deleteObjectStore(name: string) {
    this.stores.delete(name);
  }

  transaction(names: string | string[], mode = 'readonly') {
    if (this.closed) throw new Error('InvalidStateError: the database is closed');
    return new FakeTransaction(this, Array.isArray(names) ? names : [names], mode);
  }

  close() {
    this.closed = true;
  }
}

export interface FakeIndexedDB {
  open(name: string, version: number): FakeRequest<FakeDatabase>;
  /** Every put, as `store:key`, for counting writes. */
  puts: string[];
  /** Opens fail (private browsing, a broken profile). */
  failOpen: boolean;
  /** Opens throw synchronously (a browser that refuses IndexedDB outright). */
  throwOnOpen: boolean;
  /** Writes fail (a full disk). */
  failWrites: boolean;
  /** The stored databases: name → version and stores. */
  databases: Map<string, { version: number; stores: Map<string, Map<string, unknown>> }>;
  /** A store's raw entries, for checking and for breaking a copy on purpose. */
  store(name: string): Map<string, unknown>;
}

export const createFakeIndexedDB = (): FakeIndexedDB => {
  const server: FakeIndexedDB = {
    puts: [],
    failOpen: false,
    throwOnOpen: false,
    failWrites: false,
    databases: new Map(),
    store(name: string) {
      const db = [...server.databases.values()][0];
      const store = db?.stores.get(name);
      if (!store) throw new Error(`no store ${name}`);
      return store;
    },
    open(name: string, version: number) {
      if (server.throwOnOpen) throw new Error('SecurityError: IndexedDB is not allowed');
      const req = new FakeRequest<FakeDatabase>();
      setTimeout(() => {
        if (server.failOpen) {
          req.error = new Error('UnknownError: the database could not be opened');
          req.onerror?.();
          return;
        }
        let entry = server.databases.get(name);
        if (entry && entry.version > version) {
          req.error = new Error('VersionError');
          req.onerror?.();
          return;
        }
        const upgrading = !entry || entry.version < version;
        if (!entry) {
          entry = { version, stores: new Map() };
          server.databases.set(name, entry);
        }
        const db = new FakeDatabase(server, entry.stores);
        req.result = db;
        if (upgrading) {
          entry.version = version;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return server;
};

/** A localStorage stand-in. */
export const createFakeStorage = (initial: Record<string, string> = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
};
