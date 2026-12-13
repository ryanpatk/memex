import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, X } from 'lucide-react';
import { byKey, type Origin } from './util';

/**
 * A modal sheet on the platform's own <dialog>: the browser holds focus inside
 * it, makes the page behind inert and puts focus back where it was. It opens
 * out of the thing that was pressed and leaves faster than it came. The sheet
 * itself never scrolls (its body does), so the toast can sit over the bottom.
 * It is drawn at the end of the page, so nothing it was opened from restyles it.
 */
export function Sheet({
  title,
  caption,
  actions,
  close,
  origin,
  toast,
  children,
}: {
  title: string;
  caption: ReactNode;
  actions?: ReactNode;
  close: () => void;
  origin?: Origin;
  toast?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const from = useRef(origin);
  const timer = useRef(0);
  // A press that began on the scrim, not a drag that ended there
  const onScrim = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // offsetLeft and offsetTop are where the sheet rests, whatever its opening transform is doing
    if (from.current) dialog.style.transformOrigin = `${from.current.x - dialog.offsetLeft}px ${from.current.y - dialog.offsetTop}px`;
    // Start on the way out, not on the first action: a second Enter should never pin or add
    const way = [...dialog.querySelectorAll<HTMLElement>('.r4-leave')].find((button) => button.offsetParent);
    way?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(timer.current);
      dialog.close();
    };
  }, []);
  // A second request while it is leaving ends it now: nothing here makes you wait
  const leave = () => {
    const dialog = ref.current!;
    if (byKey() || dialog.dataset.closing !== undefined) {
      close();
      return;
    }
    dialog.dataset.closing = '';
    timer.current = window.setTimeout(close, 130);
  };
  return createPortal(
    <dialog
      ref={ref}
      className="r4-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
      onPointerDown={(e) => {
        onScrim.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && onScrim.current) leave();
      }}
    >
      <div className="r4-sheet-body">
        <div className="r4-row r4-back">
          <button type="button" className="r4-btn r4-leave" onClick={leave}>
            <ArrowLeft />
            Back
          </button>
          <span>{caption}</span>
          {actions}
          <button type="button" className="r4-btn is-soft is-icon r4-close r4-leave" aria-label="Close" onClick={leave}>
            <X />
          </button>
        </div>
        {children}
      </div>
      {toast}
    </dialog>,
    document.body,
  );
}
