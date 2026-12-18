// MAIN world on the lists a sync walks: sees the page's own list answers
// (utils/syncListen.ts). Idle unless the driver turns it on in a sync tab.
import { defineContentScript } from 'wxt/utils/define-content-script';
import { listenForSync } from '@/utils/syncListen';
import { SYNC_LIST_MATCHES } from '@/utils/syncMatches';

export default defineContentScript({
  matches: SYNC_LIST_MATCHES,
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    listenForSync();
  },
});
