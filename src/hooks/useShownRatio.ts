import { useCallback, useEffect, useRef, useState } from 'react';
import { getImageRatio, getShownRatio, setShownRatio } from '../utils/imageRatios';

/* One IntersectionObserver for every picture card. */
const callbacks = new WeakMap<Element, (entry: IntersectionObserverEntry) => void>();
let observer: IntersectionObserver | null = null;
const shared = () =>
  (observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) callbacks.get(entry.target)?.(entry);
  }));

/**
 * The aspect ratio a picture card shows. If the image's natural ratio is
 * already known when the card mounts, it uses that directly (so switching
 * from Compact to Cozy or returning from a deck never stays stuck on an old
 * guess). Otherwise it starts at what the card showed last (or `target`), and
 * moves to a newly learned `target` only while the card is below the viewport
 * or the first screen is settling: a card on screen never resizes mid-view.
 */
export const useShownRatio = (url: string, target: number) => {
  const [shown, setShown] = useState(() => getImageRatio(url) ?? getShownRatio(url) ?? target);
  const below = useRef(false);
  const node = useRef<Element | null>(null);
  const free = () => below.current || Boolean(node.current?.closest('.is-settling'));
  const latest = useRef(target);
  latest.current = target;

  const adopt = useCallback(
    (ratio: number) => {
      setShownRatio(url, ratio);
      setShown(ratio);
    },
    [url],
  );

  useEffect(() => {
    if (getShownRatio(url) !== shown) setShownRatio(url, shown);
    // sync initial mounted ratio; later changes go through adopt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    if (target !== shown && free()) adopt(target);
    // free() reads refs: the IntersectionObserver re-checks when they change
  }, [adopt, shown, target]);

  const ref = useCallback(
    (element: Element | null) => {
      node.current = element;
      if (!element) return;
      const io = shared();
      callbacks.set(element, (entry) => {
        const bottom = entry.rootBounds?.bottom ?? window.innerHeight;
        below.current = !entry.isIntersecting && entry.boundingClientRect.top >= bottom;
        if (free()) adopt(latest.current);
      });
      io.observe(element);
      return () => {
        io.unobserve(element);
        callbacks.delete(element);
        node.current = null;
      };
    },
    [adopt],
  );

  return [shown, ref] as const;
};
