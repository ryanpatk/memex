/*
 * Batch capture for a resync (`POST /api/capture/batch`, docs/extension-sync.md).
 *
 * The extension walks one of your lists on a platform (X bookmarks, Pinterest
 * saves, YouTube likes) newest first and sends what it read in batches of at
 * most MAX_BATCH_ITEMS. Each item is checked like a single capture; the batch
 * is deduped in a few reads and inserted in one write, and nothing is fetched
 * behind it (no scraper calls): the platform's own title, text, picture and
 * author are what the card shows. An item that is already saved is
 * `skipped` and left exactly as it is, except that a list it now belongs to
 * is added; the extension stops early once it meets a run of those.
 */
import { decodeHtmlEntities } from '../entities';
import { identifySource } from './identify';
import { parseCaptureInput, type CaptureInput, type CaptureList, type ParseCaptureOptions } from './input';
import { parseSavedAt, resyncCreatedAt } from './savedAt';
import {
  CaptureConflictError,
  knownContent,
  knownContentMeta,
  linkMatchFor,
  pickMatch,
  type CapturedLink,
  type CaptureStore,
  type LinkMatch,
  type NewCapturedLink,
} from './service';

/** Items per request: sized for a Workers Free request (10 ms CPU, 50 subrequests). */
export const MAX_BATCH_ITEMS = 25;
/** Places one resync run may use; order_index room is reserved for this many. */
export const MAX_RUN_ITEMS = 100_000;
/** A run's start may be at most this old; older (or missing) means "now". */
const RUN_MAX_AGE_MS = 24 * 60 * 60_000;
const INT4_MIN = -2_147_483_648;
const INT4_MAX = 2_147_483_647;

/** One item of a batch: its place in the walk (0 = newest) and what was sent. */
export type BatchItem =
  | { index: number; ok: true; position: number; input: CaptureInput }
  | { index: number; ok: false; error: string };

/**
 * The walk a batch belongs to. `startedAt` dates items with neither a
 * platform save time nor a published time (YouTube likes):
 * `created_at = startedAt − position ms`, so a run's undated items keep the
 * platform's order in every sort without claiming a date the platform never
 * gave. `orderBase` + position is each new row's order_index, the list's
 * own order (an X bookmark's place, never its sortIndex as a date). The
 * first batch of a run sends neither; the answer says what to echo.
 */
export interface BatchRun {
  startedAt: string;
  orderBase: number | null;
}

export interface ParsedBatch {
  items: BatchItem[];
  run: BatchRun;
}

export type BatchItemStatus = 'inserted' | 'skipped' | 'error';

export interface BatchItemResult {
  index: number;
  status: BatchItemStatus;
  /** The link inserted, or the one that was already there. */
  id?: string;
  url?: string;
  /** Lists added to an already-saved link. */
  listsAdded?: CaptureList[];
  error?: string;
}

export interface BatchResult {
  inserted: number;
  skipped: number;
  errors: number;
  results: BatchItemResult[];
  /** Echo on the run's next batch. orderBase is null until a batch has inserted something. */
  run: { startedAt: string; orderBase: number | null };
}

export type ParsedBatchResult = { ok: true; value: ParsedBatch } | { ok: false; error: string };

const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value);

/**
 * Validate a batch body: `{ items: [...], run?: { startedAt?, orderBase? } }`.
 * The envelope failing is an error for the whole request; an item failing is
 * an error for that item only (the rest still save). `spaceId` and `tagIds`
 * are not accepted in a batch: a resync never files.
 */
export function parseCaptureBatch(body: unknown, options: ParseCaptureOptions): ParsedBatchResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' };
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.items)) return { ok: false, error: 'items must be an array' };
  if (b.items.length === 0) return { ok: false, error: 'items is empty' };
  if (b.items.length > MAX_BATCH_ITEMS) return { ok: false, error: `At most ${MAX_BATCH_ITEMS} items per batch` };

  const now = options.now ?? Date.now();
  const rawRun = (b.run && typeof b.run === 'object' && !Array.isArray(b.run) ? b.run : {}) as Record<string, unknown>;
  const started = parseSavedAt(rawRun.startedAt, now);
  const startedMs = started.ok && started.value ? Date.parse(started.value) : NaN;
  const startedAt = new Date(Number.isFinite(startedMs) && now - startedMs <= RUN_MAX_AGE_MS ? startedMs : now).toISOString();
  let orderBase: number | null = null;
  if (rawRun.orderBase != null) {
    if (!isInt(rawRun.orderBase) || rawRun.orderBase < INT4_MIN || rawRun.orderBase > INT4_MAX - MAX_RUN_ITEMS) {
      return { ok: false, error: 'run.orderBase must be an integer' };
    }
    orderBase = rawRun.orderBase;
  }

  const items: BatchItem[] = b.items.map((raw, index): BatchItem => {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const r = raw as Record<string, unknown>;
      if (r.spaceId != null || (Array.isArray(r.tagIds) && r.tagIds.length)) {
        return { index, ok: false, error: 'spaceId and tagIds are not accepted in a batch' };
      }
      if (r.position != null && (!isInt(r.position) || r.position < 0 || r.position >= MAX_RUN_ITEMS)) {
        return { index, ok: false, error: `position must be an integer from 0 to ${MAX_RUN_ITEMS - 1}` };
      }
    }
    const parsed = parseCaptureInput(raw, { ...options, now });
    if (!parsed.ok) return { index, ok: false, error: parsed.error };
    const position = (raw as { position?: number }).position ?? index;
    return { index, ok: true, position, input: parsed.value };
  });
  return { ok: true, value: { items, run: { startedAt, orderBase } } };
}

/** created_at for an undated item: the run's start, one millisecond earlier per place. */
export const undatedCreatedAt = (startedAt: string, position: number) => new Date(Date.parse(startedAt) - position).toISOString();

/** The row a new batch item inserts (no order_index yet). */
function newRow(item: Extract<BatchItem, { ok: true }>, match: LinkMatch, run: BatchRun): NewCapturedLink {
  const { input } = item;
  const known = knownContent(input);
  // platform_saved_at ?? posted_at ?? the run's own time (savedAt.ts)
  const at = resyncCreatedAt(
    { postedAt: input.postedAt ?? null, platformSavedAt: input.platformSavedAt ?? null },
    undatedCreatedAt(run.startedAt, item.position),
  );
  return {
    url: input.url,
    title: input.title ? decodeHtmlEntities(input.title).trim() || null : null,
    description: input.description,
    favicon_url: input.favicon,
    preview_image_url: input.image || identifySource(input.url).fallbackImage,
    source: input.source,
    source_id: input.sourceId,
    lists: input.lists,
    captured_by: input.capturedBy,
    captured_client: input.client,
    url_key: match.urlKey,
    // The platform's own words are the excerpt; with none, the content was
    // never fetched (NULL), and no read is started behind a resync.
    ...(known.text ? { excerpt: known.text, content_meta: knownContentMeta(input.url, known), content_status: 'done' as const } : {}),
    created_at: at,
    updated_at: at,
    // Only when known, so a row without them is written exactly as before;
    // hg_saved_at is the database's own time on insert.
    ...(input.postedAt ? { posted_at: input.postedAt } : {}),
    ...(input.platformSavedAt ? { platform_saved_at: input.platformSavedAt } : {}),
  };
}

/**
 * Save a parsed batch. Reads: candidates for every item (one or a few
 * queries), the top of the stack once; writes: one insert, plus a lists
 * update for each already-saved item that joined a new list.
 */
export async function captureBatch(store: CaptureStore, batch: ParsedBatch): Promise<BatchResult> {
  const results: BatchItemResult[] = [];
  const valid = batch.items.filter((i): i is Extract<BatchItem, { ok: true }> => i.ok);
  const matches = valid.map((item) => linkMatchFor(item.input.url));
  const candidates = !valid.length
    ? []
    : store.findCandidatesMany
      ? await store.findCandidatesMany(matches)
      : (await Promise.all(matches.map((m) => store.findCandidates(m)))).flat();

  const toInsert: { item: Extract<BatchItem, { ok: true }>; row: NewCapturedLink }[] = [];
  /** Rows this batch is about to insert, as links, so a repeat inside the batch is caught. */
  const pending: CapturedLink[] = [];
  const listUpdates = new Map<string, { link: CapturedLink; lists: CaptureList[] }>();
  const byIndex = new Map<number, BatchItemResult>();

  valid.forEach((item, i) => {
    const match = matches[i]!;
    const found = pickMatch(candidates, match);
    if (found) {
      const entry = listUpdates.get(found.id) ?? { link: found, lists: [...(found.lists ?? [])] };
      const added = item.input.lists.filter((l) => !entry.lists.includes(l));
      entry.lists.push(...added);
      listUpdates.set(found.id, entry);
      byIndex.set(item.index, { index: item.index, status: 'skipped', id: found.id, url: found.url, ...(added.length ? { listsAdded: added } : {}) });
      return;
    }
    const twin = pickMatch(pending, match);
    if (twin) {
      byIndex.set(item.index, { index: item.index, status: 'skipped', url: twin.url, error: 'Repeated in this batch' });
      return;
    }
    const row = newRow(item, match, batch.run);
    pending.push({ ...row, id: `pending-${item.index}`, created_at: row.created_at ?? '' } as CapturedLink);
    toInsert.push({ item, row });
  });

  let orderBase = batch.run.orderBase;
  if (toInsert.length) {
    if (orderBase == null) {
      const top = store.topOrderIndex ? await store.topOrderIndex() : 1;
      // Room below the current top for a whole run: newest (position 0) first.
      orderBase = Math.max(INT4_MIN, top - 1 - MAX_RUN_ITEMS);
    }
    const rows = toInsert.map(({ item, row }) => ({ ...row, order_index: orderBase! + item.position }));
    const inserted = await insertAll(store, rows);
    toInsert.forEach(({ item }, i) => {
      const link = inserted[i];
      if (link && 'id' in link) byIndex.set(item.index, { index: item.index, status: 'inserted', id: link.id, url: link.url });
      else if (link && 'existing' in link) byIndex.set(item.index, { index: item.index, status: 'skipped', id: link.existing.id, url: link.existing.url });
      else byIndex.set(item.index, { index: item.index, status: 'error', error: 'Couldn’t save this item' });
    });
  }

  for (const { link, lists } of listUpdates.values()) {
    if (lists.length !== (link.lists ?? []).length) await store.setLists(link.id, lists);
  }

  for (const item of batch.items) {
    results.push(item.ok ? byIndex.get(item.index)! : { index: item.index, status: 'error', error: item.error });
  }
  return {
    inserted: results.filter((r) => r.status === 'inserted').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    errors: results.filter((r) => r.status === 'error').length,
    results,
    run: { startedAt: batch.run.startedAt, orderBase },
  };
}

type Inserted = CapturedLink | { existing: CapturedLink } | null;

/**
 * One write for the whole batch. If a row loses a race on the unique
 * (source, source_id) index the write is refused whole; then each row goes
 * alone, and a row that lost is reported as the link that won.
 */
async function insertAll(store: CaptureStore, rows: NewCapturedLink[]): Promise<Inserted[]> {
  const one = async (row: NewCapturedLink): Promise<Inserted> => {
    try {
      return store.insertLinks ? (await store.insertLinks([row]))[0] ?? null : await store.insertLink(row);
    } catch (err) {
      if (!(err instanceof CaptureConflictError)) throw err;
      const match = linkMatchFor(row.url);
      const winner = pickMatch(await store.findCandidates(match), match);
      return winner ? { existing: winner } : null;
    }
  };
  if (!store.insertLinks) {
    const out: Inserted[] = [];
    for (const row of rows) out.push(await one(row));
    return out;
  }
  try {
    const inserted = await store.insertLinks(rows);
    // PostgREST returns rows in the order sent; match by url to be safe.
    return rows.map((row) => inserted.find((l) => l.url === row.url && l.source_id === row.source_id) ?? null);
  } catch (err) {
    if (!(err instanceof CaptureConflictError)) throw err;
    const out: Inserted[] = [];
    for (const row of rows) out.push(await one(row));
    return out;
  }
}
