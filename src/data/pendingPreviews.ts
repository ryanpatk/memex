/**
 * How often to re-read the link list while a preview is still on its way
 * from somewhere else (the iOS Shortcut, the share sheet, the extension).
 *
 * A link this visit is saving is filled by createLinkSaves and must not
 * cause a list read (docs/instant-save.md). Polling is bounded: it starts
 * once the row has had a few seconds, and it stops after two minutes even
 * if the row is still `pending`. A `done`, `failed` or `skipped` row stops
 * it sooner. Nothing here calls the scraper.
 */

export const PENDING_PREVIEW_POLL_MS = 4_000;
/** Local saves usually finish inside this. Polling sooner would race them. */
export const PENDING_PREVIEW_MIN_AGE_MS = 3_000;
/** Give up. A row left pending past this is Milestone B2, not a live preview. */
export const PENDING_PREVIEW_MAX_AGE_MS = 120_000;

export interface PendingPreviewRow {
  id: string;
  content_status?: string | null;
  created_at?: string | null;
}

export const pendingPreviewInterval = (
  rows: readonly PendingPreviewRow[] | undefined,
  now: number,
  isLocal: (id: string) => boolean,
): number | false => {
  if (!rows?.length) return false;
  const waiting = rows.some((link) => {
    if (link.content_status !== 'pending' || isLocal(link.id)) return false;
    const created = Date.parse(link.created_at ?? '');
    if (Number.isNaN(created)) return false;
    const age = now - created;
    return age >= PENDING_PREVIEW_MIN_AGE_MS && age < PENDING_PREVIEW_MAX_AGE_MS;
  });
  return waiting ? PENDING_PREVIEW_POLL_MS : false;
};
