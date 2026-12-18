import { useEffect, useSyncExternalStore } from 'react';
import { extensionSyncSnapshot, listenForExtension, pingExtension, subscribeExtensionSync } from '../data/extensionSync';

/** The extension's sync state; asks again when the sheet opens and when the window comes back into focus. */
export function useExtensionSync(active: boolean) {
  const state = useSyncExternalStore(subscribeExtensionSync, extensionSyncSnapshot, extensionSyncSnapshot);
  useEffect(() => {
    if (!active) return;
    pingExtension();
    const again = () => pingExtension();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [active]);
  return state;
}

/** Keep listening for synced items (the shell), so Everything refreshes as they arrive. */
export function useExtensionSyncListener() {
  useEffect(() => listenForExtension(), []);
}
