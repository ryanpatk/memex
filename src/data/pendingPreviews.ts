/**
 * Re-reading a preview still on its way from somewhere else (the iOS
 * Shortcut, the share sheet, the extension).
 *
 * Only those rows are read again (`links.getByIds`, a few at a time) and put
 * in place in the cached list; the list itself is never read again for them
 * (it used to be: every 4 s, all 23,000 links, while one preview was pending).
 *
 * A link this visit is saving is filled by createLinkSaves and must not
 * cause a read (docs/instant-save.md). Polling is bounded: a row is asked for
 * once it has had a few seconds, and not after two minutes even if it is
 * still `pending`. A `done`, `failed` or `skipped` row stops it sooner.
 * Nothing here calls the scraper.
 */

export const PENDING_PREVIEW_POLL_MS = 4_000;
/** Local saves usually finish inside this. Polling sooner would race them. */
export const PENDING_PREVIEW_MIN_AGE_MS = 3_000;
/** Give up. A row left pending past this is Milestone B2, not a live preview. */
export const PENDING_PREVIEW_MAX_AGE_MS = 120_000;
/** Rows re-read per poll at most (one `in.(…)` request). */
export const PENDING_PREVIEW_BATCH = 50;

export interface PendingPreviewRow {
  id: string;
  content_status?: string | null;
  created_at?: string | null;
}

/** A row from elsewhere whose preview is still on its way, younger than the limit. */
const waiting = (link: PendingPreviewRow, now: number, isLocal: (id: string) => boolean, minAge: number) => {
  if (link.content_status !== 'pending' || isLocal(link.id)) return false;
  const created = Date.parse(link.created_at ?? '');
  if (Number.isNaN(created)) return false;
  const age = now - created;
  return age >= minAge && age < PENDING_PREVIEW_MAX_AGE_MS;
};

/** The rows to re-read now: pending from elsewhere, old enough not to race a save, newest first, at most `limit`. */
export const pendingPreviewIds = (
  rows: readonly PendingPreviewRow[] | undefined,
  now: number,
  isLocal: (id: string) => boolean,
  limit = PENDING_PREVIEW_BATCH,
): string[] => {
  if (!rows?.length) return [];
  const ids: string[] = [];
  for (const link of rows) {
    if (!waiting(link, now, isLocal, PENDING_PREVIEW_MIN_AGE_MS)) continue;
    ids.push(link.id);
    if (ids.length >= limit) break;
  }
  return ids;
};

/**
 * Rows that will need re-reading, now or once they've had a few seconds: what
 * keeps the poll going (and names it, so a new one starts it again).
 */
export const pendingPreviewCandidates = (
  rows: readonly PendingPreviewRow[] | undefined,
  now: number,
  isLocal: (id: string) => boolean,
  limit = PENDING_PREVIEW_BATCH,
): string[] => {
  if (!rows?.length) return [];
  const ids: string[] = [];
  for (const link of rows) {
    if (!waiting(link, now, isLocal, 0)) continue;
    ids.push(link.id);
    if (ids.length >= limit) break;
  }
  return ids;
};

/** How often to poll for these rows: every PENDING_PREVIEW_POLL_MS while one is waiting, else not at all. */
export const pendingPreviewInterval = (
  rows: readonly PendingPreviewRow[] | undefined,
  now: number,
  isLocal: (id: string) => boolean,
): number | false => (pendingPreviewIds(rows, now, isLocal, 1).length ? PENDING_PREVIEW_POLL_MS : false);

export interface PendingPreviewPorts<Row extends PendingPreviewRow> {
  /** The cached links now. */
  rows: () => readonly Row[] | undefined;
  isLocal: (id: string) => boolean;
  /** Reads just these rows (LinksRepository.getByIds). */
  readRows: (ids: string[]) => Promise<Row[]>;
  /** Puts the rows read in place in the cached list (and so in this device's copy). */
  patch: (rows: Row[]) => void;
  now?: () => number;
}

/**
 * One poll: re-reads the rows waiting now and patches them in. Returns how
 * many rows are still waiting afterwards (0: stop polling).
 */
export const pollPendingPreviews = async <Row extends PendingPreviewRow>(ports: PendingPreviewPorts<Row>): Promise<number> => {
  const clock = ports.now ?? Date.now;
  const ids = pendingPreviewIds(ports.rows(), clock(), ports.isLocal);
  if (ids.length) {
    const fresh = await ports.readRows(ids);
    if (fresh.length) ports.patch(fresh);
  }
  return pendingPreviewCandidates(ports.rows(), clock(), ports.isLocal).length;
};
