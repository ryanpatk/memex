/*
 * Swipe down to close (Sheet.tsx), kept apart from React and the DOM so the
 * rules can be tested: when a finger is pulling the sheet rather than
 * scrolling what's in it, and when letting go closes it.
 */

/** How far a finger goes before it's a drag, px. */
export const DRAG_SLOP = 8;
/** Let go faster than this and it closes, however far it got (px per ms). */
export const FLICK = 0.5;
/** Let go past this much of the sheet's height and it closes, however slowly. */
export const FAR = 0.3;

export type Intent = 'wait' | 'drag' | 'leave';

/** What a finger that has moved by (dx, dy) is doing. `atTop`: what's under it can't scroll up any further. */
export const intentOf = (dx: number, dy: number, atTop: boolean): Intent => {
  if (Math.abs(dx) < DRAG_SLOP && Math.abs(dy) < DRAG_SLOP) return 'wait';
  // Up, sideways, or down into content that has somewhere to scroll to
  return dy > 0 && dy > Math.abs(dx) && atTop ? 'drag' : 'leave';
};

/** Whether letting go here closes the sheet. A flick back up never does. */
export const closesOnRelease = (offset: number, velocity: number, height: number): boolean =>
  velocity > FLICK || (velocity > -FLICK && offset > height * FAR);

export interface Sample {
  y: number;
  t: number;
}

/** px per ms over the last tenth of a second (positive: downwards). */
export const velocityOf = (samples: readonly Sample[]): number => {
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const first = samples.find((s) => last.t - s.t <= 100) ?? last;
  return last.t === first.t ? 0 : (last.y - first.y) / (last.t - first.t);
};
