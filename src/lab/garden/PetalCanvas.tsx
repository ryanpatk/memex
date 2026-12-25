import { useLayoutEffect, useRef } from 'react';
import { attachPetals } from './petalFluid';

/** The floral canvas. The sticky head carries a second one, drawn from the same moment, as the app's Breath does. */
export const PetalCanvas = () => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // A canvas keeps the context it was first given, so each mount gets its own
    const canvas = document.createElement('canvas');
    box.current?.append(canvas);
    const stop = attachPetals(canvas);
    box.current?.classList.toggle('is-still', stop === false);
    return () => {
      if (stop) stop();
      canvas.remove();
    };
  }, []);
  return <div ref={box} className="hg-breath gd-petal-canvas" aria-hidden="true" />;
};
