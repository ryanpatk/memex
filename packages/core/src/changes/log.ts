/*
 * The change log. Each write is put here and the caller carries on; behind
 * it, changes go to the server oldest first, one at a time.
 *
 * - In order: changes to one thing go out in the order they were made, and
 *   nothing goes before what it depends on (a space before what's filed in it).
 * - Combined: an edit joins the one before it if that hasn't gone yet, so
 *   typing, ticking and dragging quickly send only where they ended up.
 * - Kept: every change is in storage until the server confirms it. Offline
 *   or a server error: tried again by itself. Refused: the host decides
 *   (`onRefused`) whether it waits for Retry or is rolled back.
 * - Safe to send twice: ids are chosen here, updates say the new value, so a
 *   lost answer can't double anything.
 *
 * Pure TS over ports, shared by the web and the phone. Tests: log.test.ts.
 */
import { getErrorMessage, isTransientError } from '../errors';
import { fingerprint } from './fingerprint';
import { backoffDelay } from '../outbox/outbox';
import { applyChanges, CHANGE_TABLES, JOINS, touches } from './apply';
import type { AppliedChange, Change, ChangeFields, ChangeState, ChangeStorage, ChangeTable } from './types';

export interface ChangeLogOptions {
  /** Make the change on the server; resolves to the row it left, if it knows. Must be safe to repeat. */
  send: (change: Change) => Promise<unknown>;
  newId: () => string;
  storage?: ChangeStorage;
  /** The server has it: put it in the cached rows (`applyChanges`) before it leaves the log. */
  onConfirmed?: (change: AppliedChange, original: Change) => void;
  /** The server refused it. `drop` rolls it back; `keep` (the default) leaves it on screen, waiting for Retry. */
  onRefused?: (change: Change, error: unknown) => 'keep' | 'drop';
  now?: () => number;
  /** Start sending after the frame that shows the change (default: a timeout). */
  defer?: (run: () => void) => void;
  random?: () => number;
}

export interface ChangeOptions {
  quiet?: boolean;
  hold?: boolean;
  base?: Record<string, string>;
  at?: string;
}

export interface ChangeLogStatus {
  /** Changes not on the server yet. */
  pending: number;
  /** The last try couldn't reach the server: what's pending is waiting. */
  stalled: boolean;
  /** Changes the server refused, waiting for Retry or Discard. */
  failed: number;
}

/** A request that never answers must not hold up the changes behind it. */
const SEND_TIMEOUT_MS = 30_000;
const MIN_RETRY_MS = 1_000;

const withTimeout = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Timed out'), { name: 'TimeoutError' })), SEND_TIMEOUT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** Worth trying again by itself: offline, a server error, or a sign-in that has to refresh first. */
export const isRetryable = (error: unknown): boolean => {
  const e = error as { status?: unknown; code?: unknown } | null;
  return isTransientError(error) || e?.status === 401 || e?.code === 'PGRST301';
};

/** The server answered, just not well: other changes may still get through. */
const serverAnswered = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400;
};

/** The two rows a join's key names, in order. */
const joinOf: Partial<Record<ChangeTable, [ChangeTable, ChangeTable]>> = {
  spaceLinks: ['spaces', 'links'],
  spaceNotes: ['spaces', 'notes'],
  spaceTasks: ['spaces', 'tasks'],
  deckLinks: ['decks', 'links'],
};

/** Fields that point at a space: a jot's, a deck's home. */
const SPACE_FIELDS = ['profile_id', 'space_id'] as const;

/** The rows a change needs to be there first. */
const needs = (change: Change): string[] => {
  const join = joinOf[change.table];
  if (join) {
    const [a, b] = change.key.split(' ');
    return [`${join[0]}:${a}`, `${join[1]}:${b}`];
  }
  return SPACE_FIELDS.flatMap((field) => (typeof change.fields[field] === 'string' ? [`spaces:${change.fields[field]}`] : []));
};

export const createChangeLog = ({
  send,
  newId,
  storage,
  onConfirmed,
  onRefused = () => 'keep',
  now = Date.now,
  defer = (run) => void setTimeout(run, 0),
  random = Math.random,
}: ChangeLogOptions) => {
  let queue: Change[] = [];
  /** The one on its way: never merged into or taken back. */
  let sending: string | null = null;
  let owner: string | null = null;
  let stalled = false;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let again = false;
  let loading: Promise<void> | null = null;

  /** Counts confirmations and fetches, so which came first is certain. */
  let tick = 0;
  let recent: { tick: number; change: AppliedChange }[] = [];
  const fetching = new Map<symbol, number>();

  const listeners = new Set<() => void>();
  const stored = new Map<string, Change>();

  const mine = (change: Change) => owner !== null && (change.owner === null || change.owner === owner);

  /* ---------- What the screen sees ---------- */

  let views = new Map<ChangeTable, readonly AppliedChange[]>();
  let status: ChangeLogStatus = { pending: 0, stalled: false, failed: 0 };
  const seen = new Map<string, { from: Change; applied: AppliedChange }>();
  const NONE: readonly AppliedChange[] = [];

  const appliedOf = (change: Change): AppliedChange => {
    const state: ChangeState = change.status === 'failed' ? 'failed' : stalled || change.attempts > 0 ? 'retrying' : 'saving';
    const known = seen.get(change.id);
    const { table, key, kind, fields, at, quiet } = change;
    const a = known?.applied;
    if (a && a.kind === kind && a.fields === fields && a.at === at && a.state === state) return a;
    const applied: AppliedChange = { table, key, kind, fields, at, ...(quiet ? { quiet } : {}), state };
    seen.set(change.id, { from: change, applied });
    return applied;
  };

  const refresh = () => {
    const shown = queue.filter(mine).map(appliedOf);
    const ids = new Set(queue.map((change) => change.id));
    for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
    const next = new Map<ChangeTable, readonly AppliedChange[]>();
    let changed = false;
    for (const table of Object.keys(CHANGE_TABLES) as ChangeTable[]) {
      const before = views.get(table) ?? NONE;
      const after = shown.filter((change) => touches(table, change));
      const same = after.length === before.length && after.every((change, i) => change === before[i]);
      next.set(table, same ? before : after);
      if (!same) changed = true;
    }
    const failed = queue.filter((change) => mine(change) && change.status === 'failed').length;
    const pending = queue.filter(mine).length;
    const isStalled = queue.some((change) => mine(change) && change.status === 'waiting' && (stalled || change.attempts > 0));
    if (pending !== status.pending || isStalled !== status.stalled || failed !== status.failed) {
      status = { pending, stalled: isStalled, failed };
      changed = true;
    }
    if (!changed) return;
    views = next;
    listeners.forEach((listener) => listener());
  };

  const setQueue = (next: Change[]) => {
    queue = next;
    const ids = new Set(queue.map((change) => change.id));
    for (const change of queue) {
      if (stored.get(change.id) === change) continue;
      stored.set(change.id, change);
      storage?.put(change);
    }
    for (const id of [...stored.keys()]) {
      if (ids.has(id)) continue;
      stored.delete(id);
      storage?.remove(id);
    }
    refresh();
  };

  /* ---------- Sending ---------- */

  /** The next change that can go: nothing it follows, or depends on, is still waiting. */
  const nextUp = (skip: ReadonlySet<string>): Change | undefined => {
    const held = new Set<string>();
    for (const change of queue) {
      if (!mine(change)) continue;
      const self = `${change.table}:${change.key}`;
      const order = `${change.table} in order`;
      const free =
        !held.has(self) &&
        !needs(change).some((ref) => held.has(`new ${ref}`)) &&
        !(change.kind === 'create' && held.has(order));
      if (free && change.status === 'waiting' && !change.hold && !skip.has(change.id)) return change;
      held.add(self);
      if (change.kind === 'create') {
        held.add(`new ${self}`);
        if (change.status === 'waiting') held.add(order);
      }
    }
    return undefined;
  };

  const replace = (id: string, changes: Partial<Change>) =>
    setQueue(queue.map((change) => (change.id === id ? { ...change, ...changes } : change)));
  const take = (id: string) => setQueue(queue.filter((change) => change.id !== id));

  const confirm = (change: Change, result: unknown) => {
    const row = result && typeof result === 'object' ? (result as ChangeFields) : {};
    const applied: AppliedChange = {
      table: change.table,
      key: change.key,
      kind: change.kind,
      // The server's row, but this device's times: the two clocks differ, and
      // a card mustn't change places for having been saved
      fields:
        change.kind === 'create'
          ? { ...change.fields, ...row, ...('created_at' in change.fields ? { created_at: change.fields.created_at, updated_at: change.fields.updated_at } : {}) }
          : change.fields,
      at: change.at,
      ...(change.quiet ? { quiet: true } : {}),
    };
    tick += 1;
    if (fetching.size) recent.push({ tick, change: applied });
    onConfirmed?.(applied, change);
  };

  /** Ones the server answered badly: they wait out their backoff; the rest carry on. */
  const resting = new Set<string>();

  const round = async (everything: boolean) => {
    const skip = new Set(everything ? [] : queue.filter((change) => resting.has(change.id) && change.nextAttemptAt > now()).map((change) => change.id));
    for (let change = nextUp(skip); change; change = nextUp(skip)) {
      sending = change.id;
      try {
        const result = await withTimeout(send(change));
        sending = null;
        stalled = false;
        confirm(change, result);
        take(change.id);
      } catch (error) {
        sending = null;
        const attempts = change.attempts + 1;
        const lastError = getErrorMessage(error) || 'Something went wrong';
        if (isRetryable(error)) {
          stalled = true;
          const { base, fields } = change;
          const tried = base && Object.keys(base).flatMap((field) => (typeof fields[field] === 'string' ? [fingerprint(fields[field])] : []));
          replace(change.id, {
            attempts,
            lastError,
            nextAttemptAt: now() + backoffDelay(attempts, undefined, random),
            ...(tried?.length ? { tried: [...new Set([...(change.tried ?? []), ...tried])] } : {}),
          });
          if (!serverAnswered(error)) return; // no connection: the rest would fail the same way
          skip.add(change.id);
          resting.add(change.id);
        } else if (onRefused(change, error) === 'drop') take(change.id);
        else replace(change.id, { attempts, lastError, status: 'failed' });
      }
    }
  };

  const run = (everything = false) => {
    if (owner === null) return Promise.resolve();
    clearTimeout(timer);
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      await (loading ?? Promise.resolve());
      do {
        again = false;
        await round(everything);
      } while (again);
    })().finally(() => {
      running = null;
      clearTimeout(timer);
      const next = nextUp(new Set());
      if (next) timer = setTimeout(() => void run(), Math.max(MIN_RETRY_MS, next.nextAttemptAt - now()));
    });
    return running;
  };

  const soon = () => defer(() => void run());

  /* ---------- Making changes ---------- */

  /** Never two in one millisecond: their times are their order. */
  const stamp = () => {
    lastAt = Math.max(now(), lastAt + 1);
    return new Date(lastAt).toISOString();
  };

  const changeOf = (table: ChangeTable, key: string, kind: Change['kind'], fields: ChangeFields, options: ChangeOptions): Change => ({
    id: newId(),
    table,
    key,
    kind,
    fields,
    ...(options.base ? { base: options.base } : {}),
    ...(options.quiet ? { quiet: true } : {}),
    ...(options.hold ? { hold: true } : {}),
    owner,
    at: options.at ?? stamp(),
    attempts: 0,
    status: 'waiting',
    nextAttemptAt: 0,
    lastError: null,
  });

  const to = (table: ChangeTable, key: string) => (change: Change) => change.table === table && change.key === key && change.id !== sending;

  /** The log without the changes that make no sense once this is gone. */
  const withoutDependants = (changes: Change[], table: ChangeTable, key: string): Change[] =>
    changes.flatMap((change) => {
      if (change.id === sending) return [change];
      if (needs(change).includes(`${table}:${key}`)) {
        if (JOINS.includes(change.table) || change.kind === 'create') return [];
        const fields = { ...change.fields };
        SPACE_FIELDS.forEach((field) => delete fields[field]);
        return Object.keys(fields).length ? [{ ...change, fields }] : [];
      }
      return [change];
    });

  const log = {
    /** Add a row. `fields` is the whole row as the lists hold it. Adding a filing that's there already is harmless. */
    create(table: ChangeTable, key: string, fields: ChangeFields, options: ChangeOptions = {}) {
      setQueue([...queue.filter((change) => !to(table, key)(change)), changeOf(table, key, 'create', fields, options)]);
      soon();
    },

    update(table: ChangeTable, key: string, fields: ChangeFields, options: ChangeOptions = {}) {
      const before = [...queue].reverse().find(to(table, key));
      if (before?.kind === 'delete') return; // it's going anyway
      if (before?.kind === 'create' && !SPACE_FIELDS.some((field) => field in fields)) {
        // Part of making it, unless it now depends on a space made since
        replace(before.id, { fields: { ...before.fields, ...fields }, status: 'waiting' });
      } else if (before?.kind === 'update') {
        const next = changeOf(table, key, 'update', { ...before.fields, ...fields }, options);
        const merged: Change = {
          ...next,
          id: before.id,
          attempts: before.attempts,
          ...(before.base || options.base ? { base: { ...options.base, ...before.base } } : {}),
          ...(before.tried ? { tried: before.tried } : {}),
          quiet: (before.quiet && options.quiet) || undefined,
          hold: (before.hold && options.hold) || undefined,
        };
        setQueue([...queue.filter((change) => change.id !== before.id), merged]);
      } else setQueue([...queue, changeOf(table, key, 'update', fields, options)]);
      soon();
    },

    remove(table: ChangeTable, key: string, fields: ChangeFields = {}) {
      const unsent = queue.some((change) => to(table, key)(change) && change.kind === 'create' && change.attempts === 0);
      const rest = withoutDependants(
        queue.filter((change) => !to(table, key)(change)),
        table,
        key,
      );
      // Never left this device: there's nothing on the server to delete
      const gone = unsent && !JOINS.includes(table);
      setQueue(gone ? rest : [...rest, changeOf(table, key, 'delete', fields, {})]);
      soon();
    },

    /** Let a held change go, after everything released before it. */
    release(table: ChangeTable, key: string) {
      const held = queue.find((change) => to(table, key)(change) && change.hold);
      if (held) setQueue([...queue.filter((change) => change !== held), { ...held, hold: undefined }]);
      soon();
    },

    /** Take back what's still waiting for one row, and what depends on it. True if the row was never on the server. */
    discard(table: ChangeTable, key: string): boolean {
      const isNew = queue.some((change) => to(table, key)(change) && change.kind === 'create');
      const rest = queue.filter((change) => !to(table, key)(change));
      setQueue(isNew ? withoutDependants(rest, table, key) : rest);
      return isNew;
    },

    /** Take back every change the server refused. */
    discardFailed() {
      setQueue(queue.filter((change) => !(mine(change) && change.status === 'failed')));
      soon();
    },

    /** Try everything now: refused ones too, with `failed`. */
    retry({ failed = false, table, key }: { failed?: boolean; table?: ChangeTable; key?: string } = {}) {
      const wanted = (change: Change) => (table && key ? change.table === table && change.key === key : failed);
      if (queue.some((change) => wanted(change) && change.status === 'failed')) {
        setQueue(queue.map((change) => (wanted(change) && change.status === 'failed' ? { ...change, status: 'waiting' as const } : change)));
      }
      return run(true);
    },

    /** The time for a change about to be made, when the row needs to know it. */
    stamp,

    /** Put back what was left from last time. */
    load() {
      loading ??= log.adopt();
      return loading;
    },

    /** Take in changes left in storage by another tab that has closed, and send them. */
    adopt: async () => {
      let left: Change[] = [];
      try {
        left = (await storage?.load()) ?? [];
      } catch {
        // Storage that can't be read (a private window) mustn't stop anything being sent
      }
      const have = new Set(queue.map((change) => change.id));
      const restored = left.filter((change) => !have.has(change.id)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      restored.forEach((change) => stored.set(change.id, change));
      if (restored.length) setQueue([...restored.map((change) => ({ ...change, hold: undefined })), ...queue]);
      if (restored.length) soon();
    },

    /** The signed-in user. Only their changes are shown and sent. */
    setOwner(next: string | null) {
      if (next === owner) return;
      owner = next;
      refresh();
      if (owner === null) clearTimeout(timer);
      else void log.load().then(() => run());
    },

    /** The changes that show in a table's rows, oldest first (the same array until they change). */
    view: (table: ChangeTable): readonly AppliedChange[] => views.get(table) ?? NONE,
    status: (): ChangeLogStatus => status,
    /** How a row's changes are doing; undefined when there are none waiting. */
    stateOf(table: ChangeTable, key: string): ChangeState | undefined {
      const states = (views.get(table) ?? NONE).filter((change) => change.table === table && change.key === key).map((change) => change.state);
      return states.includes('failed') ? 'failed' : states.includes('retrying') ? 'retrying' : states[0];
    },
    /** Whether a row was made here and isn't on the server yet. */
    isNew: (table: ChangeTable, key: string) => queue.some((change) => change.table === table && change.key === key && change.kind === 'create'),

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * A table's rows from the server. A fetch that left before a change was
     * confirmed may come back without it: those are put back in.
     */
    async fetch<R extends object>(table: ChangeTable, getAll: () => Promise<R[]>): Promise<R[]> {
      const token = Symbol(table);
      const startedAt = tick;
      fetching.set(token, startedAt);
      try {
        const rows = await getAll();
        return applyChanges(
          table,
          rows,
          recent.filter((entry) => entry.tick > startedAt).map((entry) => entry.change),
        );
      } finally {
        fetching.delete(token);
        const oldest = Math.min(...fetching.values());
        recent = fetching.size ? recent.filter((entry) => entry.tick > oldest) : [];
      }
    },

    /** Resolves when nothing is being sent (tests). */
    idle: () => running ?? Promise.resolve(),
  };
  return log;
};

export type ChangeLog = ReturnType<typeof createChangeLog>;
