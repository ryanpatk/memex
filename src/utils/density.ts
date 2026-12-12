import { useEffect, useSyncExternalStore } from 'react';
import { defaultDensity, isWorkMode, nextDensity, parseDensity, type Density } from '@memex/core';
import { isPhone } from './phone';
import { setWorkModeQuiet } from './sound';

/*
 * The device's density (docs/decks.md → Density): Cozy, Compact or Dense,
 * kept in localStorage like the layout, and read synchronously so the first
 * frame is already right (no layout shift). A saved view or a deck may carry
 * its own (core `parseViewDefinition`, `parseDeckLayout`), which wins.
 */

const KEY = 'memex.density';
const listeners = new Set<() => void>();

const read = (): Density => {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    // Storage unavailable: the default
  }
  return parseDensity(stored, defaultDensity(typeof window !== 'undefined' && isPhone()));
};

let current: Density = typeof window === 'undefined' ? 'cozy' : read();

export const deviceDensity = () => current;

export const setDeviceDensity = (next: Density) => {
  current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Storage unavailable: this visit only
  }
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The device's density, live. */
export const useDeviceDensity = () => useSyncExternalStore(subscribe, deviceDensity, deviceDensity);

/** A surface's density: its own override (a saved view's, a deck's), else the device's. */
export const useDensity = (override?: Density | null): Density => {
  const device = useDeviceDensity();
  return override ?? device;
};

/** Work mode while this page shows: no cue sounds (the CSS does the rest, `.is-work`). */
export const useWorkMode = (density: Density) => {
  const work = isWorkMode(density);
  useEffect(() => {
    setWorkModeQuiet(work);
    return () => setWorkModeQuiet(false);
  }, [work]);
  return work;
};

/* ---------- The D key ---------- */

interface DensityKeyTarget {
  get: () => Density;
  set: (next: Density) => void;
}
let keyTarget: DensityKeyTarget | null = null;

/** A page whose density isn't the device's (a deck's own) takes the D key while it shows. */
export const useDensityKeyTarget = (target: DensityKeyTarget | null) => {
  useEffect(() => {
    if (!target) return;
    keyTarget = target;
    return () => {
      if (keyTarget === target) keyTarget = null;
    };
  }, [target]);
};

const isTyping = (target: EventTarget | null) =>
  Boolean((target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], .cm-editor'));

/** D (no modifiers, outside a text field and a sheet) moves to the next density. Mounted by the shell. */
export const useDensityKey = () => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== 'd' && event.key !== 'D') || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
      if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (keyTarget) keyTarget.set(nextDensity(keyTarget.get()));
      else setDeviceDensity(nextDensity(current));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
};
