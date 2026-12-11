import { useEffect } from 'react';

/** Scrolls the page so what you're writing in (the cursor, in a note) isn't under the keyboard. */
const showField = (bottom: number) => {
  const field = document.activeElement;
  const page = field?.closest('.mc-shell-main');
  if (!page || !field?.matches('input, textarea, [contenteditable="true"]')) return;
  const selection = field.matches('[contenteditable="true"]') ? window.getSelection() : null;
  const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
  const at = caret?.height ? caret : field.getBoundingClientRect();
  // Under the keyboard, or above the window (iOS scrolls for it too). Set, not
  // scrollBy: while the keyboard moves, iOS applies a relative scroll twice
  if (at.bottom > bottom - 16 || at.top < 96) page.scrollTop += at.bottom - bottom * 0.6;
};

/**
 * How much of the window an on-screen keyboard covers, as `--mc-kb` on
 * <html> (with `has-keyboard`), so the page ends where the keyboard begins
 * and a bottom sheet sits on top of it (shell.css). iOS lays the keyboard
 * over the page and slides the whole page up, under the clock, to show the
 * field; now that the field is above the keyboard anyway, it's slid back.
 * Android shrinks the page itself (`interactive-widget` in index.html),
 * which leaves this at 0.
 */
export const useKeyboardInset = () => {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    // The window without a keyboard: the tallest it's been at this width
    // (an installed iOS app shrinks `innerHeight` along with the keyboard)
    let width = view.width;
    let full = view.height;
    let settle = 0;
    const measure = () => {
      // Pinched in, the visual viewport is smaller for another reason
      if (view.scale > 1.01) return;
      if (Math.abs(view.width - width) > 1) full = 0;
      width = view.width;
      full = Math.max(full, view.height);
      const covered = Math.round(full - view.height);
      const up = covered > 80;
      root.style.setProperty('--mc-kb', `${up ? covered : 0}px`);
      root.classList.toggle('has-keyboard', up);
      if (!up) return;
      if (view.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0);
      // Now, and once iOS has finished moving things itself
      window.clearTimeout(settle);
      requestAnimationFrame(() => showField(view.height));
      settle = window.setTimeout(() => showField(view.height), 400);
    };
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      window.clearTimeout(settle);
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
      root.style.removeProperty('--mc-kb');
      root.classList.remove('has-keyboard');
    };
  }, []);
};
