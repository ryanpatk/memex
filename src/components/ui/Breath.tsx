import { useLayoutEffect, useRef } from 'react';
import { attachCanvas } from './fluidCanvas';

/**
 * The canvas' light (design/hypergarden/README.md → Canvas): royal blue and a
 * second ink flowing behind everything, dithered (`src/utils/fluid.ts`),
 * drawn by `fluidCanvas.ts`. It drifts on its own, and scrolling carries it,
 * stretches it and makes it swell, settling back when the page stops.
 * Decoration only (aria-hidden, no pointer events).
 *
 * The desktop search head draws its own copy of the canvas (cards pass under
 * it), so it carries a second Breath; both are drawn from the same state in
 * the same frame, so their edge never shows.
 */
const Breath = ({ className }: { className?: string }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => (ref.current ? attachCanvas(ref.current) : undefined), []);
  return (
    <div className={className ? `hg-breath ${className}` : 'hg-breath'} aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
};

export default Breath;
