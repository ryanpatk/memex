// Where a full backfill can be resumed (docs/extension-sync.md → Resume).
// The extension keeps it in chrome.storage.local; the app only ever learns
// `resumableSummary`: when and how far, never the cursor. Pure, so it is tested.
import type { ResumableBackfill, ResumableBackfills, StoppedReason, SyncMode, SyncSource } from '../../../packages/core/src/sync/protocol';
import type { ResumePoint } from './run';

export const BACKFILL_KEY = 'syncBackfillCursors';
/** The server numbers one run's items 0 to 99,999 (core capture/batch.ts MAX_RUN_ITEMS); leave a run's room. */
export const MAX_RESUME_BASE = 80_000;

export const NO_SAVED_CURSOR = 'No saved backfill cursor to resume; run Full backfill instead.';
export const CURSOR_EXPIRED = 'Saved backfill cursor expired; run Full backfill to start fresh.';

/** The run's anchor on the server (capture/batch.ts), kept so a resumed run continues its order. */
export interface RunAnchor {
  startedAt: string;
  orderBase: number | null;
}

export interface SavedBackfill extends ResumableBackfill {
  cursor: string;
  anchor?: RunAnchor;
}
export type SavedBackfills = Partial<Record<SyncSource, SavedBackfill>>;

export interface RunOutcome {
  mode: SyncMode;
  reason: StoppedReason;
  /** The run's resume point when it stopped. */
  point: ResumePoint | null;
  anchor?: RunAnchor;
  /** The saved cursor was refused on the first resumed page. */
  expired?: boolean;
  now: string;
}

/**
 * What to keep for a platform after a run: `undefined` clears it.
 * - incremental runs, and refusals before a run began, leave it alone;
 * - reaching the end, or an expired cursor, clears it;
 * - an early stop saves where the run got to; a resume that stopped before
 *   getting anywhere keeps the cursor it started from.
 */
export function nextSavedBackfill(previous: SavedBackfill | undefined, outcome: RunOutcome): SavedBackfill | undefined {
  if (outcome.mode === 'incremental' || outcome.reason === 'not-configured' || outcome.reason === 'busy') return previous;
  if (outcome.expired || outcome.reason === 'end') return undefined;
  if (outcome.point) {
    return { cursor: outcome.point.cursor, savedAt: outcome.now, scanned: outcome.point.scanned, ...(outcome.anchor ? { anchor: outcome.anchor } : {}) };
  }
  return outcome.mode === 'resume' ? previous : undefined;
}

/** Where a resumed run starts: its cursor, first position and anchor (dropped if the server has no room left). */
export function resumeStart(saved: SavedBackfill): { cursor: string; positionBase: number; anchor?: RunAnchor } {
  if (saved.scanned > MAX_RESUME_BASE) return { cursor: saved.cursor, positionBase: 0 };
  return { cursor: saved.cursor, positionBase: saved.scanned, ...(saved.anchor ? { anchor: saved.anchor } : {}) };
}

/** What the app may know: when and how far, never the cursor or the anchor. */
export function resumableSummary(saved: SavedBackfills): ResumableBackfills {
  const out: ResumableBackfills = {};
  for (const [source, row] of Object.entries(saved) as [SyncSource, SavedBackfill | undefined][]) {
    if (row) out[source] = { savedAt: row.savedAt, scanned: row.scanned };
  }
  return out;
}

/** A stored value, checked (anything malformed is ignored). */
export function parseSavedBackfills(value: unknown): SavedBackfills {
  const out: SavedBackfills = {};
  if (!value || typeof value !== 'object') return out;
  for (const source of ['x', 'pinterest', 'youtube'] as const) {
    const row = (value as Record<string, unknown>)[source] as Partial<SavedBackfill> | undefined;
    if (!row || typeof row.cursor !== 'string' || !row.cursor || row.cursor.length > 4096) continue;
    if (typeof row.savedAt !== 'string' || !Number.isFinite(Date.parse(row.savedAt))) continue;
    if (typeof row.scanned !== 'number' || !Number.isInteger(row.scanned) || row.scanned < 0) continue;
    const anchor = row.anchor && typeof row.anchor.startedAt === 'string' && (row.anchor.orderBase === null || Number.isInteger(row.anchor.orderBase)) ? row.anchor : undefined;
    out[source] = { cursor: row.cursor, savedAt: row.savedAt, scanned: row.scanned, ...(anchor ? { anchor } : {}) };
  }
  return out;
}
