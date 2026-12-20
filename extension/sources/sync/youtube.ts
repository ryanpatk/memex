// YouTube liked videos (https://www.youtube.com/playlist?list=LL): the first
// page is the page's own `ytInitialData`, later pages the `youtubei/v1/browse`
// continuations it loads. Neither says when you liked a video (no liked-at or
// added-at field), so a like has no platformSavedAt; its place in the list is its
// order (docs/extension-sync.md → YouTube).
import { isRecord, str, type SyncItem, type SyncPage } from './types';

export const YT_BROWSE_RE = /\/youtubei\/v1\/browse(?:\?|$)/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const textOf = (value: unknown): string | undefined => {
  if (!isRecord(value)) return undefined;
  if (typeof value.simpleText === 'string') return str(value.simpleText);
  if (Array.isArray(value.runs)) return str(value.runs.map((r) => (isRecord(r) && typeof r.text === 'string' ? r.text : '')).join(''));
  return str(value.content);
};

function fromRenderer(r: Record<string, unknown>): SyncItem | null {
  const id = str(r.videoId);
  if (!id || !VIDEO_ID_RE.test(id)) return null;
  // A video that was removed or made private keeps its place but has nothing to show.
  if (r.isPlayable === false && !textOf(r.shortBylineText)) return null;
  const title = textOf(r.title);
  const channel = textOf(r.shortBylineText);
  const length = textOf(r.lengthText);
  return {
    url: `https://www.youtube.com/watch?v=${id}`,
    source: 'youtube',
    sourceId: id,
    lists: ['liked'],
    title,
    authorName: channel,
    description: [channel, length].filter(Boolean).join(' · ') || undefined,
    image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

/** Newer layouts draw a playlist entry as a lockupViewModel. */
function fromLockup(r: Record<string, unknown>): SyncItem | null {
  const id = str(r.contentId);
  if (!id || !VIDEO_ID_RE.test(id) || (r.contentType && r.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO')) return null;
  const meta = (r.metadata as { lockupMetadataViewModel?: Record<string, unknown> } | undefined)?.lockupMetadataViewModel;
  const title = textOf(meta?.title);
  const rows = (meta?.metadata as { contentMetadataViewModel?: { metadataRows?: { metadataParts?: { text?: unknown }[] }[] } } | undefined)?.contentMetadataViewModel?.metadataRows;
  const channel = textOf(rows?.[0]?.metadataParts?.[0]?.text);
  return {
    url: `https://www.youtube.com/watch?v=${id}`,
    source: 'youtube',
    sourceId: id,
    lists: ['liked'],
    title,
    authorName: channel,
    description: channel,
    image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

/**
 * The continuation token in a continuationItemRenderer (or anything else):
 * `continuationEndpoint.continuationCommand.token`, the same wrapped in
 * `commandExecutorCommand.commands[]`, any nested `continuationCommand.token`,
 * or the older `nextContinuationData.continuation`. First one found wins.
 */
export function continuationToken(node: unknown, depth = 0): string | null {
  if (depth > 12 || !node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const token = continuationToken(child, depth + 1);
      if (token) return token;
    }
    return null;
  }
  const record = node as Record<string, unknown>;
  const direct = str((record.continuationCommand as { token?: unknown } | undefined)?.token);
  if (direct) return direct;
  const legacy = str((record.nextContinuationData as { continuation?: unknown } | undefined)?.continuation) ?? str((record.reloadContinuationData as { continuation?: unknown } | undefined)?.continuation);
  if (legacy) return legacy;
  for (const value of Object.values(record)) {
    const token = continuationToken(value, depth + 1);
    if (token) return token;
  }
  return null;
}

/** Walk a ytInitialData or browse answer, collecting playlist entries in order and the last continuation token. */
function walk(node: unknown, page: { items: SyncItem[]; cursor: string | null }, depth = 0): void {
  if (depth > 40 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, page, depth + 1);
    return;
  }
  const record = node as Record<string, unknown>;
  if (isRecord(record.playlistVideoRenderer)) {
    const item = fromRenderer(record.playlistVideoRenderer);
    if (item) page.items.push(item);
    return;
  }
  if (isRecord(record.lockupViewModel)) {
    const item = fromLockup(record.lockupViewModel);
    if (item) page.items.push(item);
    return;
  }
  // The list's next-page marker: `continuationItemRenderer`, or in the 2026 layout
  // `continuationItemViewModel` (its token under continuationCommand.innertubeCommand).
  if (isRecord(record.continuationItemRenderer) || isRecord(record.continuationItemViewModel)) {
    const token = continuationToken(record.continuationItemRenderer ?? record.continuationItemViewModel);
    if (token) page.cursor = token;
    return;
  }
  // Older layouts: `continuations: [{ nextContinuationData: { continuation } }]` beside the list.
  if (isRecord(record.nextContinuationData)) {
    const token = str(record.nextContinuationData.continuation);
    if (token) page.cursor = token;
    return;
  }
  // Skip the parts of the page that aren't the list (sidebar, header, other shelves).
  for (const [key, value] of Object.entries(record)) {
    if (key === 'sidebar' || key === 'header' || key === 'topbar' || key === 'microformat' || key === 'frameworkUpdates') continue;
    walk(value, page, depth + 1);
  }
}

/** Does this answer hold the liked list (or a continuation of it), however empty? */
function hasPlaylistContext(node: unknown, depth = 0): boolean {
  if (depth > 40 || !node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((child) => hasPlaylistContext(child, depth + 1));
  const record = node as Record<string, unknown>;
  if (
    'appendContinuationItemsAction' in record ||
    'reloadContinuationItemsCommand' in record ||
    'playlistVideoListRenderer' in record ||
    'continuationItems' in record ||
    'continuationItemViewModel' in record ||
    'lockupViewModel' in record
  ) {
    return true;
  }
  return Object.entries(record).some(([key, value]) => key !== 'sidebar' && key !== 'header' && key !== 'topbar' && key !== 'frameworkUpdates' && hasPlaylistContext(value, depth + 1));
}

const SKIP_KEYS = new Set(['sidebar', 'header', 'topbar', 'microformat', 'frameworkUpdates']);

/** Every value under `key` in the answer, in document order (skipping the sidebar and header). */
function findAll(node: unknown, key: string, out: unknown[] = [], depth = 0): unknown[] {
  if (depth > 40 || !node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, key, out, depth + 1);
    return out;
  }
  for (const [k, value] of Object.entries(node as Record<string, unknown>)) {
    if (SKIP_KEYS.has(k)) continue;
    if (k === key) out.push(value);
    else findAll(value, key, out, depth + 1);
  }
  return out;
}

const isLockupEntry = (entry: unknown) => isRecord(entry) && isRecord(entry.lockupViewModel);

/**
 * Arrays whose entries are `lockupViewModel`s (the 2026 layout's videos),
 * each with the key it sits under and how many lockups it holds.
 */
function lockupArrays(node: unknown, key = '', out: { key: string; list: unknown[]; lockups: number }[] = [], depth = 0) {
  if (depth > 40 || !node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    const lockups = node.filter(isLockupEntry).length;
    if (lockups) out.push({ key, list: node, lockups });
    for (const child of node) lockupArrays(child, key, out, depth + 1);
    return out;
  }
  for (const [k, value] of Object.entries(node as Record<string, unknown>)) {
    if (!SKIP_KEYS.has(k)) lockupArrays(value, k, out, depth + 1);
  }
  return out;
}

/** The array holding the most lockups: the liked videos, with their continuation item beside them. */
const mainLockupArray = (json: unknown) => lockupArrays(json).sort((a, b) => b.lockups - a.lockups)[0] ?? null;

/**
 * The part of an answer that is the liked list: the playlist's own
 * `playlistVideoListRenderer` (its `contents` and `continuations`), else a
 * continuation's `continuationItems` (`appendContinuationItemsAction` or
 * `reloadContinuationItemsCommand`), else the array of `lockupViewModel`
 * videos (the 2026 layout; its `continuationItemViewModel` sits beside
 * them), else null (an unfamiliar layout: the whole answer is walked).
 * Anything outside it, such as chips, shelves or another section's
 * continuation, is never read, so its token can't stand in for the list's.
 */
function listScope(json: unknown): unknown[] | null {
  const lists = findAll(json, 'playlistVideoListRenderer').filter(isRecord);
  if (lists.length) return lists.flatMap((l) => [l.contents, l.continuations]);
  const actions = [...findAll(json, 'appendContinuationItemsAction'), ...findAll(json, 'reloadContinuationItemsCommand')].filter(isRecord);
  if (actions.length) return actions.map((a) => a.continuationItems);
  const lockups = mainLockupArray(json);
  if (lockups) return [lockups.list];
  return null;
}

/**
 * One page of liked videos, newest like first. No dates: YouTube doesn't give
 * them. An answer that isn't the list (the guide, the account menu, another
 * shelf) says nothing about it, so it is never "the end".
 */
export function parseYouTubeLikes(json: unknown): SyncPage {
  const page = { items: [] as SyncItem[], cursor: null as string | null };
  walk(listScope(json) ?? json, page);
  if (!page.items.length && !page.cursor && !hasPlaylistContext(json)) return { items: [], cursor: null, end: false };
  return { items: page.items, cursor: page.cursor, end: !page.cursor };
}

/**
 * A short, content-free description of an answer for a stop message: the
 * keys of the list's last entry (where a continuation should be) and the
 * answer's top-level keys. Never titles, ids or tokens.
 */
export function youtubeShape(json: unknown): string {
  const keys = (v: unknown) => (isRecord(v) ? Object.keys(v).slice(0, 6).join(',') : Array.isArray(v) ? 'array' : typeof v);
  const lists = findAll(json, 'playlistVideoListRenderer').filter(isRecord);
  const contents = lists.flatMap((l) => (Array.isArray(l.contents) ? l.contents : []));
  const actions = [...findAll(json, 'appendContinuationItemsAction'), ...findAll(json, 'reloadContinuationItemsCommand')].filter(isRecord);
  const items = actions.flatMap((a) => (Array.isArray(a.continuationItems) ? a.continuationItems : []));
  const entries = contents.length ? contents : items;
  const top = `top-level keys: ${keys(json) || 'none'}`;
  const anywhere = `continuationItemViewModel: ${findAll(json, 'continuationItemViewModel').length ? 'yes' : 'no'}; continuationItemRenderer: ${findAll(json, 'continuationItemRenderer').length ? 'yes' : 'no'}`;
  if (entries.length) return `last entry keys: ${keys(entries[entries.length - 1]) || 'none'}; ${anywhere}; ${top}`.slice(0, 200);
  // No known list: say where the lockup videos are and what follows the last one.
  const lockups = mainLockupArray(json);
  if (!lockups) return `no list entries; ${anywhere}; ${top}`.slice(0, 200);
  let lastIndex = -1;
  lockups.list.forEach((entry, i) => {
    if (isLockupEntry(entry)) lastIndex = i;
  });
  const after = lockups.list[lastIndex + 1];
  return `${lockups.lockups} lockups in ${lockups.key || 'array'}; last entry keys: ${keys(lockups.list[lastIndex])}; next: ${after === undefined ? 'none' : keys(after)}; ${anywhere}`.slice(0, 200);
}
