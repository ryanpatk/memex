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

export function createSyncRun(source: SyncSource, mode: SyncMode) {
  const seen = new Set<string>();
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
        queue.push({ ...item, position: scanned });
        scanned += 1;
        added += 1;
      }
      if (page.end) listEnded = true;
      return added;
    },
    /** The next batch to send: full ones while walking, the rest once the walk is over. */
    nextBatch(final = false): QueuedItem[] {
      if (queue.length >= BATCH_SIZE || (final && queue.length)) return queue.splice(0, BATCH_SIZE);
      return [];
    },
    /** A batch's answer; true when an incremental run has met the watermark. */
    applyResults(results: readonly BatchItemResult[]): boolean {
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
    get pending() {
      return queue.length;
    },
    get listEnded() {
      return listEnded || seen.size >= MAX_RUN_ITEMS;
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
