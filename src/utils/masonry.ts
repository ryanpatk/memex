/*
 * The Library grid's geometry as plain functions (no DOM, no React), so the
 * virtualized masonry (components/stream/MasonryLayout) stays cheap and
 * testable: lay out every item from known or estimated heights, then render
 * only the ones near the viewport.
 *
 * At 20,000+ cards a layout is numbers in typed arrays (struct of arrays),
 * not an object per card: one pass, five allocations, nothing for the
 * garbage collector to trace. `boxAt` makes a box object for the few cards
 * that are actually drawn.
 */

export interface MasonryEntry {
  key: string;
  /** 2 = spans two columns (an expanded card). Falls back to 1 on a single column. */
  span?: 1 | 2;
}

export interface MasonryBox {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  span: 1 | 2;
}

export interface MasonryGeometry {
  columns: number;
  columnWidth: number;
  columnGap: number;
  rowGap: number;
}

export interface MasonryResult {
  /** The items laid out, in order (the array passed in). */
  items: readonly MasonryEntry[];
  /** Per item, by index. */
  x: Float64Array;
  y: Float64Array;
  width: Float64Array;
  heights: Float64Array;
  span: Uint8Array;
  /** Total content height (no trailing gap). */
  height: number;
}

const NO_ITEMS: readonly MasonryEntry[] = [];
export const EMPTY_LAYOUT: MasonryResult = {
  items: NO_ITEMS,
  x: new Float64Array(0),
  y: new Float64Array(0),
  width: new Float64Array(0),
  heights: new Float64Array(0),
  span: new Uint8Array(0),
  height: 0,
};

/** Columns are added while each can stay at least `minColumnWidth` wide. */
export const masonryGeometry = (
  width: number,
  minColumnWidth: number,
  columnGap: number,
  rowGap: number,
): MasonryGeometry => {
  const columns = Math.max(1, Math.floor((width + columnGap) / (minColumnWidth + columnGap)));
  const columnWidth = width > 0 ? (width - columnGap * (columns - 1)) / columns : 0;
  return { columns, columnWidth, columnGap, rowGap };
};

/** The columns an item takes in this geometry. */
export const itemSpan = (item: MasonryEntry, geometry: MasonryGeometry): 1 | 2 => (item.span === 2 && geometry.columns > 1 ? 2 : 1);

/** The rendered width of an item spanning `span` columns. */
export const spanWidth = (geometry: MasonryGeometry, span: 1 | 2 | undefined) =>
  span === 2 && geometry.columns > 1 ? geometry.columnWidth * 2 + geometry.columnGap : geometry.columnWidth;

/**
 * Shortest-column masonry from heights already known (`heights[i]` for item
 * i at its width). Arithmetic only: no callbacks, no objects. An item only
 * ever lands at or below every earlier item's top, so a height change moves
 * nothing above it, which is what lets cards settle off-screen without
 * visible jumps.
 */
export const layoutFromHeights = (
  items: readonly MasonryEntry[],
  geometry: MasonryGeometry,
  heights: Float64Array,
): MasonryResult => {
  const { columns, columnWidth, columnGap, rowGap } = geometry;
  const n = items.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const width = new Float64Array(n);
  const own = new Float64Array(n);
  const span = new Uint8Array(n);
  const bottoms = new Float64Array(columns);
  const wide = columns > 1 ? columnWidth * 2 + columnGap : columnWidth;
  const step = columnWidth + columnGap;

  for (let index = 0; index < n; index += 1) {
    const two = items[index].span === 2 && columns > 1;
    const h = heights[index] > 0 ? heights[index] : 0;
    let column = 0;
    let top: number;
    if (two) {
      top = Infinity;
      for (let c = 0; c < columns - 1; c += 1) {
        const candidate = bottoms[c] > bottoms[c + 1] ? bottoms[c] : bottoms[c + 1];
        if (candidate < top) {
          top = candidate;
          column = c;
        }
      }
      bottoms[column] = top + h + rowGap;
      bottoms[column + 1] = top + h + rowGap;
    } else {
      top = bottoms[0];
      for (let c = 1; c < columns; c += 1) {
        if (bottoms[c] < top) {
          top = bottoms[c];
          column = c;
        }
      }
      bottoms[column] = top + h + rowGap;
    }
    x[index] = column * step;
    y[index] = top;
    width[index] = two ? wide : columnWidth;
    own[index] = h;
    span[index] = two ? 2 : 1;
  }

  let tallest = 0;
  for (let c = 0; c < columns; c += 1) if (bottoms[c] > tallest) tallest = bottoms[c];
  return { items, x, y, width, heights: own, span, height: n ? Math.max(0, tallest - rowGap) : 0 };
};

/**
 * Shortest-column masonry, in item order, asking `heightOf` for each item's
 * height at its width. See layoutFromHeights.
 */
export const layoutMasonry = (
  items: readonly MasonryEntry[],
  geometry: MasonryGeometry,
  heightOf: (key: string, width: number, index: number) => number,
): MasonryResult => {
  const heights = new Float64Array(items.length);
  for (let index = 0; index < items.length; index += 1) {
    heights[index] = heightOf(items[index].key, spanWidth(geometry, itemSpan(items[index], geometry)), index);
  }
  return layoutFromHeights(items, geometry, heights);
};

/** One item's box, as an object (for the cards that are drawn). */
export const boxAt = (layout: MasonryResult, index: number): MasonryBox => ({
  key: layout.items[index].key,
  x: layout.x[index],
  y: layout.y[index],
  width: layout.width[index],
  height: layout.heights[index],
  span: layout.span[index] === 2 ? 2 : 1,
});

/**
 * Indices of the boxes that overlap [top, bottom], in item order (the DOM and
 * keyboard order). A linear pass over two typed arrays: 25,000 comparisons
 * cost well under a millisecond, and masonry tops aren't sorted closely
 * enough to bisect.
 */
export const boxesInRange = (layout: MasonryResult, top: number, bottom: number): number[] => {
  const out: number[] = [];
  const { y, heights } = layout;
  for (let index = 0; index < y.length; index += 1) {
    const boxTop = y[index];
    if (boxTop <= bottom && boxTop + heights[index] >= top) out.push(index);
  }
  return out;
};

/** The first box (in item order) whose top edge is inside [top, bottom]: the scroll anchor's index, or -1. */
export const anchorIn = (layout: MasonryResult, indices: readonly number[], top: number, bottom: number): number => {
  let anchor = -1;
  for (const index of indices) {
    const boxTop = layout.y[index];
    if (boxTop >= top && boxTop <= bottom && (anchor === -1 || boxTop < layout.y[anchor])) anchor = index;
  }
  return anchor;
};
