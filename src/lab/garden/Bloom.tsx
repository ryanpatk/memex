import type { CSSProperties } from 'react';
import { HEART, PETALS, type Flower } from './petals';

interface BloomProps {
  /** Null: in no bed, a plain open ring. */
  flower: Flower | null;
  size?: number;
  /** How many petals are filled, the rest left as ghosts (all of them when left out). */
  open?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * A flower as an instrument: petals set out by angle and distance, crisp at
 * 12px. Filled petals can count down like a gauge (Living blooms). Decoration
 * beside words that say the same, so always hidden from screen readers.
 */
export const Bloom = ({ flower, size = 14, open, className, style }: BloomProps) => {
  const petals = flower ? PETALS[flower] : [];
  const filled = open ?? petals.length;
  return (
    <svg
      className={`gd-bloom${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ color: flower ? `var(--gd-${flower})` : 'var(--sc-ink-3)', ...style }}
    >
      {!flower && <circle cx={12} cy={12} r={6} fill="none" stroke="currentColor" strokeWidth={1.8} strokeDasharray="2.6 2.1" />}
      {petals.map((petal, i) => (
        <ellipse
          key={i}
          cx={petal.cx}
          cy={petal.cy}
          rx={petal.rx}
          ry={petal.ry}
          transform={`rotate(${petal.turn} ${petal.cx} ${petal.cy})`}
          className={i < filled ? 'is-on' : 'is-off'}
        />
      ))}
      {flower && HEART[flower] > 0 && <circle cx={12} cy={12} r={HEART[flower]} className={filled > 0 ? 'is-on' : 'is-off'} />}
    </svg>
  );
};
