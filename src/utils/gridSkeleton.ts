import type { MasonryGeometry } from './masonry';
import { compactCardHeight, linkCardHeight, memoryPictureHeight, pictureCardHeight } from './memoryCardEstimates';

/*
 * A placeholder card per slot, in a repeating pattern that looks like a real
 * grid (pictures and text cards, a few title lengths), offset per column so
 * the columns don't line up. Heights come from the same card estimates the
 * grid uses, at the column's real width.
 */
const PATTERN: readonly { picture: number | null; title: number }[] = [
  { picture: 0.75, title: 38 },
  { picture: null, title: 64 },
  { picture: 1.25, title: 22 },
  { picture: 0.56, title: 52 },
  { picture: null, title: 30 },
  { picture: 1, title: 44 },
];
/** Compact cards inset their square picture 6px (pocketCards.css); Cozy 12px. */
const slotHeight = (compact: boolean, width: number, slot: (typeof PATTERN)[number]) =>
  compact
    ? compactCardHeight(width, slot.picture !== null, slot.title)
    : slot.picture !== null
      ? pictureCardHeight(width, slot.picture, slot.title)
      : linkCardHeight(width, slot.title);
const pictureHeight = (compact: boolean, width: number, ratio: number) =>
  compact ? width - 12 : memoryPictureHeight(width, ratio);

/** Cards per column: enough to run past the screen, like the grid that replaces it. */
export const skeletonColumns = (geometry: MasonryGeometry, compact: boolean, screenHeight: number) => {
  const columns: { height: number; picture: number | null }[][] = [];
  if (geometry.columnWidth <= 0) return columns;
  for (let c = 0; c < geometry.columns; c += 1) {
    const cards: { height: number; picture: number | null }[] = [];
    let total = 0;
    for (let i = 0; total < screenHeight * 1.2 && i < 24; i += 1) {
      const slot = PATTERN[(i + c * 2) % PATTERN.length];
      const height = Math.round(slotHeight(compact, geometry.columnWidth, slot));
      cards.push({ height, picture: slot.picture === null ? null : Math.round(pictureHeight(compact, geometry.columnWidth, slot.picture)) });
      total += height + geometry.rowGap;
    }
    columns.push(cards);
  }
  return columns;
};
