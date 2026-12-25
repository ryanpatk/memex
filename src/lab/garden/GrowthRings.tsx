import { memo } from 'react';
import type { Ring } from './life';

const OUTER = 56;
const INNER = 13;

/**
 * The garden in cross-section: one ring a season, the newest outermost, cut
 * into arcs by what was planted in it. The season on screen stands out as the
 * page scrolls.
 */
const GrowthRingsBase = ({ rings, current, size = 124 }: { rings: readonly Ring[]; current: number | null; size?: number }) => {
  const step = (OUTER - INNER) / Math.max(1, rings.length - 1);
  return (
    <svg className="gd-rings" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      {rings.map((ring, i) => {
        const r = OUTER - step * i;
        const on = ring.key === current;
        const gap = 100 * (2.2 / (2 * Math.PI * r));
        let from = 0;
        return (
          // Each ring starts a little further round, so the cuts spiral like petals and never line up
          <g key={ring.key} className={on ? 'is-on' : undefined} transform={`rotate(${-90 + i * 137.5} 60 60)`}>
            {ring.parts.map((part) => {
              const share = (100 * part.count) / ring.count;
              const start = from;
              from += share;
              return (
                <circle
                  key={part.flower ?? 'none'}
                  cx={60}
                  cy={60}
                  r={r}
                  fill="none"
                  pathLength={100}
                  stroke={part.flower ? `var(--gd-${part.flower})` : 'var(--sc-line-3)'}
                  strokeWidth={step * (on ? 0.92 : 0.5)}
                  strokeDasharray={`${Math.max(0.6, share - (ring.parts.length > 1 ? gap : 0))} 100`}
                  strokeDashoffset={-start}
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
};
export const GrowthRings = memo(GrowthRingsBase);
