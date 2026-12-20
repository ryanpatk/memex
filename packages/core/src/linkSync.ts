/*
 * Keeping a cached copy of every link up to date without reading them all
 * again (docs/scale-20k.md). A client that has the rows from last time, and
 * the server time they are complete up to (the watermark), asks only for
 * what changed since: rows whose `changed_at` (the server's own time, set on
 * every insert and update) moved and the tombstones of rows deleted
 * (`link_deletions`), both from migration 20261219120000. Everything else
 * is a full read, pages in parallel: a cold start, a cache without a
 * watermark, a database without tombstones yet, a full read older than
 * FULL_SYNC_MAX_AGE_MS, or a merged list whose length disagrees with the
 * server's exact count (a backfill that ran with triggers off, a tab that
 * died mid-write).
 *
 * Pure: the repository, the count and the clock come in as ports, so the web
 * app, the iPhone app and tests share it. Rows that didn't change keep their
 * identity, so nothing downstream re-renders or is written again for them.
 */
import type { LinkReadProgress, LinksRepository } from './repository';
import type { LinkWithTag } from './types';

/** Asked for again on every delta: covers clock skew and writes still committing when the last one read. */
export const SYNC_OVERLAP_MS = 60_000;
/** A cached copy is read whole again past this, whatever the deltas said. */
export const FULL_SYNC_MAX_AGE_MS = 72 * 3_600_000;
/** A count mismatch reads everything again at most this often (a count that never settles can't loop). */
export const MISMATCH_RESYNC_MIN_MS = 10 * 60_000;

export type LinkSyncMode = 'full' | 'delta';
export type FullSyncReason = 'cold' | 'no-watermark' | 'stale' | 'no-tombstones' | 'count-mismatch' | 'forced';

export interface LinkSyncState {
  /** The rows as last synced (the cache, server rows only), or nothing on a cold start. */
  rows?: readonly LinkWithTag[] | null;
  /** The server time those rows are complete up to (lastSyncedAt), or null. */
  watermark?: string | null;
  /** When the last full read finished (client clock, ms). */
  lastFullSyncAt?: number | null;
}

export interface LinkSyncPorts {
  links: Pick<LinksRepository, 'getAll' | 'getDelta'>;
  /** The server's exact number of links (CountsRepository): the self-heal check. Leave out to skip it. */
  countLinks?: () => Promise<number>;
  now?: () => number;
  /** Rows in so far: the full read's pages, or the delta's. */
  onProgress?: (progress: LinkReadProgress & { mode: LinkSyncMode }) => void;
  /** Read everything whatever the state says (a cache reset). */
  force?: boolean;
}

export interface LinkSyncResult {
  rows: LinkWithTag[];
  mode: LinkSyncMode;
  /** Why everything was read (a full read only). */
  reason?: FullSyncReason;
  /** The next state's watermark. */
  watermark: string | null;
  lastFullSyncAt: number | null;
  /** A delta's rows added or changed, and removed. */
  changed: number;
  removed: number;
}

const parse = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** `iso` moved by `ms` (negative: earlier), as an ISO string. */
export const shiftIso = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();

/** The later of two server times (null when neither is a time). */
export const laterOf = (a: string | null | undefined, b: string | null | undefined): string | null => {
  const ta = parse(a);
  const tb = parse(b);
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : (b as string);
  if (Number.isNaN(tb)) return a as string;
  return tb > ta ? (b as string) : (a as string);
};

/** The earlier of two server times (null when neither is a time). */
export const earlierOf = (a: string | null | undefined, b: string | null | undefined): string | null => {
  const ta = parse(a);
  const tb = parse(b);
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? null : (b as string);
  if (Number.isNaN(tb)) return a as string;
  return tb < ta ? (b as string) : (a as string);
};

/**
 * The newest `updated_at` among some rows: what a full read is complete up
 * to. (A capture's savedAt can date a row's updated_at up to five minutes
 * ahead; syncLinks never lets the watermark pass the read's own start.)
 */
export const newestUpdate = (rows: readonly { updated_at?: string | null }[]): string | null => {
  let best: string | null = null;
  let bestAt = -Infinity;
  for (const row of rows) {
    const at = parse(row.updated_at);
    if (at > bestAt) {
      bestAt = at;
      best = row.updated_at as string;
    }
  }
  return best;
};

/**
 * The order links are read and shown in: newest `created_at` first, then
 * by id (the Supabase adapter's `order('created_at', desc).order('id')`).
 */
const byTimeThenId = (ta: number, tb: number, a: Pick<LinkWithTag, 'created_at' | 'id'>, b: Pick<LinkWithTag, 'created_at' | 'id'>): number => {
  if (Number.isNaN(ta) || Number.isNaN(tb)) {
    // Not a time (shouldn't happen): by the text, so the order is still total
    if (a.created_at !== b.created_at) return a.created_at > b.created_at ? -1 : 1;
  } else if (ta !== tb) {
    return tb - ta;
  }
  // The same moment, however it was written: by id, like the server
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

export const compareLinksNewestFirst = (a: Pick<LinkWithTag, 'created_at' | 'id'>, b: Pick<LinkWithTag, 'created_at' | 'id'>): number =>
  byTimeThenId(parse(a.created_at), parse(b.created_at), a, b);

/**
 * Rows put in that order, a copy. Each time is read once (a plain sort would
 * parse two dates per comparison: ~700,000 at 25,000 rows), so a cached copy
 * read back in key order is in place in a few milliseconds.
 */
export const sortLinksNewestFirst = <Row extends Pick<LinkWithTag, 'created_at' | 'id'>>(rows: readonly Row[]): Row[] => {
  const keyed = rows.map((row) => ({ row, at: parse(row.created_at) }));
  keyed.sort((a, b) => byTimeThenId(a.at, b.at, a.row, b.row));
  return keyed.map((entry) => entry.row);
};

/**
 * `base` (in order) with a delta laid over it: upserts replace their row or
 * join in order, deleted ids leave. Rows the delta doesn't touch keep their
 * identity, and with nothing to do `base` itself comes back. A row both
 * upserted and deleted is deleted (ids are never reused).
 */
export const mergeLinkDelta = (
  base: readonly LinkWithTag[],
  delta: { upserts: readonly LinkWithTag[]; deletedIds: readonly string[] },
): LinkWithTag[] => {
  const drop = new Set(delta.deletedIds);
  const incoming = new Map<string, LinkWithTag>();
  for (const row of delta.upserts) {
    if (drop.has(row.id)) continue;
    const seen = incoming.get(row.id);
    // The same row twice (a page boundary moved): the newer one
    if (!seen || parse(row.updated_at) >= parse(seen.updated_at)) incoming.set(row.id, row);
  }
  if (incoming.size === 0 && drop.size === 0) return base as LinkWithTag[];

  let touched = false;
  const kept: LinkWithTag[] = [];
  for (const row of base) {
    const next = incoming.get(row.id);
    if (drop.has(row.id)) {
      touched = true;
      continue;
    }
    if (next) {
      // Same creation time: it stays where it is, no re-sort needed
      if (next.created_at === row.created_at) {
        kept.push(next);
        incoming.delete(row.id);
        if (next !== row) touched = true;
        continue;
      }
      touched = true;
      continue;
    }
    kept.push(row);
  }
  if (incoming.size === 0) return touched ? kept : (base as LinkWithTag[]);

  // New rows (or ones whose creation time changed), merged in order
  const adding = [...incoming.values()].sort(compareLinksNewestFirst);
  const out: LinkWithTag[] = new Array(kept.length + adding.length);
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < kept.length && j < adding.length) out[k++] = compareLinksNewestFirst(adding[j], kept[i]) <= 0 ? adding[j++] : kept[i++];
  while (i < kept.length) out[k++] = kept[i++];
  while (j < adding.length) out[k++] = adding[j++];
  return out;
};

/**
 * `base` with some re-read rows put in place by id (a preview that arrived),
 * nothing re-sorted and nothing added: a row that's gone meanwhile stays
 * gone. `base` itself when nothing changed.
 */
export const patchLinkRows = (base: readonly LinkWithTag[], fresh: readonly LinkWithTag[]): LinkWithTag[] => {
  if (fresh.length === 0) return base as LinkWithTag[];
  const byId = new Map(fresh.map((row) => [row.id, row]));
  let changed = false;
  const out = base.map((row) => {
    const next = byId.get(row.id);
    if (!next || next === row) return row;
    changed = true;
    return next;
  });
  return changed ? out : (base as LinkWithTag[]);
};

/** Why a cached copy can't be brought up to date by a delta, or null when it can. */
export const fullSyncReason = (state: LinkSyncState, now: number, force = false): FullSyncReason | null => {
  if (force) return 'forced';
  if (!state.rows) return 'cold';
  if (!state.watermark || Number.isNaN(parse(state.watermark))) return 'no-watermark';
  if (!state.lastFullSyncAt || now - state.lastFullSyncAt > FULL_SYNC_MAX_AGE_MS || state.lastFullSyncAt > now + 60_000) return 'stale';
  return null;
};

/**
 * Brings the links up to date: a delta on top of `state.rows` when it can,
 * else everything, pages in parallel. See the top of this file.
 */
export const syncLinks = async (state: LinkSyncState, ports: LinkSyncPorts): Promise<LinkSyncResult> => {
  const clock = ports.now ?? Date.now;

  const full = async (reason: FullSyncReason): Promise<LinkSyncResult> => {
    const started = clock();
    const rows = await ports.links.getAll({ onProgress: (progress) => ports.onProgress?.({ ...progress, mode: 'full' }) });
    const finished = clock();
    // Rows that changed after their page was read are newer than the newest
    // one seen less the read's own length: start the next delta there. Never
    // past when the read began: an updated_at can be dated ahead (savedAt)
    const newest = newestUpdate(rows);
    const upTo = newest ? earlierOf(newest, new Date(started).toISOString()) : null;
    const watermark = upTo ? shiftIso(upTo, -Math.max(0, finished - started)) : null;
    return { rows, mode: 'full', reason, watermark, lastFullSyncAt: finished, changed: rows.length, removed: 0 };
  };

  const why = fullSyncReason(state, clock(), ports.force);
  if (why) return full(why);

  const base = state.rows as readonly LinkWithTag[];
  const started = clock();
  const since = shiftIso(state.watermark as string, -SYNC_OVERLAP_MS);
  const [delta, count] = await Promise.all([
    ports.links.getDelta(since, { onProgress: (progress) => ports.onProgress?.({ ...progress, mode: 'delta' }) }),
    ports.countLinks ? ports.countLinks().catch(() => null) : Promise.resolve(null),
  ]);
  if (!delta.supported) return full('no-tombstones');
  const finished = clock();

  const rows = mergeLinkDelta(base, delta);
  const lastFullSyncAt = state.lastFullSyncAt ?? null;
  if (count !== null && rows.length !== count && (lastFullSyncAt === null || finished - lastFullSyncAt >= MISMATCH_RESYNC_MIN_MS)) {
    return full('count-mismatch');
  }
  const seen = delta.watermark ? shiftIso(delta.watermark, -Math.max(0, finished - started)) : null;
  let removed = 0;
  if (delta.deletedIds.length) {
    const gone = new Set(delta.deletedIds);
    for (const row of base) if (gone.has(row.id)) removed += 1;
  }
  return { rows, mode: 'delta', watermark: laterOf(state.watermark, seen), lastFullSyncAt, changed: delta.upserts.length, removed };
};
