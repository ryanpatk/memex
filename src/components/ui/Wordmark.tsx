/**
 * Hypergarden pixel-botanical brand mark + wordmark.
 *
 * Fuses a crisp 12×12 integer pixel / 1-bit Bayer dither matrix with opposite-leaf
 * botanical phyllotaxis radiating from a single Royal Blue focal seed (#0135E1 light,
 * #5E8BFF dark). Drawn on whole pixels (shape-rendering="crispEdges") with zero
 * clipart curves — equally sharp at 16px, 24px, and 48px.
 */
export const HypergardenMark = ({ size = 22, className }: { size?: number; className?: string }) => (
  <svg
    className={className ? `hg-mark ${className}` : 'hg-mark'}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    shapeRendering="crispEdges"
    aria-hidden="true"
  >
    {/* Cardinal hairline registration ticks (radial personal knowledge network) */}
    <g className="hg-mark-ticks" fill="currentColor" opacity="0.28">
      <rect x="10" y="2" width="2" height="2" />
      <rect x="12" y="20" width="2" height="2" />
      <rect x="2" y="12" width="2" height="2" />
      <rect x="20" y="10" width="2" height="2" />
    </g>

    {/* Bayer-dithered outer botanical leaf tips */}
    <g className="hg-mark-dither" fill="currentColor" opacity="0.4">
      {/* Upper-right frond tip */}
      <rect x="16" y="2" width="2" height="2" />
      <rect x="18" y="4" width="2" height="2" />
      <rect x="20" y="6" width="2" height="2" />
      {/* Lower-left frond tip */}
      <rect x="6" y="20" width="2" height="2" />
      <rect x="4" y="18" width="2" height="2" />
      <rect x="2" y="16" width="2" height="2" />
      {/* Upper-left bud tip */}
      <rect x="4" y="4" width="2" height="2" />
      <rect x="8" y="4" width="2" height="2" />
      <rect x="4" y="8" width="2" height="2" />
      {/* Lower-right bud tip */}
      <rect x="18" y="18" width="2" height="2" />
      <rect x="14" y="18" width="2" height="2" />
      <rect x="18" y="14" width="2" height="2" />
    </g>

    {/* Primary pixel-botanical fronds & buds (deep e-ink monochrome) */}
    <g className="hg-mark-fronds" fill="currentColor">
      {/* Upper-right leaf */}
      <rect x="12" y="6" width="8" height="2" />
      <rect x="14" y="8" width="4" height="2" />
      {/* Lower-left leaf */}
      <rect x="4" y="16" width="8" height="2" />
      <rect x="6" y="14" width="4" height="2" />
      {/* Upper-left bud */}
      <rect x="6" y="6" width="4" height="4" />
      {/* Lower-right bud */}
      <rect x="14" y="14" width="4" height="4" />
    </g>

    {/* Royal Blue focal seed — the hyperlinked center of the garden */}
    <rect className="hg-mark-seed" x="10" y="10" width="4" height="4" fill="var(--hg-blue-ink, #0135e1)" />
  </svg>
);

const Wordmark = ({ className }: { className?: string }) => (
  <span className={className ? `memex-wordmark hg-wordmark ${className}` : 'memex-wordmark hg-wordmark'} translate="no">
    <HypergardenMark size={22} />
    <span className="hg-wordmark-text">Hypergarden</span>
  </span>
);

export default Wordmark;
