import { useLayoutEffect, useRef } from 'react';

/**
 * The canvas breathing (design/hypergarden/README.md → Canvas): three soft,
 * darker focal points, two royal blue and one cool slate, that drift and
 * swell very slowly behind everything. Decoration only (aria-hidden, no
 * pointer events). breath.css moves them with transform and opacity alone,
 * so they run on the compositor; reduced motion holds them still.
 *
 * The desktop search head draws its own copy of the canvas (cards pass under
 * it), so it carries a second Breath. Every copy is put on the document's
 * clock (startTime 0) the moment it mounts, so two copies are always at the
 * same point and their edge never shows.
 */
const Breath = ({ className }: { className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.getAnimations({ subtree: true }).forEach((animation) => {
      animation.startTime = 0;
    });
  }, []);
  return (
    <div ref={ref} className={className ? `hg-breath ${className}` : 'hg-breath'} aria-hidden="true">
      <span className="hg-breath-a" />
      <span className="hg-breath-b" />
      <span className="hg-breath-c" />
    </div>
  );
};

export default Breath;
