import type { SyncSite } from './syncListen';

/** Pages a sync tab can be on: X's bookmarks, any Pinterest page (your username isn't known in advance), YouTube playlists. */
export const SYNC_LIST_MATCHES = [
  'https://x.com/i/bookmarks*',
  'https://twitter.com/i/bookmarks*',
  'https://*.pinterest.com/*',
  'https://www.youtube.com/playlist*',
];

export function syncSiteOf(host: string): SyncSite | null {
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host === 'pinterest.com' || host.endsWith('.pinterest.com')) return 'pinterest';
  if (host === 'www.youtube.com') return 'youtube';
  return null;
}
