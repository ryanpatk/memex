import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The grid's measuring loop at 20,000 cards (docs/library-grid-performance.md):
 * many cards report their size in one frame while scrolling, and each used to
 * force a synchronous re-render (flushSync) and a full re-layout. Now they
 * mark their cards and ask for one re-layout on the next animation frame.
 * A source check, since the node test environment has no DOM to render in.
 */
const source = readFileSync(fileURLToPath(new URL('./MasonryLayout.tsx', import.meta.url)), 'utf8');

describe('MasonryLayout measuring', () => {
  it('never re-renders synchronously from a measurement', () => {
    expect(source).not.toMatch(/flushSync/);
  });

  it('batches measurements into one re-layout per animation frame', () => {
    expect(source).toMatch(/requestAnimationFrame\(/);
    expect(source).toMatch(/if \(changed\) relayoutSoon\(\)/);
  });

  it('skips a measurement the layout already drew at (under half a pixel)', () => {
    expect(source).toMatch(/Math\.abs\(current\.heights\[index\] - height\) < 0\.5/);
  });

  it('works out again only the cards that changed between layouts', () => {
    expect(source).toMatch(/dirty\.keys\.size/);
    expect(source).toMatch(/layoutFromHeights\(items, geometry, cache\.values, placement\)/);
  });
});
