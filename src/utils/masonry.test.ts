import { describe, expect, it } from 'vitest';
import {
  boxAt,
  boxesInRange,
  carryPins,
  columnAnchors,
  easeShifts,
  freePins,
  holdAnchors,
  layoutFromHeights,
  layoutMasonry,
  masonryGeometry,
  pinThrough,
  spanWidth,
  type MasonryResult,
} from './masonry';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}` }));
// Deterministic mixed heights, like a real grid of pictures and text cards
const heightOf = (_key: string, _width: number, index: number) => 80 + ((index * 97) % 340);
const boxesOf = (layout: MasonryResult) => layout.items.map((_, i) => boxAt(layout, i));

describe('masonryGeometry', () => {
  it('adds columns while each can stay at least the minimum width', () => {
    expect(masonryGeometry(1000, 232, 12, 12).columns).toBe(4);
    expect(masonryGeometry(480, 232, 12, 12).columns).toBe(2);
    expect(masonryGeometry(200, 232, 12, 12).columns).toBe(1);
  });

  it('splits the width into equal columns around the gaps', () => {
    const g = masonryGeometry(1000, 232, 12, 12);
    expect(g.columnWidth * g.columns + g.columnGap * (g.columns - 1)).toBeCloseTo(1000);
  });

  it('gives a wide item two columns and a gap, but one column on a single column', () => {
    const g = masonryGeometry(1000, 232, 12, 12);
    expect(spanWidth(g, 2)).toBeCloseTo(g.columnWidth * 2 + 12);
    expect(spanWidth(masonryGeometry(200, 232, 12, 12), 2)).toBe(200);
  });
});

describe('layoutMasonry', () => {
  const g = masonryGeometry(1000, 232, 12, 12);

  it('places each item in the shortest column, in order', () => {
    const boxes = boxesOf(layoutMasonry(items(5), g, (_k, _w, i) => [100, 300, 200, 50, 10][i]));
    expect(boxes.slice(0, 4).map((b) => b.y)).toEqual([0, 0, 0, 0]);
    // the 5th goes under the 50px card (column 3): 50 + 12 gap
    expect(boxes[4]).toMatchObject({ x: boxes[3].x, y: 62 });
  });

  it('never overlaps two cards', () => {
    const boxes = boxesOf(layoutMasonry(items(300), g, heightOf));
    for (const a of boxes) {
      for (const b of boxes) {
        if (a === b) continue;
        const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
        const overlapY = a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it('places a later item no higher than any earlier item, so growing a card moves nothing above it', () => {
    const boxes = boxesOf(layoutMasonry(items(500), g, heightOf));
    for (let i = 1; i < boxes.length; i += 1) {
      const highestBefore = Math.min(...boxes.slice(0, i).map((b) => b.y));
      expect(boxes[i].y).toBeGreaterThanOrEqual(highestBefore);
    }
    // Grow card 200: every card placed before it keeps its position
    const grown = boxesOf(layoutMasonry(items(500), g, (k, w, i) => (i === 200 ? heightOf(k, w, i) + 150 : heightOf(k, w, i))));
    expect(grown.slice(0, 201).map((b) => [b.x, b.y])).toEqual(boxes.slice(0, 201).map((b) => [b.x, b.y]));
  });

  it('lays a wide item over two columns', () => {
    const layout = layoutMasonry([{ key: 'a' }, { key: 'wide', span: 2 }, { key: 'b' }], g, () => 100);
    const wide = boxAt(layout, 1);
    expect(wide.span).toBe(2);
    expect(wide.width).toBeCloseTo(spanWidth(g, 2));
    expect(wide.key).toBe('wide');
  });

  it('asks for a wide item’s height at its two-column width', () => {
    const widths: number[] = [];
    layoutMasonry([{ key: 'a' }, { key: 'wide', span: 2 }], g, (_k, w) => {
      widths.push(w);
      return 100;
    });
    expect(widths[0]).toBeCloseTo(g.columnWidth);
    expect(widths[1]).toBeCloseTo(spanWidth(g, 2));
  });

  it('reports the content height without a trailing gap', () => {
    const { height } = layoutMasonry(items(4), g, () => 100);
    expect(height).toBe(100);
    expect(layoutMasonry([], g, () => 100).height).toBe(0);
  });

  it('treats a missing or negative height as zero', () => {
    const layout = layoutMasonry(items(2), masonryGeometry(200, 232, 12, 12), (_k, _w, i) => (i === 0 ? Number.NaN : -5));
    expect(Array.from(layout.heights)).toEqual([0, 0]);
    expect(layout.y[1]).toBe(12);
  });

  it('gives the same layout from a heights array as from a callback', () => {
    const list = items(800);
    const heights = new Float64Array(list.length);
    for (let i = 0; i < list.length; i += 1) heights[i] = heightOf(list[i].key, g.columnWidth, i);
    const a = layoutFromHeights(list, g, heights);
    const b = layoutMasonry(list, g, heightOf);
    expect(Array.from(a.y)).toEqual(Array.from(b.y));
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(a.height).toBe(b.height);
  });
});

describe('virtualization window', () => {
  it('renders a bounded number of cards however big the Library is', () => {
    const g = masonryGeometry(1072, 232, 12, 12);
    for (const n of [2000, 5000, 20000]) {
      const layout = layoutMasonry(items(n), g, heightOf);
      // a 800px screen with the grid's overscan (1 screen behind, 1.5 ahead), mid-list
      const top = layout.height / 2;
      const rendered = boxesInRange(layout, top - 800, top + 800 * 2.5);
      expect(rendered.length).toBeGreaterThan(10);
      expect(rendered.length).toBeLessThan(70);
    }
  });

  it('lays out 25,000 cards quickly', () => {
    const g = masonryGeometry(1440, 232, 12, 12);
    const list = items(25_000);
    const started = performance.now();
    const layout = layoutMasonry(list, g, heightOf);
    const elapsed = performance.now() - started;
    expect(layout.y.length).toBe(25_000);
    // generous for a slow CI box: the point is no per-card objects or callbacks in the hot loop
    expect(elapsed).toBeLessThan(100);
  });

  it('returns window indices in item order (the DOM and Tab order)', () => {
    const layout = layoutMasonry(items(400), masonryGeometry(1000, 232, 12, 12), heightOf);
    const rendered = boxesInRange(layout, 3000, 4500);
    expect(rendered).toEqual([...rendered].sort((a, b) => a - b));
    for (const index of rendered) {
      expect(layout.y[index] <= 4500 && layout.y[index] + layout.heights[index] >= 3000).toBe(true);
    }
  });
});

/* ---------- Stable while scrolling ---------- */

/** Deterministic pseudo-random numbers (no Math.random in tests). */
const rng = (seed: number) => () => {
  seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
  return ((seed >>> 0) % 100_000) / 100_000;
};

describe('pinned columns', () => {
  const g = masonryGeometry(1000, 232, 12, 12);

  it('keeps a pinned card in its column whatever the heights above it', () => {
    const list = items(200);
    const heights = new Float64Array(list.length);
    for (let i = 0; i < list.length; i += 1) heights[i] = heightOf('', 0, i);
    const first = layoutFromHeights(list, g, heights);
    const pins = freePins(list.length);
    pinThrough(pins, first, 0, list.length - 1);
    // Every card changes size: free placement re-deals them, pinned placement doesn't
    const changed = heights.map((h, i) => h + ((i * 53) % 120) - 40);
    const free = layoutFromHeights(list, g, changed);
    const pinned = layoutFromHeights(list, g, changed, { pins });
    expect(Array.from(pinned.column)).toEqual(Array.from(first.column));
    expect(Array.from(free.column)).not.toEqual(Array.from(first.column));
  });

  it('moves only the cards under a changed card, in its own column', () => {
    const list = items(120);
    const heights = new Float64Array(list.length).map((_, i) => heightOf('', 0, i));
    const before = layoutFromHeights(list, g, heights);
    const pins = freePins(list.length);
    pinThrough(pins, before, 0, list.length - 1);
    const grown = heights.slice();
    grown[10] += 150;
    const after = layoutFromHeights(list, g, grown, { pins });
    const column = before.column[10];
    for (let i = 0; i < list.length; i += 1) {
      const moved = after.y[i] - before.y[i];
      if (before.column[i] === column && i > 10) expect(moved).toBe(150);
      else expect(moved).toBe(0);
    }
  });

  it('never overlaps two cards with pins and offsets', () => {
    const list = items(300);
    const random = rng(7);
    const heights = new Float64Array(list.length).map(() => 60 + random() * 400);
    const pins = freePins(list.length);
    pinThrough(pins, layoutFromHeights(list, g, heights), 0, 150);
    const shifts = new Float64Array([0, -120, 45, 300]);
    const changed = heights.map((h) => h * (0.6 + random() * 0.8));
    const boxes = boxesOf(layoutFromHeights(list, g, changed, { pins, shifts }));
    for (const a of boxes) {
      for (const b of boxes) {
        if (a === b) continue;
        const overlapX = a.x < b.x + b.width && b.x < a.x + a.width;
        const overlapY = a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  it('starts each column at its offset', () => {
    const layout = layoutFromHeights(items(4), g, new Float64Array([100, 100, 100, 100]), { shifts: new Float64Array([0, 30, -20, 5]) });
    // The shortest-column order sees the offsets: the -20 column fills first
    expect(layout.y[0]).toBe(-20);
    expect(Array.from(layout.y).sort((a, b) => a - b)).toEqual([-20, 0, 5, 30]);
  });

  it('pins a wide card to its two columns', () => {
    const list = [{ key: 'a' }, { key: 'wide', span: 2 as const }, { key: 'b' }];
    const pins = new Int16Array([-1, 2, -1]);
    const layout = layoutFromHeights(list, g, new Float64Array([100, 100, 100]), { pins });
    expect(layout.column[1]).toBe(2);
    expect(layout.x[1]).toBeCloseTo(2 * (g.columnWidth + g.columnGap));
    // A pin that no longer fits (fewer columns) falls back to the shortest place
    const narrow = layoutFromHeights(list, masonryGeometry(480, 232, 12, 12), new Float64Array([100, 100, 100]), { pins });
    expect(narrow.column[1]).toBe(0);
  });

  it('pins through a frontier, keeping earlier pins', () => {
    const list = items(10);
    const layout = layoutFromHeights(list, g, new Float64Array(10).fill(100));
    const pins = freePins(10);
    pins[2] = 3;
    expect(pinThrough(pins, layout, 0, 5)).toBe(5);
    expect(pins[2]).toBe(3);
    expect(Array.from(pins.slice(6))).toEqual([-1, -1, -1, -1]);
    expect(pinThrough(pins, layout, 6, 40)).toBe(9);
  });
});

describe('carryPins', () => {
  const at = (keys: string[]) => keys.map((key) => ({ key }));

  it('keeps every kept card in its column when one is added or removed', () => {
    const pins = new Int16Array([0, 1, 2, 3]);
    expect(Array.from(carryPins(at(['a', 'b', 'c', 'd']), pins, at(['new', 'a', 'c', 'd'])) ?? [])).toEqual([-1, 0, 2, 3]);
  });

  it('starts afresh when the kept cards change order (a new sort)', () => {
    const pins = new Int16Array([0, 1, 2, 3]);
    expect(carryPins(at(['a', 'b', 'c', 'd']), pins, at(['d', 'c', 'b', 'a']))).toBeNull();
  });

  it('ignores cards that were never pinned', () => {
    const pins = new Int16Array([0, -1, 2, -1]);
    expect(Array.from(carryPins(at(['a', 'b', 'c', 'd']), pins, at(['b', 'a', 'd', 'c'])) ?? [])).toEqual([-1, 0, -1, 2]);
  });
});

describe('per-column anchoring', () => {
  const g = masonryGeometry(1000, 232, 12, 12);

  it('finds each column’s first card on screen, else the one across the top', () => {
    const list = items(400);
    const layout = layoutMasonry(list, g, heightOf);
    const anchors = columnAnchors(layout, g.columns, 3000, 3800);
    for (let c = 0; c < g.columns; c += 1) {
      const a = anchors[c];
      expect(a).toBeGreaterThanOrEqual(0);
      expect(layout.column[a]).toBe(c);
      for (let i = 0; i < list.length; i += 1) {
        if (layout.column[i] === c && layout.y[i] >= 3000 && layout.y[i] <= 3800) expect(layout.y[i]).toBeGreaterThanOrEqual(layout.y[a]);
      }
    }
    // One tall card across the whole screen is its column's anchor
    const tall = layoutMasonry(items(3), masonryGeometry(200, 232, 12, 12), () => 1000);
    expect(columnAnchors(tall, 1, 100, 200)[0]).toBe(0);
  });

  it('holds every card on screen still when cards above it change size', () => {
    const list = items(600);
    const heights = new Float64Array(list.length).map((_, i) => heightOf('', 0, i));
    const shifts = new Float64Array(g.columns);
    const pins = freePins(list.length);
    const before = layoutFromHeights(list, g, heights, { pins, shifts });
    pinThrough(pins, before, 0, list.length - 1);
    const top = 6000;
    const bottom = 6800;
    const onScreen = boxesInRange(before, top, bottom).filter((i) => before.y[i] >= top);
    const changed = heights.slice();
    // Cards well above the screen settle at their real size
    for (let i = 0; i < list.length; i += 1) if (before.y[i] + before.heights[i] < top - 50) changed[i] += ((i * 37) % 90) - 30;
    let after = layoutFromHeights(list, g, changed, { pins, shifts });
    expect(onScreen.some((i) => after.y[i] !== before.y[i])).toBe(true);
    const anchors = columnAnchors(before, g.columns, top, bottom);
    expect(holdAnchors(before, after, anchors, shifts)).toBe(true);
    after = layoutFromHeights(list, g, changed, { pins, shifts });
    for (const i of onScreen) {
      expect(after.y[i]).toBeCloseTo(before.y[i], 6);
      expect(after.column[i]).toBe(before.column[i]);
    }
  });

  it('keeps a column’s intended easing while anchoring', () => {
    const list = items(100);
    const heights = new Float64Array(list.length).fill(100);
    const shifts = new Float64Array(g.columns);
    const pins = freePins(list.length);
    const before = layoutFromHeights(list, g, heights, { pins, shifts });
    pinThrough(pins, before, 0, list.length - 1);
    shifts[1] = 10; // easing moved column 1 down by 10 since `before`
    const after = layoutFromHeights(list, g, heights, { pins, shifts });
    const anchors = columnAnchors(before, g.columns, 1000, 1800);
    const expected = new Float64Array(g.columns);
    expected[1] = 10;
    expect(holdAnchors(before, after, anchors, shifts, expected)).toBe(false);
    expect(shifts[1]).toBe(10);
  });

  it('maps anchors to a new list (a card added above the screen)', () => {
    const list = items(300);
    const heights = new Float64Array(list.length).map((_, i) => heightOf('', 0, i));
    const shifts = new Float64Array(g.columns);
    const pins = freePins(list.length);
    const before = layoutFromHeights(list, g, heights, { pins, shifts });
    pinThrough(pins, before, 0, list.length - 1);
    const next = [{ key: 'fresh' }, ...list];
    const nextPins = carryPins(list, pins, next) as Int16Array;
    const nextHeights = new Float64Array([250, ...heights]);
    let after = layoutFromHeights(next, g, nextHeights, { pins: nextPins, shifts });
    const anchors = columnAnchors(before, g.columns, 4000, 4800);
    const index = new Map(next.map((item, i) => [item.key, i]));
    holdAnchors(before, after, anchors, shifts, null, (i) => index.get(list[i].key));
    after = layoutFromHeights(next, g, nextHeights, { pins: nextPins, shifts });
    for (const i of boxesInRange(before, 4000, 4800)) {
      if (before.y[i] < 4000) continue;
      expect(after.y[i + 1]).toBeCloseTo(before.y[i], 6);
    }
  });
});

describe('easeShifts', () => {
  it('closes the offsets in proportion on the way up, to 0 at the top', () => {
    const shifts = new Float64Array([100, -60, 0]);
    expect(easeShifts(shifts, 1000, 500)).toBe(true);
    expect(Array.from(shifts)).toEqual([50, -30, 0]);
    expect(easeShifts(shifts, 500, 0)).toBe(true);
    expect(Array.from(shifts)).toEqual([0, 0, 0]);
  });

  it('leaves them on the way down, and snaps sub-pixel offsets to 0', () => {
    const shifts = new Float64Array([100]);
    expect(easeShifts(shifts, 500, 900)).toBe(false);
    expect(shifts[0]).toBe(100);
    easeShifts(shifts, 1000, 4);
    expect(shifts[0]).toBe(0);
  });

  it('moves a column at most its offset × the scroll step ÷ the distance left', () => {
    const shifts = new Float64Array([300]);
    easeShifts(shifts, 30_000, 29_900);
    expect(300 - shifts[0]).toBeCloseTo(1, 6);
  });
});

/*
 * The grid's measuring loop, simulated with the component's steps
 * (MasonryLayout): estimates first, real heights when a card enters the
 * render window, cards pinned through the window, per-column anchoring, and
 * the offsets easing on the way up. A big list, scrolled down from the top,
 * then a jump into the middle (the scroll rail) and back up.
 */
describe('a big grid while scrolling', () => {
  const run = (stable: boolean) => {
    const g = masonryGeometry(1240, 220, 20, 20);
    const n = 4000;
    const list = items(n);
    const random = rng(42);
    const real = new Float64Array(n).map(() => 140 + random() * 360);
    // Estimates are off by up to ±30% (pictures before their size is known, text wrap)
    const values = real.map((h) => h * (0.7 + random() * 0.6));
    const measured = new Uint8Array(n);
    const pins = freePins(n);
    const shifts = new Float64Array(g.columns);
    let frontier = -1;
    const screen = 800;
    const place = () => layoutFromHeights(list, g, values, stable ? { pins, shifts } : {});
    let layout = place();
    const firstColumn = new Int16Array(n).fill(-1);
    let hops = 0;
    let moved = 0;
    let top = 0;
    const look = (before: MasonryResult, after: MasonryResult) => {
      for (const i of boxesInRange(before, top, top + screen)) {
        if (after.column[i] !== before.column[i]) hops += 1;
        else if (Math.abs(after.y[i] - before.y[i]) >= 0.5 && before.y[i] >= top) moved += 1;
      }
    };
    const pinWindow = () => {
      if (!stable) return;
      const inWindow = boxesInRange(layout, top - 800, top + screen + 1400);
      const last = inWindow[inWindow.length - 1] ?? -1;
      if (last > frontier) frontier = pinThrough(pins, layout, frontier + 1, last);
    };
    const see = () => {
      for (const i of boxesInRange(layout, top, top + screen)) {
        if (firstColumn[i] === -1) firstColumn[i] = layout.column[i];
        else if (firstColumn[i] !== layout.column[i]) hops += 1;
      }
    };
    /**
     * One scroll step. `jump`: the first screen, or a leap to somewhere never
     * laid out at real sizes (the scroll rail): its first frame shows
     * estimates (the first screen is hidden while it settles).
     */
    const step = (nextTop: number, jump = false) => {
      const from = top;
      top = nextTop;
      if (stable && easeShifts(shifts, from, top)) layout = place();
      // The window renders (behind 800, ahead 1400) and is pinned before it paints
      pinWindow();
      see();
      // Then its cards report their real size: one re-layout
      const window = boxesInRange(layout, top - 800, top + screen + 1400);
      const before = layout;
      let changed = false;
      for (const i of window) {
        if (measured[i]) continue;
        measured[i] = 1;
        if (values[i] !== real[i]) changed = true;
        values[i] = real[i];
      }
      if (changed) {
        let after = place();
        if (stable && top > 0) {
          const anchors = columnAnchors(before, g.columns, top, top + screen);
          if (holdAnchors(before, after, anchors, shifts)) after = place();
        }
        if (!jump) look(before, after);
        layout = after;
      }
      pinWindow();
      see();
    };
    step(0, true);
    for (let y = 140; y < 30_000; y += 140) step(y);
    // Jump into the middle (never measured), then scroll back up
    const middle = Math.round(layout.height / 2);
    step(middle, true);
    for (let y = middle - 100; y > 0; y -= 100) step(y);
    step(0);
    return { hops, moved, shifts: Array.from(shifts) };
  };

  it('never moves a card on screen to another column, and holds them still', () => {
    const stable = run(true);
    expect(stable.hops).toBe(0);
    expect(stable.moved).toBe(0);
    // Back at the top every column starts at 0
    expect(stable.shifts.every((s) => s === 0)).toBe(true);
  });

  it('(free shortest-column placement re-deals cards on screen)', () => {
    expect(run(false).hops).toBeGreaterThan(0);
  });
});
