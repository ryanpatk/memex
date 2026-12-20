import { describe, expect, it } from 'vitest';
import {
  anchorIn,
  boxAt,
  boxesInRange,
  layoutFromHeights,
  layoutMasonry,
  masonryGeometry,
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

  it('anchors on the highest card whose top is on screen', () => {
    const layout = layoutMasonry(items(400), masonryGeometry(1000, 232, 12, 12), heightOf);
    const onScreen = boxesInRange(layout, 3000, 3800);
    const anchor = anchorIn(layout, onScreen, 3000, 3800);
    expect(anchor).toBeGreaterThanOrEqual(0);
    for (const index of onScreen) {
      if (layout.y[index] >= 3000) expect(layout.y[index]).toBeGreaterThanOrEqual(layout.y[anchor]);
    }
  });

  it('has no anchor when no card top is on screen', () => {
    const layout = layoutMasonry(items(3), masonryGeometry(200, 232, 12, 12), () => 1000);
    expect(anchorIn(layout, boxesInRange(layout, 100, 200), 100, 200)).toBe(-1);
  });
});
