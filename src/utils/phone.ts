/** A phone-width window: the same line shell.css draws (the nav becomes a tab bar, sheets come up from the bottom). */
export const PHONE_QUERY = '(max-width: 760px)';

export const isPhone = (): boolean => typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches;

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
