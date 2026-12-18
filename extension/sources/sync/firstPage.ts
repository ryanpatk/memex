// Words for a sync run that got no first page (utils/syncWalker.ts, utils/syncDriver.ts). Pure, so it is tested.
import type { SyncSource } from '../../../packages/core/src/sync/protocol';

/**
 * No first page this long after the tab opened (or last said hello): stop and
 * say why, so a run never sits at 0. The tab's own driver gives up at 18 s
 * with a better message; this covers a tab whose driver never ran or was
 * frozen.
 */
export const FIRST_PAGE_MS = 25_000;
const LIST_NAME: Record<SyncSource, string> = { x: 'bookmarks', pinterest: 'saved pins', youtube: 'liked videos' };
const LIST_URL: Record<SyncSource, string> = { x: 'x.com/i/history', pinterest: 'pinterest.com', youtube: 'youtube.com/playlist?list=LL' };

/** Why a run got no first page, in words, from where its tab is (host and path only). */
export function firstPageMessage(source: SyncSource, saidHello: boolean, where: string | null): string {
  const on = where ? ` (on ${where})` : '';
  if (!saidHello) return `The ${source === 'x' ? 'X' : source === 'pinterest' ? 'Pinterest' : 'YouTube'} tab never connected${on}. Reload the extension in chrome://extensions and try again.`;
  return `No ${LIST_NAME[source]} received${where ? ` from ${where}` : ''} in ${FIRST_PAGE_MS / 1000} s. Open ${LIST_URL[source]} in a tab and click Sync again.`;
}

/** host + path of a URL, nothing else (no query, no hash). */
export function wherePart(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname}`;
  } catch {
    return null;
  }
}

/** A tab's label, once: X draws some twice ("BookmarksBookmarks"), cut to 24 characters. */
export function tabLabel(text: string): string {
  let label = text.replace(/\s+/g, ' ').trim();
  const half = label.length / 2;
  if (Number.isInteger(half) && half > 0 && label.slice(0, half) === label.slice(half)) label = label.slice(0, half);
  return label.slice(0, 24);
}

/** Cut a message to `max` characters at a word boundary, with an ellipsis if cut. */
export function fitMessage(text: string, max = 300): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}
