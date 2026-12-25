/*
 * What the Sync sheet and the top bar's sync keys show, from what the extension said over
 * hypergarden-sync-v1 (core sync/protocol.ts, docs/extension-sync.md). Pure:
 * the window and the extension are in src/data/extensionSync.ts.
 */
import type { LastSync, ResumableBackfill, ResumableBackfills, StoppedReason, SyncExtensionMessage, SyncMode, SyncProgress, SyncSource } from '@memex/core';

/** detecting: asked, no answer yet · absent: no answer (no extension, a phone) · unconfigured: no access token in it · ready. */
export type Presence = 'detecting' | 'absent' | 'unconfigured' | 'ready';

export interface SyncState {
  presence: Presence;
  version: string | null;
  /** The run in progress, or the last one this page saw finish. */
  runs: Partial<Record<SyncSource, SyncProgress>>;
  last: Partial<Record<SyncSource, LastSync>>;
  /** Backfills that stopped early and can be resumed (when and how far; the place stays in the extension). */
  resumable: ResumableBackfills;
}

export const INITIAL_SYNC_STATE: SyncState = { presence: 'detecting', version: null, runs: {}, last: {}, resumable: {} };

/**
 * start: this page asked for a run, so it shows (and blocks another) before
 * the extension answers · lost: it never answered, so there's no run and no
 * extension to talk to.
 */
export type SyncEvent =
  | { type: 'message'; message: SyncExtensionMessage }
  | { type: 'timeout' }
  | { type: 'ping' }
  | { type: 'start'; source: SyncSource; mode: SyncMode }
  | { type: 'lost'; source: SyncSource };

/** What each platform's sync brings in, by the name every control uses. */
export const SYNC_NAMES: Record<SyncSource, string> = { x: 'X bookmarks', pinterest: 'Pinterest pins', youtube: 'YouTube likes' };

const FINAL = new Set(['done', 'stopped', 'error']);
export const isRunning = (p: SyncProgress | undefined): boolean => !!p && !FINAL.has(p.phase);

export function reduceSync(state: SyncState, event: SyncEvent): SyncState {
  if (event.type === 'ping') return state.presence === 'absent' ? { ...state, presence: 'detecting' } : state;
  if (event.type === 'timeout') return state.presence === 'detecting' ? { ...state, presence: 'absent' } : state;
  if (event.type === 'start') {
    const { source, mode } = event;
    return { ...state, runs: { ...state.runs, [source]: { source, mode, phase: 'starting', scanned: 0, inserted: 0, skipped: 0, stoppedReason: null } } };
  }
  if (event.type === 'lost') {
    const runs = { ...state.runs };
    delete runs[event.source];
    return { ...state, presence: 'absent', runs };
  }
  const { message } = event;
  if (message.type === 'PONG') {
    const runs = { ...state.runs };
    // A run the page thought was going but the extension no longer has (it restarted) is over.
    for (const source of Object.keys(runs) as SyncSource[]) {
      if (isRunning(runs[source]) && message.running?.source !== source) delete runs[source];
    }
    if (message.running) runs[message.running.source] = message.running;
    return { presence: message.configured ? 'ready' : 'unconfigured', version: message.version, runs, last: message.lastSync, resumable: message.resumable ?? {} };
  }
  const { source, phase, mode, scanned, inserted, skipped, stoppedReason, error } = message;
  // “Busy” because this very run is going (another tab asked for it too): it still is.
  const current = state.runs[source];
  if (stoppedReason === 'busy' && isRunning(current) && current?.phase !== 'starting') return state;
  // A run's last word says what can be resumed now (it may have saved, kept or cleared its place).
  const resumable = message.resumable ?? state.resumable;
  const progress: SyncProgress = { source, phase, mode, scanned, inserted, skipped, stoppedReason, ...(error ? { error } : {}) };
  // A "busy" refusal is about the run asked for, not the one going.
  const runs = { ...state.runs, [progress.source]: progress };
  const presence = progress.stoppedReason === 'not-configured' ? 'unconfigured' : state.presence === 'detecting' || state.presence === 'absent' ? 'ready' : state.presence;
  const last = FINAL.has(progress.phase) && progress.stoppedReason !== 'busy' && progress.stoppedReason !== 'not-configured'
    ? { ...state.last, [progress.source]: { at: new Date().toISOString(), inserted: progress.inserted, skipped: progress.skipped, stoppedReason: progress.stoppedReason } }
    : state.last;
  return { ...state, presence, runs, last, resumable };
}

/** The source being synced now, if any. */
export const runningSource = (state: SyncState): SyncSource | null =>
  (Object.values(state.runs).find((p) => isRunning(p))?.source as SyncSource | undefined) ?? null;

export type RowStatus = 'disabled' | 'needs-token' | 'ready' | 'syncing' | 'waiting';

/** What a platform's row can do now. */
export function rowStatus(state: SyncState, source: SyncSource): RowStatus {
  if (state.presence === 'absent' || state.presence === 'detecting') return 'disabled';
  if (state.presence === 'unconfigured') return 'needs-token';
  const running = runningSource(state);
  if (running === source) return 'syncing';
  return running ? 'waiting' : 'ready';
}

const number = new Intl.NumberFormat();
/** The Resume button's label: “Resume from 15,493”. */
export const resumeLabel = (r: ResumableBackfill) => `Resume from ${number.format(r.scanned)}`;
/** Its accessible name: “Resume the X bookmarks backfill from 15,493 scanned”. */
export const resumeAriaLabel = (what: string, r: ResumableBackfill) => `Resume the ${what} backfill from ${number.format(r.scanned)} scanned`;
/** “Scanned 120 · Added 14 · Already saved 106”. */
export const countsLine = (p: Pick<SyncProgress, 'scanned' | 'inserted' | 'skipped'>) =>
  `Scanned ${number.format(p.scanned)} · Added ${number.format(p.inserted)} · Already saved ${number.format(p.skipped)}`;

const REASON: Record<StoppedReason, string> = {
  watermark: 'Caught up: reached what was already saved.',
  end: 'Reached the end of the list.',
  cancelled: 'Cancelled.',
  login: 'Sign in on the site in this browser, then sync again.',
  'rate-limited': 'The site asked to slow down. Try again in a while.',
  'not-configured': 'Add your access token in the extension’s settings first.',
  busy: 'Another sync is running; wait for it to finish.',
  'no-progress': 'The page stopped loading more. Sync again to carry on.',
  error: 'Something went wrong.',
};
/**
 * Why a run stopped. A specific message from the extension (what the page
 * did, what to do next) replaces the generic line; an error follows it.
 */
export const reasonLine = (reason: StoppedReason | null, error?: string) => {
  if (!reason) return '';
  if (!error) return REASON[reason];
  return reason === 'error' ? `${REASON.error} ${error}` : error;
};

const EMPTY_LIST: Record<SyncProgress['source'], string> = {
  x: 'X sent no bookmarks. If you have some, open x.com/i/bookmarks in a tab and sync again.',
  pinterest: 'Pinterest sent no saved pins. If you have some, open pinterest.com in a tab and sync again.',
  youtube: 'YouTube sent no liked videos. If you have some, open youtube.com/playlist?list=LL in a tab and sync again.',
};

/**
 * The line for a run that stopped, or null to show the last sync's summary
 * instead. A message from the extension is always shown, even on `end`; an
 * `end` that read nothing says so rather than “Added 0”.
 */
export function stoppedLine(run: SyncProgress): string | null {
  const reason = run.stoppedReason;
  if (!reason) return null;
  if (reason === 'end' && run.scanned === 0) return run.error ? `${run.error} ${EMPTY_LIST[run.source]}` : EMPTY_LIST[run.source];
  if (reason === 'watermark' || reason === 'end') return run.error ? `${run.error} ${countsLine(run)}` : null;
  return `${reasonLine(reason, run.error)}${run.scanned ? ` ${countsLine(run)}` : ''}`;
}

const PHASE_LINE: Record<SyncProgress['phase'], string> = {
  starting: 'Starting…',
  opening: 'Opening the list in a background tab…',
  scanning: 'Reading…',
  done: 'Done.',
  stopped: 'Stopped.',
  error: 'Stopped.',
};
export const phaseLine = (p: SyncProgress) => PHASE_LINE[p.phase];

/** A run that ended well: caught up, or at the end of the list, with nothing to add. */
export const syncedWell = (run: SyncProgress | undefined): boolean => run?.phase === 'done' && stoppedLine(run) === null;

/** What the top bar says when a run it started ends; no run means the extension stopped answering. */
export function finishedLine(source: SyncSource, run: SyncProgress | undefined): string {
  const name = SYNC_NAMES[source];
  if (!run) return `${name} didn’t sync: the extension stopped answering. Reload this page, then try again.`;
  const stopped = stoppedLine(run);
  return stopped ? `${name}: ${stopped}` : `${name} synced · Added ${number.format(run.inserted)} · Already saved ${number.format(run.skipped)}`;
}

/** Why pressing a platform's key now starts nothing: it's syncing already, or another one is. */
export function busyLine(state: SyncState, source: SyncSource): string {
  const running = runningSource(state);
  const run = running ? state.runs[running] : undefined;
  if (!running || !run) return REASON.busy;
  return running === source ? `${SYNC_NAMES[source]}: ${phaseLine(run)} ${countsLine(run)}` : `${SYNC_NAMES[running]} are syncing. ${SYNC_NAMES[source]} can sync when that’s done.`;
}
