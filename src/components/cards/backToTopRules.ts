/**
 * Back to top (`BackToTop.tsx`): when the button shows, and how it takes you
 * up. Pure, so the rules are tested without a page.
 */

/** The button shows once the page has scrolled about one screen: never under 600px, never over 800px. */
export const BACK_TO_TOP_MIN = 600;
export const BACK_TO_TOP_MAX = 800;

export const backToTopThreshold = (viewport: number): number =>
  Math.min(BACK_TO_TOP_MAX, Math.max(BACK_TO_TOP_MIN, Number.isFinite(viewport) ? viewport : 0));

/** Whether the button shows, `scrollTop` down a scroll area `viewport` tall. */
export const backToTopShown = (scrollTop: number, viewport: number): boolean => scrollTop > backToTopThreshold(viewport);

export type BackToTopPlan = {
  /** Jump here at once before moving (one screen down), or null to start where you are */
  jumpTo: number | null;
  behavior: ScrollBehavior;
};

/**
 * How to get from `scrollTop` to the top of a scroll area `viewport` tall.
 * Reduced motion: one jump ('auto'). Otherwise a glide ('smooth'), and from
 * more than a screen away a jump to one screen down first, so a long grid
 * (20,000 cards) doesn't draw every row it passes on the way up and the glide
 * takes the same short time from anywhere.
 */
export const planBackToTop = (scrollTop: number, viewport: number, reduceMotion: boolean): BackToTopPlan => {
  if (reduceMotion) return { jumpTo: null, behavior: 'auto' };
  const screen = Math.max(1, viewport);
  return { jumpTo: scrollTop > screen ? screen : null, behavior: 'smooth' };
};
