/*
 * hypergarden-sync-v1: how the HyperGarden web app and the browser extension
 * talk (docs/extension-sync.md → Bridge protocol). The app posts with
 * `window.postMessage`; the extension's content script on the app's own
 * origins answers the same way. Every message carries the protocol name and
 * a direction, so neither side reads its own messages, and each side checks
 * every field before acting on it: anything else on the page can post too.
 */

export const SYNC_PROTOCOL = 'hypergarden-sync-v1';

export type SyncSource = 'x' | 'pinterest' | 'youtube';
/**
 * incremental: newest first, stop at the watermark · full: the whole list
 * from the top · resume: a full backfill carried on from where the last one
 * stopped (the extension keeps where, the app only knows that it can).
 */
export type SyncMode = 'incremental' | 'full' | 'resume';
export const SYNC_SOURCES: readonly SyncSource[] = ['x', 'pinterest', 'youtube'];
export const SYNC_MODES: readonly SyncMode[] = ['incremental', 'full', 'resume'];

/** Where a run is. `done`, `stopped` and `error` are final. */
export type SyncPhase = 'starting' | 'opening' | 'scanning' | 'done' | 'stopped' | 'error';
export const SYNC_PHASES: readonly SyncPhase[] = ['starting', 'opening', 'scanning', 'done', 'stopped', 'error'];
export const FINAL_PHASES: readonly SyncPhase[] = ['done', 'stopped', 'error'];

/** Why a run ended (null while it runs). */
export type StoppedReason =
  | 'watermark' // met a run of items already saved (incremental)
  | 'end' // reached the end of the list
  | 'cancelled'
  | 'login' // the platform wants you to sign in
  | 'rate-limited' // the platform said slow down (429)
  | 'not-configured' // the extension has no access token
  | 'busy' // another sync is running
  | 'no-progress' // the page stopped giving new items
  | 'error';
export const STOPPED_REASONS: readonly StoppedReason[] = ['watermark', 'end', 'cancelled', 'login', 'rate-limited', 'not-configured', 'busy', 'no-progress', 'error'];

/** What the extension remembers of a platform's last run. */
export interface LastSync {
  at: string;
  inserted: number;
  skipped: number;
  stoppedReason: StoppedReason | null;
}

/**
 * A backfill that stopped early and can be resumed: when it was saved and
 * how far it had got. The place itself (the platform's cursor) never leaves
 * the extension.
 */
export interface ResumableBackfill {
  savedAt: string;
  scanned: number;
}
export type ResumableBackfills = Partial<Record<SyncSource, ResumableBackfill>>;

export type SyncAppMessage =
  | { protocol: typeof SYNC_PROTOCOL; direction: 'to-extension'; type: 'PING'; id: string }
  | { protocol: typeof SYNC_PROTOCOL; direction: 'to-extension'; type: 'START_SYNC'; id: string; source: SyncSource; mode: SyncMode }
  | { protocol: typeof SYNC_PROTOCOL; direction: 'to-extension'; type: 'CANCEL_SYNC'; id: string; source: SyncSource };

export interface SyncProgress {
  source: SyncSource;
  phase: SyncPhase;
  mode: SyncMode;
  scanned: number;
  inserted: number;
  skipped: number;
  stoppedReason: StoppedReason | null;
  error?: string;
}

export type SyncExtensionMessage =
  | {
      protocol: typeof SYNC_PROTOCOL;
      direction: 'to-app';
      type: 'PONG';
      /** The PING's id. */
      id: string;
      version: string;
      /** An access token is set in the extension. */
      configured: boolean;
      /** The run in progress, if any. */
      running: SyncProgress | null;
      lastSync: Partial<Record<SyncSource, LastSync>>;
      /** Backfills that can be resumed (absent from older extensions). */
      resumable?: ResumableBackfills;
    }
  | ({ protocol: typeof SYNC_PROTOCOL; direction: 'to-app'; type: 'SYNC_PROGRESS'; resumable?: ResumableBackfills } & SyncProgress);

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const count = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000_000;
const shortText = (value: unknown, max = 300): string | undefined => (typeof value === 'string' ? value.slice(0, max) : undefined);

/** A message from the app, checked field by field; null for anything else. */
export function parseAppMessage(data: unknown): SyncAppMessage | null {
  if (!isObject(data) || data.protocol !== SYNC_PROTOCOL || data.direction !== 'to-extension') return null;
  if (typeof data.id !== 'string' || !ID_RE.test(data.id)) return null;
  const base = { protocol: SYNC_PROTOCOL, direction: 'to-extension', id: data.id } as const;
  if (data.type === 'PING') return { ...base, type: 'PING' };
  if (!oneOf(SYNC_SOURCES, data.source)) return null;
  if (data.type === 'START_SYNC') {
    const mode = data.mode == null ? 'incremental' : data.mode;
    if (!oneOf(SYNC_MODES, mode)) return null;
    return { ...base, type: 'START_SYNC', source: data.source, mode };
  }
  if (data.type === 'CANCEL_SYNC') return { ...base, type: 'CANCEL_SYNC', source: data.source };
  return null;
}

/** Progress, checked; null if any field is wrong. */
export function parseProgress(data: unknown): SyncProgress | null {
  if (!isObject(data)) return null;
  const { source, phase, mode, scanned, inserted, skipped, stoppedReason } = data;
  if (!oneOf(SYNC_SOURCES, source) || !oneOf(SYNC_PHASES, phase) || !oneOf(SYNC_MODES, mode)) return null;
  if (!count(scanned) || !count(inserted) || !count(skipped)) return null;
  if (stoppedReason !== null && !oneOf(STOPPED_REASONS, stoppedReason)) return null;
  const error = shortText(data.error);
  return { source, phase, mode, scanned, inserted, skipped, stoppedReason, ...(error ? { error } : {}) };
}

function parseLastSync(data: unknown): Partial<Record<SyncSource, LastSync>> {
  const out: Partial<Record<SyncSource, LastSync>> = {};
  if (!isObject(data)) return out;
  for (const source of SYNC_SOURCES) {
    const row = data[source];
    if (!isObject(row) || typeof row.at !== 'string' || !Number.isFinite(Date.parse(row.at))) continue;
    if (!count(row.inserted) || !count(row.skipped)) continue;
    const reason = row.stoppedReason;
    out[source] = { at: row.at, inserted: row.inserted, skipped: row.skipped, stoppedReason: oneOf(STOPPED_REASONS, reason) ? reason : null };
  }
  return out;
}

/**
 * Resumable backfills, checked: only `savedAt` (a date) and `scanned` (a
 * count) are kept for each platform; anything else, such as a cursor, is
 * dropped.
 */
export function parseResumable(data: unknown): ResumableBackfills {
  const out: ResumableBackfills = {};
  if (!isObject(data)) return out;
  for (const source of SYNC_SOURCES) {
    const row = data[source];
    if (!isObject(row) || typeof row.savedAt !== 'string' || row.savedAt.length > 40 || !Number.isFinite(Date.parse(row.savedAt)) || !count(row.scanned)) continue;
    out[source] = { savedAt: row.savedAt, scanned: row.scanned };
  }
  return out;
}

/** A message from the extension, checked field by field; null for anything else. */
export function parseExtensionMessage(data: unknown): SyncExtensionMessage | null {
  if (!isObject(data) || data.protocol !== SYNC_PROTOCOL || data.direction !== 'to-app') return null;
  const base = { protocol: SYNC_PROTOCOL, direction: 'to-app' } as const;
  if (data.type === 'PONG') {
    if (typeof data.id !== 'string' || !ID_RE.test(data.id)) return null;
    if (typeof data.version !== 'string' || !/^[0-9][0-9A-Za-z.+-]{0,30}$/.test(data.version)) return null;
    if (typeof data.configured !== 'boolean') return null;
    const running = data.running == null ? null : parseProgress(data.running);
    if (data.running != null && !running) return null;
    const pong = { ...base, type: 'PONG', id: data.id, version: data.version, configured: data.configured, running, lastSync: parseLastSync(data.lastSync) } as const;
    return data.resumable === undefined ? pong : { ...pong, resumable: parseResumable(data.resumable) };
  }
  if (data.type === 'SYNC_PROGRESS') {
    const progress = parseProgress(data);
    if (!progress) return null;
    return { ...base, type: 'SYNC_PROGRESS', ...progress, ...(data.resumable === undefined ? {} : { resumable: parseResumable(data.resumable) }) };
  }
  return null;
}

/** Build a message for the extension (the app's side). */
export const syncAppMessage = <T extends SyncAppMessage['type']>(
  type: T,
  fields: Omit<Extract<SyncAppMessage, { type: T }>, 'protocol' | 'direction' | 'type'>,
): Extract<SyncAppMessage, { type: T }> =>
  ({ protocol: SYNC_PROTOCOL, direction: 'to-extension', type, ...fields }) as Extract<SyncAppMessage, { type: T }>;

/** Origins the extension's bridge listens on (its content script matches; the app checks nothing else). */
export const SYNC_APP_MATCHES = ['https://memoryextension.app/*', 'https://memex.joyfulsystems.workers.dev/*', 'http://localhost/*'] as const;
