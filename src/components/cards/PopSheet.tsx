import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { Placement } from '@floating-ui/react-dom';
import { usePhone } from '../../hooks/usePhone';
import Popover from './Popover';
import Sheet from './Sheet';

interface PopSheetProps {
  open: boolean;
  onClose: () => void;
  /** What it opens from on a desktop. Without one it's a sheet there too. */
  anchor: HTMLElement | null;
  title: string;
  placement?: Placement;
  className?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * A small panel that's a popover on a desktop (Popover: Floating UI,
 * portalled) and a bottom sheet on a phone (Sheet): “Save as deck” and the
 * “Add to deck” picker. Esc or a click outside closes the popover and puts
 * focus back where it came from; the sheet does the same natively.
 */
const PopSheet = ({ open, onClose, anchor, title, placement = 'bottom-end', className, initialFocus, children }: PopSheetProps) => {
  const phone = usePhone();
  const panelRef = useRef<HTMLDivElement>(null);
  const asSheet = phone || !anchor;

  useEffect(() => {
    if (!open || asSheet) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : anchor;
    requestAnimationFrame(() => (initialFocus?.current ?? panelRef.current?.querySelector<HTMLElement>('input, button'))?.focus());
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      (returnTo?.isConnected ? returnTo : anchor)?.focus();
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, asSheet, initialFocus, onClose, open]);

  if (asSheet) {
    return (
      <Sheet open={open} onClose={onClose} title={title} titleSize="h2" width={520} initialFocus={initialFocus} className={className}>
        {open ? children : null}
      </Sheet>
    );
  }
  if (!open) return null;
  return (
    <Popover anchor={anchor} open={open} placement={placement} popoverRef={panelRef} className={`mc-popsheet${className ? ` ${className}` : ''}`} role="dialog" aria-label={title}>
      <h2 className="mc-popsheet-title">{title}</h2>
      {children}
    </Popover>
  );
};

export default PopSheet;
