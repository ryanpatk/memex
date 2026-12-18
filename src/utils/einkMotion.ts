import { useEffect, useRef, useState } from 'react';

/**
 * Hypergarden E-Ink Refresh Choreography:
 *
 * Layout snaps instantaneously on frame 0 (zero animated width/height reflow or
 * bouncy springs). Immediately on state transitions (mode switches, Decks drawer
 * reveal, To-Read enter/exit, NoteEditor open/close, search/filter changes),
 * the surface performs a brief 150ms high-contrast ink-settle pass (`data-eink-refresh`)
 * inspired by E-Ink Carta partial refresh.
 *
 * Skips initial mount so cold loads have zero layout shift and zero flash.
 * CSS automatically disables the animation under `prefers-reduced-motion: reduce`.
 */
export const EINK_SETTLE_MS = 165;

export function useEinkRefresh(signature: string): boolean {
  const prevRef = useRef(signature);
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    if (prevRef.current === signature) return;
    prevRef.current = signature;

    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    setSettling(false);
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const rafId = window.requestAnimationFrame(() => {
      setSettling(true);
      timerId = setTimeout(() => {
        setSettling(false);
      }, EINK_SETTLE_MS);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [signature]);

  return settling;
}
