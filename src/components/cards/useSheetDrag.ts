import { useEffect, useRef, type RefObject } from 'react';
import { isPhone, prefersReducedMotion } from '../../utils/phone';
import { closesOnRelease, intentOf, velocityOf, type Sample } from './sheetDrag';

/** Whether everything between `target` and the sheet is scrolled to its top. */
const isAtTop = (target: Element | null, sheet: Element): boolean => {
  for (let el = target; el && el !== sheet; el = el.parentElement) {
    if (el.scrollTop > 0) return false;
  }
  return true;
};

/**
 * A phone's bottom sheet follows the finger down and closes when it's let go
 * far enough or fast enough; otherwise it springs back. Catch it on its way
 * (opening or springing back) and it stays under the finger. It starts from
 * anywhere on the sheet that isn't scrolled or being typed in.
 */
export const useSheetDrag = (ref: RefObject<HTMLDialogElement | null>, open: boolean, onClose: () => void) => {
  const close = useRef(onClose);
  const isOpen = useRef(open);
  useEffect(() => {
    close.current = onClose;
    isOpen.current = open;
  });

  useEffect(() => {
    const sheet = ref.current;
    if (!open || !sheet) return;

    let start: { x: number; y: number; from: number; atTop: boolean; typing: boolean } | null = null;
    let dragging = false;
    let offset = 0;
    let samples: Sample[] = [];

    /** The sheet at `y` px down from where it rests; null hands it back to CSS. */
    const place = (y: number | null) => {
      sheet.classList.toggle('is-dragging', y !== null);
      sheet.style.transform = y === null ? '' : `translate3d(0, ${y}px, 0)`;
      if (y === null) sheet.style.removeProperty('--mc-sheet-shade');
      else sheet.style.setProperty('--mc-sheet-shade', String(Math.max(0.15, 1 - y / sheet.offsetHeight)));
    };

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || !isPhone()) {
        start = null;
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const moved = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
      const { clientX: x, clientY: y } = event.touches[0];
      start = {
        x,
        y,
        from: prefersReducedMotion() ? 0 : Math.max(0, moved),
        atTop: isAtTop(target, sheet),
        // A finger in the field you're writing in moves the cursor
        typing: target?.closest('input, textarea, [contenteditable="true"]') === document.activeElement && document.activeElement !== document.body,
      };
      dragging = false;
      samples = [];
      // Caught on its way: it stops under the finger
      if (start.from > 1) {
        dragging = true;
        offset = start.from;
        place(offset);
      }
    };

    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const { clientX, clientY } = event.touches[0];
      if (!dragging) {
        const intent = start.typing ? 'leave' : intentOf(clientX - start.x, clientY - start.y, start.atTop);
        if (intent === 'wait') return;
        if (intent === 'leave') {
          start = null;
          return;
        }
        dragging = true;
        // From here, so it doesn't jump by the distance it took to decide
        start.y = clientY;
      }
      event.preventDefault();
      offset = Math.max(0, start.from + clientY - start.y);
      samples = [...samples.slice(-12), { y: clientY, t: event.timeStamp }];
      place(offset);
    };

    const onEnd = (event: TouchEvent) => {
      if (!start) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      // Held still before letting go: no flick
      samples.push({ y: samples[samples.length - 1]?.y ?? 0, t: event.timeStamp });
      const shut = event.type === 'touchend' && closesOnRelease(offset, velocityOf(samples), sheet.offsetHeight);
      if (!shut) return place(null);
      close.current();
      // Whoever owns the sheet may keep it open
      requestAnimationFrame(() => requestAnimationFrame(() => isOpen.current && place(null)));
    };

    sheet.addEventListener('touchstart', onStart, { passive: true });
    sheet.addEventListener('touchmove', onMove, { passive: false });
    sheet.addEventListener('touchend', onEnd);
    sheet.addEventListener('touchcancel', onEnd);
    return () => {
      sheet.removeEventListener('touchstart', onStart);
      sheet.removeEventListener('touchmove', onMove);
      sheet.removeEventListener('touchend', onEnd);
      sheet.removeEventListener('touchcancel', onEnd);
    };
  }, [open, ref]);
};
