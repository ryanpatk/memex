/*
 * The app's end of hypergarden-sync-v1 (docs/extension-sync.md): asks the
 * browser extension whether it is there (PING), starts and cancels a sync,
 * and listens for its progress. One store for the page; the Sync sheet reads
 * it, and the shell keeps it listening so Everything refreshes as synced
 * items arrive, also with the sheet closed. No writes: the extension saves
 * through memex-api; this only re-reads the links.
 */
import { parseExtensionMessage, syncAppMessage, type SyncMode, type SyncSource } from '@memex/core';
import { INITIAL_SYNC_STATE, reduceSync, type SyncEvent, type SyncState } from '../utils/extensionSync';
import { CACHE_KEYS } from './changes';
import { queryClient } from './queryClient';

/** How long to wait for the extension to answer a PING. */
const PING_TIMEOUT_MS = 1500;
/** Re-read the links at most this often while items arrive. */
const REFRESH_MS = 1500;

let state: SyncState = INITIAL_SYNC_STATE;
const subscribers = new Set<() => void>();
let listening = false;
let pingTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let lastInserted = new Map<SyncSource, number>();

const dispatch = (event: SyncEvent) => {
  const next = reduceSync(state, event);
  if (next === state) return;
  state = next;
  subscribers.forEach((fn) => fn());
};

const refreshLinks = () => {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: [...CACHE_KEYS.links] }), REFRESH_MS);
};

const newId = () => Math.random().toString(36).slice(2, 12);
const post = (message: object) => window.postMessage(message, window.location.origin);

function onMessage(event: MessageEvent<unknown>) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const message = parseExtensionMessage(event.data);
  if (!message) return;
  if (message.type === 'PONG') clearTimeout(pingTimer);
  if (message.type === 'SYNC_PROGRESS') {
    const before = lastInserted.get(message.source) ?? 0;
    // A new run starts its count again.
    if (message.inserted > before || (message.phase !== 'scanning' && message.inserted > 0)) refreshLinks();
    lastInserted.set(message.source, message.inserted);
  }
  dispatch({ type: 'message', message });
}

/** Start listening (once per page). Cheap: one message listener. */
export function listenForExtension(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('message', onMessage);
}

/** Ask whether the extension is there; no answer in 1.5 s means it isn't. */
export function pingExtension(): void {
  listenForExtension();
  dispatch({ type: 'ping' });
  post(syncAppMessage('PING', { id: newId() }));
  clearTimeout(pingTimer);
  pingTimer = setTimeout(() => dispatch({ type: 'timeout' }), PING_TIMEOUT_MS);
}

export function startExtensionSync(source: SyncSource, mode: SyncMode): void {
  listenForExtension();
  lastInserted.set(source, 0);
  post(syncAppMessage('START_SYNC', { id: newId(), source, mode }));
}

export function cancelExtensionSync(source: SyncSource): void {
  post(syncAppMessage('CANCEL_SYNC', { id: newId(), source }));
}

export const subscribeExtensionSync = (fn: () => void) => {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
};
export const extensionSyncSnapshot = () => state;

/** Tests only. */
export const resetExtensionSync = () => {
  state = INITIAL_SYNC_STATE;
  lastInserted = new Map();
};
