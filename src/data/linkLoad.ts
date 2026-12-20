import { useEffect, useState, useSyncExternalStore } from 'react';

/*
 * How the links' read is going (data/linkSync.ts), for an honest bar: on a
 * first visit “Loading 6,000 of 23,694…” instead of a blank grid or a count
 * of whatever happened to arrive first; with this device's copy on screen, a
 * quiet line while the changes since come in.
 */

export interface LinkLoad {
  /** `loading`: nothing on screen yet. `syncing`: the cached cards show while this runs. */
  phase: 'idle' | 'loading' | 'syncing';
  /** Rows in so far, and the total once the first page has said (null before, and for a delta). */
  loaded: number;
  total: number | null;
  /** A full read (pages, with a total) or the changes since last time. */
  mode: 'full' | 'delta' | null;
  /** When this read started (performance.now()), so a quick delta can stay silent. */
  startedAt: number;
}

const IDLE: LinkLoad = { phase: 'idle', loaded: 0, total: null, mode: null, startedAt: 0 };

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

export const createLinkLoadStore = (clock: () => number = now) => {
  let state: LinkLoad = IDLE;
  /** Reads can overlap (a refetch while one runs): the line follows the newest. */
  let current = 0;
  const listeners = new Set<() => void>();
  const set = (next: LinkLoad) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** A read starts; returns its reporter. `cold`: no cards on screen yet. */
    begin(cold: boolean) {
      current += 1;
      const id = current;
      set({ phase: cold ? 'loading' : 'syncing', loaded: 0, total: null, mode: null, startedAt: clock() });
      return {
        progress(progress: { loaded: number; total: number | null; mode: 'full' | 'delta' }) {
          if (id !== current) return;
          // Never backwards (pages land in any order; a fallback restarts at the first page)
          const loaded = state.mode === progress.mode ? Math.max(state.loaded, progress.loaded) : progress.loaded;
          set({ ...state, loaded, total: progress.total, mode: progress.mode });
        },
        end() {
          if (id === current) set(IDLE);
        },
      };
    },
  };
};

export const linkLoad = createLinkLoadStore();

/** The links' read as it goes (see linkLoad). */
export const useLinkLoad = (): LinkLoad => useSyncExternalStore(linkLoad.subscribe, linkLoad.get, linkLoad.get);

/** A sync behind cards already on screen stays silent this long (most finish well inside it). */
export const QUIET_SYNC_MS = 600;

/**
 * What the bar shows of the read: a first load at once (nothing else is on
 * screen); a sync behind the cached cards only once it has taken a moment.
 * Null: nothing to show.
 */
export const useShownLinkLoad = (): LinkLoad | null => {
  const load = useLinkLoad();
  /** The sync (by its start) that has run past the quiet spell. */
  const [lateSince, setLateSince] = useState<number | null>(null);
  useEffect(() => {
    if (load.phase !== 'syncing') return;
    const started = load.startedAt;
    const timer = setTimeout(() => setLateSince(started), Math.max(0, QUIET_SYNC_MS - (now() - started)));
    return () => clearTimeout(timer);
  }, [load.phase, load.startedAt]);
  if (load.phase === 'loading') return load;
  if (load.phase === 'syncing' && lateSince === load.startedAt) return load;
  return null;
};
