// Isolated world on the lists a sync walks: drives a sync tab (utils/syncDriver.ts).
// In any other tab it asks the background once and does nothing.
import { defineContentScript } from 'wxt/utils/define-content-script';
import { driveSync } from '@/utils/syncDriver';
import { SYNC_LIST_MATCHES, syncSiteOf } from '@/utils/syncMatches';

export default defineContentScript({
  matches: SYNC_LIST_MATCHES,
  runAt: 'document_end',
  main() {
    const site = syncSiteOf(location.hostname);
    if (site) void driveSync(site);
  },
});
