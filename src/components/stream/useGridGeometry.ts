import { useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import { masonryGeometry, type MasonryGeometry } from '../../utils/masonry';

const parsePx = (value: string) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The grid's columns from its element: the element's width and the CSS
 * `column-gap` / `row-gap` it is given (theme tokens, per density and screen
 * width), through masonryGeometry. The grid (MasonryLayout) and its loading
 * placeholder (CardsSkeleton) both use this on an element with the same
 * classes in the same place, so the placeholder has exactly the columns the
 * cards arrive in. Measured before the first paint (a layout effect).
 */
export const useGridGeometry = (ref: RefObject<HTMLElement | null>, minColumnWidth: number): MasonryGeometry => {
  const [width, setWidth] = useState(0);
  const [gaps, setGaps] = useState({ column: 12, row: 12 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const style = getComputedStyle(el);
      setGaps((prev) => {
        const column = parsePx(style.columnGap);
        const row = parsePx(style.rowGap);
        return prev.column === column && prev.row === row ? prev : { column, row };
      });
      setWidth(el.clientWidth);
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
    // minColumnWidth: a density change changes the gaps without resizing the grid
  }, [minColumnWidth, ref]);

  return useMemo(() => masonryGeometry(width, minColumnWidth, gaps.column, gaps.row), [gaps.column, gaps.row, minColumnWidth, width]);
};
