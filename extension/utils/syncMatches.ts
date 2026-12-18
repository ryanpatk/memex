import type { SyncSite } from './syncListen';

/**
 * Pages a sync tab can be on: any X page (X sends /i/bookmarks on to
 * /i/history, and may move it again), any Pinterest page (your username isn't
 * known in advance), YouTube playlists. Safe on every page: the driver stops
 * at once unless the background says the tab is a run's own, and the
 * listener does nothing until the driver enables it.
 */
export const SYNC_LIST_MATCHES = [
  'https://x.com/*',
  'https://twitter.com/*',
  'https://*.pinterest.com/*',
  'https://www.youtube.com/playlist*',
];

export function syncSiteOf(host: string): SyncSite | null {
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host === 'pinterest.com' || host.endsWith('.pinterest.com')) return 'pinterest';
  if (host === 'www.youtube.com') return 'youtube';
  return null;
}
