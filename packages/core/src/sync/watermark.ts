/*
 * When an incremental resync stops: once it has met WATERMARK_RUN items in a
 * row that were already saved, everything older was saved before too (the
 * lists are walked newest first). A full backfill, and one resumed, never
 * stops here.
 */
import type { SyncMode } from './protocol';

/** A batch item's outcome (capture/batch.ts BatchItemResult), as much as the watermark needs. */
interface ItemStatus {
  status: 'inserted' | 'skipped' | 'error';
}

export const WATERMARK_RUN = 20;

export interface Watermark {
  /** Feed a batch's results in order; true once the run of already-saved items is long enough. */
  observe(results: readonly ItemStatus[]): boolean;
  readonly reached: boolean;
  readonly streak: number;
}

export function createWatermark(mode: SyncMode, run: number = WATERMARK_RUN): Watermark {
  let streak = 0;
  let reached = false;
  return {
    observe(results) {
      for (const r of results) {
        if (r.status === 'skipped') streak += 1;
        else if (r.status === 'inserted') streak = 0;
        // an error neither proves nor disproves anything
        if (mode === 'incremental' && streak >= run) reached = true;
      }
      return reached;
    },
    get reached() {
      return reached;
    },
    get streak() {
      return streak;
    },
  };
}
