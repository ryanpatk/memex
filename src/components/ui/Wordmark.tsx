import { BRAND_NAME, MARK_BUD, MARK_PLANT } from '../../constants/brand';

/**
 * The Hypergarden mark (design/hypergarden/README.md → Mark): a sprout drawn
 * on a 7 × 7 pixel grid, growing out of a hyperlink's underline, with one
 * royal-blue pixel for a bud: the link you are tending. Ink is currentColor;
 * the bud is the accent. Drawn with whole pixels, so it stays crisp at 14, 21
 * and 28px (2, 3 or 4px a cell). public/favicon.svg is the same drawing.
 */

export const HypergardenMark = ({ size = 21, className }: { size?: number; className?: string }) => (
  <svg
    className={className ? `hg-mark ${className}` : 'hg-mark'}
    viewBox="0 0 7 7"
    width={size}
    height={size}
    shapeRendering="crispEdges"
    aria-hidden="true"
    focusable="false"
  >
    <path className="hg-mark-plant" d={MARK_PLANT} />
    <path className="hg-mark-bud" d={MARK_BUD} />
  </svg>
);

/**
 * The wordmark: the mark beside “Hypergarden” in Inter. Size comes from the
 * parent's font-size. `memex-wordmark` stays as a class so the shell's layout
 * rules still find it.
 */
const Wordmark = ({ className }: { className?: string }) => (
  <span className={className ? `memex-wordmark hg-wordmark ${className}` : 'memex-wordmark hg-wordmark'} translate="no">
    <HypergardenMark />
    <span className="hg-wordmark-word">{BRAND_NAME}</span>
  </span>
);

export default Wordmark;
