import { useCallback, useEffect, useState } from 'react';

const PAGE = 40;
/** Rows are added while the end of the list is this close to the screen. */
const AHEAD_PX = 1200;

/**
 * How much of a long list to render: a page to start with, more as you
 * scroll towards its end, back to a page when `resetKey` changes. Keeps a
 * List or Table of thousands from re-rendering (and re-styling) every row
 * each time something is saved or a sheet opens over it.
 *
 * Put `endRef` on an empty element after the list. `showAtLeast` renders
 * down to a row that isn't there yet (the End key).
 */
export const useShownCount = (total: number, resetKey: string) => {
  const [state, setState] = useState({ key: resetKey, count: PAGE });
  if (state.key !== resetKey) setState({ key: resetKey, count: PAGE });
  const [end, endRef] = useState<HTMLElement | null>(null);
  const count = Math.min(state.count, total);

  useEffect(() => {
    if (!end || count >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setState((s) => ({ ...s, count: s.count + PAGE }));
      },
      { root: end.closest('.mc-shell-main'), rootMargin: `${AHEAD_PX}px 0px` },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [count, end, total]);

  const showAtLeast = useCallback((n: number) => setState((s) => (s.count >= n ? s : { ...s, count: n })), []);
  return { count, endRef, showAtLeast };
};
