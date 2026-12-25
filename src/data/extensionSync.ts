/*
 * The app's end of hypergarden-sync-v1 (docs/extension-sync.md): asks the
 * browser extension whether it is there (PING), starts and cancels a sync,
 * and listens for its progress. One store for the page; the Sync sheet and the
 * top bar's sync keys both read it and start runs through it, so they always
 * show the same run and only one can start, and the shell keeps it listening so Everything refreshes as synced
 * items arrive, also with the sheet closed. No writes: the extension saves
 * through memex-api; this only re-reads the links.
 */
import { parseExtensionMessage, syncAppMessage, type SyncMode, type SyncSource } from '@memex/core';
import { busyLine, finishedLine, INITIAL_SYNC_STATE, isRunning, reduceSync, runningSource, type SyncEvent, type SyncState } from '../utils/extensionSync';
import { notices } from '../utils/notices';
import { CACHE_KEYS } from './changes';
import { queryClient } from './queryClient';

/** How long to wait for the extension to answer a PING. */
const PING_TIMEOUT_MS = 1500;
/** How long a run asked for may go unanswered before the extension is asked whether it has it. */
const START_ANSWER_MS = 2500;
/** Re-read the links at most this often while items arrive. */
const REFRESH_MS = 1500;

let state: SyncState = INITIAL_SYNC_STATE;
const subscribers = new Set<() => void>();
let listening = false;
let pingTimer: ReturnType<typeof setTimeout> | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let lastInserted = new Map<SyncSource, number>();
/** The run this page asked for that the extension hasn't answered yet, and the PING that asks about it. */
let unanswered: SyncSource | null = null;
let confirmId: string | null = null;
let startTimer: ReturnType<typeof setTimeout> | undefined;
/** The run the top bar started: a toast says how it ended (the Sync sheet says so in its row). */
let announced: SyncSource | null = null;

const dispatch = (event: SyncEvent) => {
  const next = reduceSync(state, event);
  if (next === state) return;
  state = next;
  subscribers.forEach((fn) => fn());
  if (announced && !isRunning(state.runs[announced])) {
    const source = announced;
    announced = null;
    notices.publish(finishedLine(source, state.runs[source]));
  }
};

const answered = () => {
  unanswered = null;
  confirmId = null;
  clearTimeout(startTimer);
};

const refreshLinks = () => {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: [...CACHE_KEYS.links] }), REFRESH_MS);
};

const newId = () => Math.random().toString(36).slice(2, 12);
const post = (message: object) => window.postMessage(message, window.location.origin);

function onMessage(event: MessageEvent<unknown>) {
  if (event.source !== window || event.origin !== window.location.origin) return;
  let message = parseExtensionMessage(event.data);
  if (!message) return;
  if (message.type === 'PONG') {
    clearTimeout(pingTimer);
    if (unanswered) {
      // A PONG on its way since before the run was asked for doesn't know of it yet
      if (message.running || message.id === confirmId) answered();
      else message = { ...message, running: state.runs[unanswered] ?? null };
    }
  }
  if (message.type === 'SYNC_PROGRESS') {
    if (message.source === unanswered) answered();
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

/** No word on the run: ask whether the extension has it; no answer to that either and it's gone (reloaded, removed). */
function confirmStart(): void {
  const source = unanswered;
  if (!source) return;
  confirmId = newId();
  startTimer = setTimeout(() => {
    answered();
    dispatch({ type: 'lost', source });
  }, PING_TIMEOUT_MS);
  post(syncAppMessage('PING', { id: confirmId }));
}

/** Start a run. It shows as starting at once, everywhere; while any run is going this does nothing and returns false. */
export function startExtensionSync(source: SyncSource, mode: SyncMode): boolean {
  if (runningSource(state)) return false;
  listenForExtension();
  lastInserted.set(source, 0);
  answered();
  unanswered = source;
  startTimer = setTimeout(confirmStart, START_ANSWER_MS);
  dispatch({ type: 'start', source, mode });
  post(syncAppMessage('START_SYNC', { id: newId(), source, mode }));
  return true;
}

/** Whether the extension is there, once it has answered or had its 1.5 s. */
const presenceKnown = () =>
  new Promise<void>((resolve) => {
    if (state.presence !== 'detecting') return resolve();
    const stop = subscribeExtensionSync(() => {
      if (state.presence === 'detecting') return;
      stop();
      resolve();
    });
    pingExtension();
  });

/**
 * The top bar's one press: the Sync sheet's Sync (incremental), and it always
 * answers. started: a toast will say how it ended · busy: a toast says what
 * is running · setup: no extension, or no access token in it, so the caller
 * shows the Sync sheet, which says what to do.
 */
export async function requestExtensionSync(source: SyncSource): Promise<'started' | 'busy' | 'setup'> {
  if (!runningSource(state)) {
    await presenceKnown();
    if (state.presence !== 'ready') return 'setup';
  }
  if (!startExtensionSync(source, 'incremental')) {
    notices.publish(busyLine(state, source));
    return 'busy';
  }
  announced = source;
  return 'started';
}

export function cancelExtensionSync(source: SyncSource): void {
  post(syncAppMessage('CANCEL_SYNC', { id: newId(), source }));
}

export const subscribeExtensionSync = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};
export const extensionSyncSnapshot = () => state;

/** Tests only. */
export const resetExtensionSync = () => {
  answered();
  clearTimeout(pingTimer);
  clearTimeout(refreshTimer);
  if (listening) window.removeEventListener('message', onMessage);
  listening = false;
  announced = null;
  subscribers.clear();
  state = INITIAL_SYNC_STATE;
  lastInserted = new Map();
};
