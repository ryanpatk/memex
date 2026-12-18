// HyperGarden's own pages: the sync bridge (utils/appBridge.ts). Chrome matches
// http://localhost/* on every port.
import { defineContentScript } from 'wxt/utils/define-content-script';
import { bridgeApp } from '@/utils/appBridge';
import { SYNC_APP_MATCHES } from '../../packages/core/src/sync/protocol';

export default defineContentScript({
  matches: [...SYNC_APP_MATCHES],
  runAt: 'document_start',
  main() {
    bridgeApp();
  },
});
