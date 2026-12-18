/**
 * Isolated world, on HyperGarden's own pages (and localhost while
 * developing): the extension's end of hypergarden-sync-v1
 * (docs/extension-sync.md → Bridge protocol). The page talks to it with
 * window.postMessage; it talks to the background over a port. Only messages
 * from this window and this origin, of the exact shape the protocol allows,
 * are passed on; the background checks again.
 */
import { browser, type Browser } from 'wxt/browser';
import { parseAppMessage, parseExtensionMessage } from '../../packages/core/src/sync/protocol';

export const SYNC_PORT = 'hypergarden-sync';

export function bridgeApp(): void {
  let port: Browser.runtime.Port | null = null;
  const connect = () => {
    if (port) return port;
    try {
      port = browser.runtime.connect({ name: SYNC_PORT });
    } catch {
      return null; // the extension was reloaded or removed under the page
    }
    port.onMessage.addListener((message: unknown) => {
      const parsed = parseExtensionMessage(message);
      if (parsed) window.postMessage(parsed, location.origin);
    });
    // The background can go to sleep; connect again on the next message.
    port.onDisconnect.addListener(() => {
      port = null;
    });
    return port;
  };

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const message = parseAppMessage(event.data);
    if (!message) return;
    try {
      connect()?.postMessage(message);
    } catch {
      port = null;
      connect()?.postMessage(message);
    }
  });
  connect();
}
