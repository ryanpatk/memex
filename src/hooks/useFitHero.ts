import { useLayoutEffect, useState } from 'react';

/** Sizes a hero steps down through on a phone, px; the first is the stylesheet's own. */
const STEPS = [46, 40, 36, 32, 28, 24];
const MAX_LINES = 2;
/** The largest a word may be broken in two at. */
const BROKEN_MAX = 36;

/**
 * A space (or saved view) named with a sentence would fill a phone's screen
 * at hero size. So on a phone the hero steps down until its name is on two
 * lines with no word broken; a name too long even for the smallest size ends
 * in “…”. Names that already fit keep the size they had. Measured before
 * paint, and again when the width or the font changes.
 *
 * Returns the <h1>'s ref; its first child holds the name.
 */
export const useFitHero = (name: string | undefined) => {
  const [hero, setHero] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!hero || !name) return;
    const phone = window.matchMedia('(max-width: 760px)');

    const fits = (size: number, breakWords: boolean) => {
      hero.style.overflowWrap = breakWords ? '' : 'normal';
      // The count goes round the name's end, so the whole heading is measured
      return hero.offsetHeight < size * (MAX_LINES + 0.5) && hero.scrollWidth <= hero.clientWidth + 1;
    };
    const fit = () => {
      hero.classList.remove('is-clamped');
      hero.style.fontSize = '';
      hero.style.overflowWrap = '';
      if (!phone.matches || !hero.firstElementChild) return;
      const own = parseFloat(getComputedStyle(hero).fontSize);
      const sizes = [own, ...STEPS.filter((size) => size < own)];
      // A whole word broken in two is worse than a smaller size, but not than a tiny one
      for (const breakWords of [false, true]) {
        for (const size of breakWords ? sizes.filter((each) => each <= BROKEN_MAX) : sizes) {
          hero.style.fontSize = size === own ? '' : `${size}px`;
          if (fits(size, breakWords)) {
            hero.style.overflowWrap = '';
            return;
          }
        }
      }
      hero.style.overflowWrap = '';
      hero.classList.add('is-clamped');
    };

    fit();
    let width = hero.parentElement?.clientWidth;
    const observer = new ResizeObserver(() => {
      const now = hero.parentElement?.clientWidth;
      if (now === width) return;
      width = now;
      fit();
    });
    if (hero.parentElement) observer.observe(hero.parentElement);
    let here = true;
    void document.fonts?.ready.then(() => here && fit());
    return () => {
      here = false;
      observer.disconnect();
    };
  }, [hero, name]);
  return setHero;
};
