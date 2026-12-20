import { describe, expect, it } from 'vitest';
import { BACK_TO_TOP_MAX, BACK_TO_TOP_MIN, backToTopShown, backToTopThreshold, planBackToTop } from './backToTopRules';

describe('when Back to top shows', () => {
  it('waits about one screen, never under 600px or over 800px', () => {
    expect(BACK_TO_TOP_MIN).toBe(600);
    expect(BACK_TO_TOP_MAX).toBe(800);
    expect(backToTopThreshold(320)).toBe(600);
    expect(backToTopThreshold(700)).toBe(700);
    expect(backToTopThreshold(768)).toBe(768);
    expect(backToTopThreshold(844)).toBe(800);
    expect(backToTopThreshold(900)).toBe(800);
    expect(backToTopThreshold(2160)).toBe(800);
  });

  it('falls back to 600px when the height is unknown', () => {
    expect(backToTopThreshold(0)).toBe(600);
    expect(backToTopThreshold(Number.NaN)).toBe(600);
    expect(backToTopThreshold(Number.POSITIVE_INFINITY)).toBe(600);
  });

  it('shows only past the line', () => {
    expect(backToTopShown(0, 900)).toBe(false);
    expect(backToTopShown(500, 900)).toBe(false);
    expect(backToTopShown(800, 900)).toBe(false);
    expect(backToTopShown(801, 900)).toBe(true);
    expect(backToTopShown(200_000, 900)).toBe(true);
    // A short screen (a phone sideways): still 600px
    expect(backToTopShown(599, 400)).toBe(false);
    expect(backToTopShown(601, 400)).toBe(true);
  });
});

describe('how Back to top goes up', () => {
  it('glides from near', () => {
    expect(planBackToTop(850, 900, false)).toEqual({ jumpTo: null, behavior: 'smooth' });
    expect(planBackToTop(900, 900, false)).toEqual({ jumpTo: null, behavior: 'smooth' });
  });

  it('from far, jumps to a screen away first, then glides', () => {
    expect(planBackToTop(901, 900, false)).toEqual({ jumpTo: 900, behavior: 'smooth' });
    expect(planBackToTop(250_000, 844, false)).toEqual({ jumpTo: 844, behavior: 'smooth' });
  });

  it('with reduced motion, jumps once, from anywhere', () => {
    expect(planBackToTop(850, 900, true)).toEqual({ jumpTo: null, behavior: 'auto' });
    expect(planBackToTop(250_000, 900, true)).toEqual({ jumpTo: null, behavior: 'auto' });
  });

  it('copes with a zero-height area', () => {
    expect(planBackToTop(10, 0, false)).toEqual({ jumpTo: 1, behavior: 'smooth' });
  });
});
