import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { Deck } from './data';

const number = new Intl.NumberFormat();
export const color = (deck: Deck) => `var(--x-deck-${deck.color})`;
export const tint = (deck: Deck) => ({ '--c': color(deck) }) as CSSProperties;
export const count = (n: number, noun = 'card') => `${number.format(n)} ${noun}${n === 1 ? '' : 's'}`;
export const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((key) => key !== id) : [id, ...ids]);

/** A point in the window: the middle of whatever was opened. */
export interface Origin {
  x: number;
  y: number;
}
export const middleOf = (node: Element): Origin => {
  const box = node.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

const subscribeTo = (query: string) => (changed: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};
const NARROW = '(max-width: 900px)';
const subscribeNarrow = subscribeTo(NARROW);
/** The width at which the deck being built becomes a tray over the field. */
export const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches);

/**
 * A key is an instruction, not a gesture: what it does happens at once. The
 * page says which input spoke last and the skin drops its transitions for keys.
 */
export const useInputKind = () => {
  useEffect(() => {
    const root = document.documentElement;
    const key = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) root.dataset.r4Input = 'key';
    };
    const pointer = () => {
      root.dataset.r4Input = 'pointer';
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', pointer, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', pointer, true);
      delete root.dataset.r4Input;
    };
  }, []);
};
export const byKey = () => document.documentElement.dataset.r4Input === 'key';

/** A short tick under the thumb where the phone has one. Never required, never long. */
export const tick = () => {
  if (!byKey()) navigator.vibrate?.(8);
};

/** Put focus somewhere on purpose once the screen has changed, so it never falls back to the page. */
export const focusSoon = (find: () => HTMLElement | null | undefined) => {
  requestAnimationFrame(() => find()?.focus({ preventScroll: true }));
};

/** One window listener that always sees the latest state. */
export const useKeydown = (handler: (e: KeyboardEvent) => void) => {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
};

export interface ToastState {
  text: string;
  open: boolean;
  /** Counts announcements, so the same words twice are still said twice. */
  n: number;
  /** A way back (Undo) or a way to try again. */
  action?: { label: string; run: () => void };
  /** Something did not happen: a different mark, and it stays as long as an Undo does. */
  tone?: 'error';
}

const BRIEF = 3000;
const WITH_ACTION = 6000;

/**
 * What just happened, said once. One at a time. With an Undo it stays longer,
 * and it does not leave while the pointer or the focus is on it.
 */
export const useToast = () => {
  const [toast, setToast] = useState<ToastState>({ text: '', open: false, n: 0 });
  const timer = useRef(0);
  const life = useRef(BRIEF);
  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setToast((now) => ({ ...now, open: false }));
  }, []);
  const announce = useCallback(
    (text: string, way: { undo?: () => void; retry?: () => void } = {}) => {
      const action = way.undo ? { label: 'Undo', run: way.undo } : way.retry ? { label: 'Try again', run: way.retry } : undefined;
      window.clearTimeout(timer.current);
      setToast((now) => ({ text, action, tone: way.retry ? 'error' : undefined, open: true, n: now.n + 1 }));
      life.current = action ? WITH_ACTION : BRIEF;
      timer.current = window.setTimeout(dismiss, life.current);
    },
    [dismiss],
  );
  const hold = useCallback(() => window.clearTimeout(timer.current), []);
  const release = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(dismiss, life.current);
  }, [dismiss]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { toast, announce, dismiss, hold, release };
};
export type Toaster = ReturnType<typeof useToast>;
