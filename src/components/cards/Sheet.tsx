import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isPhone, prefersReducedMotion } from '../../utils/phone';
import { useSheetDrag } from './useSheetDrag';

/** How long a phone's sheet takes to go (`--mc-m-sheet-out`), and a beat. */
const LEAVE_MS = 240;
const FADE_MS = 160;

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** Visible heading; also the dialog's accessible name. */
  title?: ReactNode;
  /** Accessible name when there is no visible title. */
  label?: string;
  /** Max width in px (default 760). */
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** Element to focus on open (defaults to the first focusable inside). */
  initialFocus?: React.RefObject<HTMLElement | null>;
  /** Hide the round ✕ (the sheet still closes on Esc and the backdrop). */
  hideClose?: boolean;
  /** Title size: h1 (44px, capture and big sheets) or h2 (32px, settings-style sheets, d31/d32/d45). */
  titleSize?: 'h1' | 'h2';
}

/**
 * The Memory Cards sheet (s07): a native modal <dialog> — focus is trapped
 * and returned by the browser, Esc closes — with a 40px radius, a round ✕
 * hanging off its corner, and a dimmed, blurred page behind. Phones get a
 * bottom sheet (shell.css) with a grab handle: swipe it down to close it
 * (useSheetDrag), and however it closes it slides back down, keeping what
 * was in it until it's gone. On a desktop it's shut at once. Clicking the
 * backdrop closes it.
 */
const Sheet = ({
  open,
  onClose,
  title,
  label,
  width,
  children,
  footer,
  className,
  initialFocus,
  hideClose = false,
  titleSize = 'h1',
}: SheetProps) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useRef(`mc-sheet-${Math.random().toString(36).slice(2, 9)}`).current;

  // Sliding away (phones): still on screen, as it was when it closed
  const [wasOpen, setWasOpen] = useState(open);
  const [leaving, setLeaving] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    setLeaving(!open && isPhone());
  }
  const showing = { title, children, footer };
  const kept = useRef(showing);
  useEffect(() => {
    if (open) kept.current = showing;
  });
  const shown = open || !leaving ? showing : kept.current;

  useSheetDrag(ref, open, onClose);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !leaving) return;
    // The keyboard goes with it
    if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) document.activeElement.blur();
    // From wherever the finger left it: the class says where it's going
    dialog.classList.remove('is-dragging');
    dialog.style.transform = '';
    dialog.style.removeProperty('--mc-sheet-shade');
    const timer = window.setTimeout(() => {
      dialog.close();
      setLeaving(false);
    }, prefersReducedMotion() ? FADE_MS : LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // The content mounts with `open`, so it's here already; showModal alone
      // would land on the ✕. Now rather than next frame: keys typed right
      // after opening must reach the field
      initialFocus?.current?.focus();
    } else if (!open && dialog.open && !leaving) {
      dialog.close();
    }
  }, [initialFocus, leaving, open]);

  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add('mc-sheet-open');
    return () => document.documentElement.classList.remove('mc-sheet-open');
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`mc-sheet${className ? ` ${className}` : ''}${leaving ? ' is-leaving' : ''}`}
      style={width ? ({ '--mc-sheet-w': `${width}px` } as CSSProperties) : undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the dialog box itself (not its content) is the backdrop
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {(open || leaving) && (
        <>
          <span className="mc-sheet-grab" aria-hidden="true" />
          {!hideClose && (
            <button type="button" className="mc-rb mc-sheet-x" onClick={onClose} aria-label="Close">
              <X aria-hidden="true" />
            </button>
          )}
          <div className="mc-sheet-scroll">
            {shown.title && (
              <h2 id={titleId} className={`mc-${titleSize} mc-sheet-title`}>
                {shown.title}
              </h2>
            )}
            {shown.children}
          </div>
          {shown.footer && <div className="mc-sheet-foot">{shown.footer}</div>}
        </>
      )}
    </dialog>
  );
};

export default Sheet;
