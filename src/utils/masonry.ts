/*
 * The Library grid's geometry as plain functions (no DOM, no React), so the
 * virtualized masonry (components/stream/MasonryLayout) stays cheap and
 * testable: lay out every item from known or estimated heights, then render
 * only the ones near the viewport.
 *
 * At 20,000+ cards a layout is numbers in typed arrays (struct of arrays),
 * not an object per card: one pass, a few allocations, nothing for the
 * garbage collector to trace. `boxAt` makes a box object for the few cards
 * that are actually drawn.
 *
 * Stability (docs/library-grid-performance.md → Stable while scrolling): a
 * card the reader has reached keeps its column for good (`pins`), so a
 * height that changes later (a measurement, a picture's size) only moves the
 * cards under it in that one column, never deals cards into other columns.
 * A change above the screen is taken up by that column's offset (`shifts`)
 * so the cards on screen stay put, and the offsets ease back to 0 as the
 * reader scrolls up towards the top (`easeShifts`).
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
  /** The column each item sits in (its left column when it spans two). */
  column: Int16Array;
  /** Total content height (no trailing gap). */
  height: number;
}

/**
 * Where items must go, besides shortest-column order. Both optional.
 * `pins[i]`: the column item i keeps (its left column when it spans two), or
 * -1 to take the shortest column as usual. `shifts[c]`: where column c's
 * first card starts (0 when nothing has been taken up; may be negative).
 */
export interface MasonryPlacement {
  pins?: Int16Array | null;
  shifts?: Float64Array | null;
}

const NO_ITEMS: readonly MasonryEntry[] = [];
export const EMPTY_LAYOUT: MasonryResult = {
  items: NO_ITEMS,
  x: new Float64Array(0),
  y: new Float64Array(0),
  width: new Float64Array(0),
  heights: new Float64Array(0),
  span: new Uint8Array(0),
  column: new Int16Array(0),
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
 * i at its width). Arithmetic only: no callbacks, no objects. Without pins,
 * an item only ever lands at or below every earlier item's top, so a height
 * change moves nothing above it. With pins (MasonryPlacement), a pinned item
 * stays in its column whatever the heights above it, so a height change
 * moves only the cards under it in its own column.
 */
export const layoutFromHeights = (
  items: readonly MasonryEntry[],
  geometry: MasonryGeometry,
  heights: Float64Array,
  placement: MasonryPlacement = {},
): MasonryResult => {
  const { columns, columnWidth, columnGap, rowGap } = geometry;
  const pins = placement.pins ?? null;
  const shifts = placement.shifts ?? null;
  const n = items.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const width = new Float64Array(n);
  const own = new Float64Array(n);
  const span = new Uint8Array(n);
  const col = new Int16Array(n);
  const bottoms = new Float64Array(columns);
  if (shifts) for (let c = 0; c < columns && c < shifts.length; c += 1) bottoms[c] = shifts[c];
  const wide = columns > 1 ? columnWidth * 2 + columnGap : columnWidth;
  const step = columnWidth + columnGap;

  for (let index = 0; index < n; index += 1) {
    const two = items[index].span === 2 && columns > 1;
    const h = heights[index] > 0 ? heights[index] : 0;
    const pin = pins !== null && index < pins.length ? pins[index] : -1;
    let column = 0;
    let top: number;
    if (two) {
      if (pin >= 0 && pin < columns - 1) {
        column = pin;
        top = bottoms[pin] > bottoms[pin + 1] ? bottoms[pin] : bottoms[pin + 1];
      } else {
        top = Infinity;
        for (let c = 0; c < columns - 1; c += 1) {
          const candidate = bottoms[c] > bottoms[c + 1] ? bottoms[c] : bottoms[c + 1];
          if (candidate < top) {
            top = candidate;
            column = c;
          }
        }
      }
      bottoms[column] = top + h + rowGap;
      bottoms[column + 1] = top + h + rowGap;
    } else if (pin >= 0 && pin < columns) {
      column = pin;
      top = bottoms[pin];
      bottoms[column] = top + h + rowGap;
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
    col[index] = column;
  }

  let tallest = 0;
  for (let c = 0; c < columns; c += 1) if (bottoms[c] > tallest) tallest = bottoms[c];
  return { items, x, y, width, heights: own, span, column: col, height: n ? Math.max(0, tallest - rowGap) : 0 };
};

/* ---------- Stable columns ---------- */

/** No item pinned yet: every one takes the shortest column. */
export const freePins = (count: number): Int16Array => new Int16Array(count).fill(-1);

/**
 * Pins every item in `[from, through]` that isn't pinned yet to the column
 * the layout put it in (the cards the reader has reached keep their column
 * for good). Returns the new frontier (`through`, or the old one when that
 * is further).
 */
export const pinThrough = (pins: Int16Array, layout: MasonryResult, from: number, through: number): number => {
  const last = Math.min(through, pins.length - 1, layout.column.length - 1);
  for (let index = Math.max(0, from); index <= last; index += 1) {
    if (pins[index] < 0) pins[index] = layout.column[index];
  }
  return Math.max(from - 1, last);
};

/**
 * Pins for a new list of the same grid (a card saved, one deleted): every
 * kept item keeps its column; new ones take the shortest column. Null when
 * the kept items changed order (a new sort): then the grid lays out afresh.
 */
export const carryPins = (
  previous: readonly MasonryEntry[],
  previousPins: Int16Array,
  next: readonly MasonryEntry[],
): Int16Array | null => {
  const where = new Map<string, number>();
  for (let index = 0; index < previous.length && index < previousPins.length; index += 1) {
    if (previousPins[index] >= 0) where.set(previous[index].key, index);
  }
  const pins = freePins(next.length);
  let last = -1;
  for (let index = 0; index < next.length; index += 1) {
    const was = where.get(next[index].key);
    if (was === undefined) continue;
    if (was < last) return null;
    last = was;
    pins[index] = previousPins[was];
  }
  return pins;
};

/**
 * Per column, the card the eye holds on: the first card whose top is inside
 * [top, bottom]; failing that, the card across `top`. -1 for a column with
 * neither. A card spanning two columns counts for both.
 */
export const columnAnchors = (layout: MasonryResult, columns: number, top: number, bottom: number): Int32Array => {
  const anchors = new Int32Array(columns).fill(-1);
  const across = new Int32Array(columns).fill(-1);
  const { y, heights, column, span } = layout;
  for (let index = 0; index < y.length; index += 1) {
    const boxTop = y[index];
    if (boxTop > bottom) continue;
    const boxBottom = boxTop + heights[index];
    if (boxBottom < top) continue;
    const first = column[index];
    const lastColumn = Math.min(columns - 1, first + (span[index] === 2 ? 1 : 0));
    for (let c = first; c <= lastColumn; c += 1) {
      if (boxTop >= top) {
        if (anchors[c] === -1 || boxTop < y[anchors[c]]) anchors[c] = index;
      } else if (across[c] === -1 || boxTop > y[across[c]]) across[c] = index;
    }
  }
  for (let c = 0; c < columns; c += 1) if (anchors[c] === -1) anchors[c] = across[c];
  return anchors;
};

/**
 * Takes up each column's anchor's move into that column's offset, so a
 * height that changed above the screen (or a card added above it) leaves the
 * cards on screen where they were. `indexIn` maps an anchor's index in
 * `before` to its index in `after` (the same, unless the list changed).
 * `expected[c]` is a move the column was meant to make (its offset easing
 * back), which is kept. Returns whether any offset changed.
 */
export const holdAnchors = (
  before: MasonryResult,
  after: MasonryResult,
  anchors: Int32Array,
  shifts: Float64Array,
  expected: Float64Array | null = null,
  indexIn: (index: number) => number | undefined = (index) => index,
): boolean => {
  let changed = false;
  const done = new Uint8Array(shifts.length);
  for (let c = 0; c < anchors.length && c < shifts.length; c += 1) {
    const anchor = anchors[c];
    if (anchor < 0 || done[c]) continue;
    const next = indexIn(anchor);
    if (next === undefined || next < 0 || next >= after.y.length) continue;
    // A card that changed column (it was never pinned) can't be held
    if (after.column[next] !== before.column[anchor]) continue;
    const delta = after.y[next] - before.y[anchor] - (expected ? expected[c] : 0);
    if (Math.abs(delta) < 0.5) continue;
    // A wide card moves both its columns
    const lastColumn = Math.min(shifts.length - 1, before.column[anchor] + (before.span[anchor] === 2 ? 1 : 0));
    for (let k = before.column[anchor]; k <= lastColumn; k += 1) {
      if (done[k]) continue;
      shifts[k] -= delta;
      done[k] = 1;
    }
    changed = true;
  }
  return changed;
};

/**
 * Eases the columns' offsets back to 0 as the reader scrolls up from
 * `fromTop` to `toTop` (px below the grid's top): in proportion, so every
 * offset is 0 by the time the top of the grid shows. A column moves at most
 * a pixel or so a frame against its neighbours while the page is moving,
 * which the eye doesn't catch. Returns whether any offset changed.
 */
export const easeShifts = (shifts: Float64Array, fromTop: number, toTop: number): boolean => {
  if (toTop >= fromTop) return false;
  const keep = toTop <= 0 || fromTop <= 0 ? 0 : toTop / fromTop;
  let changed = false;
  for (let c = 0; c < shifts.length; c += 1) {
    if (shifts[c] === 0) continue;
    const next = shifts[c] * keep;
    shifts[c] = Math.abs(next) < 0.5 ? 0 : next;
    changed = true;
  }
  return changed;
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
