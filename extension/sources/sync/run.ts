// One resync run, without the browser: which items are new to this run, what
// to send next, the counts, and when to stop (docs/extension-sync.md).
import { createWatermark } from '../../../packages/core/src/sync/watermark';
import type { StoppedReason, SyncMode, SyncProgress, SyncSource } from '../../../packages/core/src/sync/protocol';
import type { SyncItem, SyncPage } from './types';

/** The batch route's cap (core capture/batch.ts MAX_BATCH_ITEMS). */
export const BATCH_SIZE = 25;
/** A run never walks past this many items (core MAX_RUN_ITEMS is the server's room for one run). */
export const MAX_RUN_ITEMS = 20_000;

export interface BatchItemResult {
  index: number;
  status: 'inserted' | 'skipped' | 'error';
}

export interface QueuedItem extends SyncItem {
  /** Place in the walk, 0 = newest. */
  position: number;
}

export interface SyncRunOptions {
  /** A resumed backfill's first position: how far the run it carries on had got. */
  positionBase?: number;
}

/** Where a backfill can be resumed from: a page's cursor, every item before it sent. */
export interface ResumePoint {
  cursor: string;
  /** Items walked before `cursor`, across the runs this one carries on. */
  scanned: number;
}

export function createSyncRun(source: SyncSource, mode: SyncMode, options: SyncRunOptions = {}) {
  const positionBase = options.positionBase ?? 0;
  const seen = new Set<string>();
  /** Each page's cursor and how many items had been walked once it was read. */
  const pageCursors: { cursor: string; upTo: number }[] = [];
  /** Items whose batch has been answered, in walk order. */
  let sent = 0;
  const queue: QueuedItem[] = [];
  const watermark = createWatermark(mode);
  let scanned = 0;
  let inserted = 0;
  let skipped = 0;
  let errors = 0;
  let listEnded = false;
  let stoppedReason: StoppedReason | null = null;

  return {
    source,
    mode,
    /** Take a page in; returns how many items were new to this run. */
    addPage(page: SyncPage): number {
      let added = 0;
      for (const item of page.items) {
        if (seen.has(item.sourceId) || seen.size >= MAX_RUN_ITEMS) continue;
        seen.add(item.sourceId);
        queue.push({ ...item, position: positionBase + scanned });
        scanned += 1;
        added += 1;
      }
      if (page.end) listEnded = true;
      else if (page.cursor) pageCursors.push({ cursor: page.cursor, upTo: scanned });
      return added;
    },
    /** The next batch to send: full ones while walking, the rest once the walk is over. */
    nextBatch(final = false): QueuedItem[] {
      if (queue.length >= BATCH_SIZE || (final && queue.length)) return queue.splice(0, BATCH_SIZE);
      return [];
    },
    /** A batch's answer; true when an incremental run has met the watermark. */
    applyResults(results: readonly BatchItemResult[]): boolean {
      sent += results.length;
      for (const r of results) {
        if (r.status === 'inserted') inserted += 1;
        else if (r.status === 'skipped') skipped += 1;
        else errors += 1;
      }
      return watermark.observe(results);
    },
    stop(reason: StoppedReason) {
      stoppedReason ??= reason;
      if (reason !== 'end') queue.length = 0;
    },
    /**
     * The latest page cursor every item before which was sent (so a resume
     * re-reads at most a page, never skips one), or null.
     */
    resumePoint(): ResumePoint | null {
      for (let i = pageCursors.length - 1; i >= 0; i--) {
        const point = pageCursors[i]!;
        if (point.upTo <= sent) return { cursor: point.cursor, scanned: positionBase + point.upTo };
      }
      return null;
    },
    get pending() {
      return queue.length;
    },
    get listEnded() {
      return listEnded;
    },
    /** The run has walked as many items as one run may. */
    get capped() {
      return seen.size >= MAX_RUN_ITEMS;
    },
    get stoppedReason() {
      return stoppedReason;
    },
    get counts() {
      return { scanned, inserted, skipped, errors };
    },
    progress(phase: SyncProgress['phase'], error?: string): SyncProgress {
      return { source, mode, phase, scanned, inserted, skipped, stoppedReason, ...(error ? { error } : {}) };
    },
  };
}

export type SyncRun = ReturnType<typeof createSyncRun>;
