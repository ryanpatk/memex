import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gridMinColumn, type Density } from '@memex/core';
import { masonryGeometry } from './masonry';
import { skeletonColumns } from './gridSkeleton';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/*
 * The loading placeholder has exactly the grid's columns: the same minimum
 * column width (gridMinColumn), the same formula (masonryGeometry, through
 * useGridGeometry on an element with the grid's classes), so the count and
 * the widths can't differ when the cards arrive.
 */
describe('the loading placeholder’s columns', () => {
  // Content widths of Everything's grid at common window widths (page padding taken off), and its CSS gaps
  const cases: { label: string; width: number; phone: boolean; gap: Record<'compact' | 'cozy', number> }[] = [
    { label: 'phone 375', width: 343, phone: true, gap: { compact: 8, cozy: 8 } },
    { label: 'phone 430', width: 398, phone: true, gap: { compact: 8, cozy: 8 } },
    { label: 'tablet 820', width: 772, phone: false, gap: { compact: 8, cozy: 12 } },
    { label: '1280', width: 1232, phone: false, gap: { compact: 8, cozy: 12 } },
    { label: '1440', width: 1392, phone: false, gap: { compact: 8, cozy: 12 } },
    { label: '1728', width: 1680, phone: false, gap: { compact: 8, cozy: 12 } },
    { label: '1280 with the Deck Builder', width: 852, phone: false, gap: { compact: 8, cozy: 12 } },
  ];

  for (const density of ['compact', 'cozy'] as Density[]) {
    for (const { label, width, phone, gap } of cases) {
      it(`${density} at ${label}: as many columns, as wide, as the grid`, () => {
        const key = density === 'compact' ? 'compact' : 'cozy';
        const grid = masonryGeometry(width, gridMinColumn(density, phone), gap[key], gap[key]);
        const columns = skeletonColumns(grid, density === 'compact', 900);
        expect(columns.length).toBe(grid.columns);
        // The columns and gaps fill the grid's width exactly
        expect(grid.columnWidth * columns.length + grid.columnGap * (columns.length - 1)).toBeCloseTo(width, 6);
        // Each column runs past the screen, like the grid that replaces it
        for (const cards of columns) expect(cards.reduce((sum, card) => sum + card.height + grid.rowGap, 0)).toBeGreaterThanOrEqual(900);
      });
    }
  }

  it('gives a desktop Compact grid 4+ columns where the old placeholder had 3', () => {
    expect(masonryGeometry(1232, gridMinColumn('compact', false), 8, 8).columns).toBeGreaterThanOrEqual(4);
  });

  it('draws nothing before the grid’s width is known (measured before the first paint)', () => {
    expect(skeletonColumns(masonryGeometry(0, 220, 8, 8), true, 900)).toEqual([]);
  });

  it('Everything gives the grid and its placeholder the same column width, and both measure with useGridGeometry', () => {
    const page = read('../pages/StreamPage.tsx');
    expect(page).toMatch(/<CardsSkeleton view=\{view\} minColumnWidth=\{gridMinColumn\(density, phone\)\}/);
    expect(page).toMatch(/minColumnWidth=\{gridMinColumn\(density, phone\)\}\n\s+measureScope=/);
    expect(read('../components/cards/CardsSkeleton.tsx')).toMatch(/useGridGeometry\(ref, minColumnWidth\)/);
    expect(read('../components/cards/CardsSkeleton.tsx')).toMatch(/className="memex-masonry mc-grid mc-skeleton"/);
    expect(read('../components/stream/MasonryLayout.tsx')).toMatch(/useGridGeometry\(containerRef, minColumnWidth\)/);
  });
});
