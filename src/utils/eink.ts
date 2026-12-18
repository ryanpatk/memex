import { useEffect, useRef, type RefObject } from 'react';

/*
 * The e-ink settle for an element that stays mounted (eink.css has the
 * system; `.hg-eink` covers anything that mounts). The layout has already
 * snapped when this runs; this only refreshes what's there, in four visible
 * steps of opacity over ~140ms, on the compositor. A new call cancels the one
 * running, so typing fast never stacks them. Reduced motion: nothing.
 */
const SETTLE_MS = 140;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const running = new WeakMap<Element, Animation>();

export const einkSettle = (el: Element | null | undefined) => {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return;
  running.get(el)?.cancel();
  const animation = el.animate([{ opacity: 0.38 }, { opacity: 1 }], { duration: SETTLE_MS, easing: 'steps(4, jump-end)' });
  running.set(el, animation);
  animation.onfinish = () => running.delete(el);
};

/** Settles `ref`'s element each time `key` changes after the first render (a search narrowing the grid). */
export const useEinkSettle = (ref: RefObject<Element | null>, key: unknown) => {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    einkSettle(ref.current);
  }, [key, ref]);
};
