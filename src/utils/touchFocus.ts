/*
 * Focus rings are for keyboards. After you type on a phone, the browser
 * takes everything focused from then on (a sheet's ✕, the card you came
 * back to) as keyboard use and rings it in blue. So a touch turns the rings
 * off (index.css) and the first key that moves focus turns them back on:
 * an iPad with a keyboard still has them. Fields always keep theirs.
 */
const KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ']);

export const initTouchFocus = () => {
  const root = document.documentElement;
  document.addEventListener('pointerdown', (event) => root.classList.toggle('is-touching', event.pointerType === 'touch'), { capture: true, passive: true });
  document.addEventListener(
    'keydown',
    (event) => {
      const typing = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]');
      if (KEYS.has(event.key) && (event.key === 'Tab' || !typing)) root.classList.remove('is-touching');
    },
    { capture: true },
  );
};
