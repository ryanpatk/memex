import { DENSITY_LABELS, nextDensity, type Density } from '@memex/core';

/** The three densities as bars: roomy, tighter, tightest. */
const Glyph = ({ density }: { density: Density }) => {
  const rows = density === 'cozy' ? [5, 13] : density === 'compact' ? [4, 10, 16] : [3, 7.5, 12, 16.5];
  const h = density === 'cozy' ? 6 : density === 'compact' ? 4 : 2.5;
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      {rows.map((y) => (
        <rect key={y} x="3" y={y} width="18" height={h} rx={Math.min(2, h / 2)} fill="currentColor" opacity={density === 'cozy' ? 0.85 : 1} />
      ))}
    </svg>
  );
};

/**
 * The quick density toggle (docs/decks.md → Density): one press moves Cozy →
 * Compact → Dense → Cozy, like the D key; the View panel has all three.
 */
const DensityButton = ({ density, onChange, className = '' }: { density: Density; onChange: (next: Density) => void; className?: string }) => (
  <button
    type="button"
    className={`mc-rb mc-density-btn ${className}`}
    aria-label={`Density: ${DENSITY_LABELS[density]}. Change to ${DENSITY_LABELS[nextDensity(density)]} (D)`}
    title={`${DENSITY_LABELS[density]} · D`}
    aria-keyshortcuts="D"
    onClick={() => onChange(nextDensity(density))}
  >
    <Glyph density={density} />
  </button>
);

export default DensityButton;
