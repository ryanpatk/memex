import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link, type To } from 'react-router-dom';
import { Check, CircleAlert, Layers, Pin, Plus, X } from 'lucide-react';
import Wordmark from '../../components/ui/Wordmark';
import type { Deck } from './data';
import { tint, type ToastState } from './util';

/*
 * The Round 4 controls. One rule each (round4.css): a key is a flat fill that
 * deepens under the pointer; a confirmation swaps its glyph on a spring; a
 * label that changes keeps the width of its longer word, so nothing moves.
 */

export const Brand = () => (
  <span className="mc-wm">
    <Wordmark />
  </span>
);

/** Two glyphs in one cell: the first until `on`, then the second. */
export const Glyphs = ({ on, off, done }: { on: boolean; off: ReactNode; done: ReactNode }) => (
  <span className="r4-glyphs" data-on={on} aria-hidden="true">
    {off}
    {done}
  </span>
);

/**
 * Two words in one cell: the box is as wide as the longer, so the swap moves
 * nothing. Only the word that shows is read out, so the button's name is the
 * word you can see and its state is in that word.
 */
export const Swap = ({ on, off, done }: { on: boolean; off: string; done: string }) => (
  <span className="r4-swap" data-on={on}>
    <span aria-hidden={on}>{off}</span>
    <span aria-hidden={!on}>{done}</span>
  </span>
);

/** A key's name. Inside a button it is a hint for the eye: the button says its shortcut itself. */
export const Kbd = ({ children, hint }: { children: ReactNode; hint?: boolean }) => (
  <kbd className="r4-kbd" translate="no" aria-hidden={hint}>
    {children}
  </kbd>
);

/** The blue +. It shows a check for a moment after a save. */
export const PlusKey = ({ label, done = false, className = '', disabled }: { label: string; done?: boolean; className?: string; disabled?: boolean }) => (
  <button className={`r4-plus ${className}`} aria-label={label} disabled={disabled}>
    <Glyphs on={done} off={<Plus />} done={<Check />} />
  </button>
);

/** Add to the deck being built: a 44px target around a 32px face. */
export const AddButton = ({ on, label, onClick, className = '', disabled }: { on: boolean; label: string; onClick?: () => void; className?: string; disabled?: boolean }) => (
  <button type="button" className={`r4-add ${className}`} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}>
    <span className="r4-add-face">
      <Glyphs on={on} off={<Plus />} done={<Check />} />
    </span>
  </button>
);

/** Pin, on an open card: quiet until it is on, then gold with the pin filled and tilted. Its word says which. */
export const PinToggle = ({ on, onClick, hint, className = '', disabled }: { on: boolean; onClick?: () => void; hint?: boolean; className?: string; disabled?: boolean }) => (
  <button type="button" className={`r4-pin ${className}`} data-on={on} aria-keyshortcuts={hint ? 'P' : undefined} disabled={disabled} onClick={onClick}>
    <Glyphs on={on} off={<Pin />} done={<Pin />} />
    <Swap on={on} off="Pin card" done="Pinned" />
    {hint && <Kbd hint>P</Kbd>}
  </button>
);

/**
 * The pages, in the top bar: quiet words, the one you are on set on a tint.
 * Real links, so a new tab or Back does what you expect. On a phone only the
 * page you can go to is listed, so focus moves to it when the one you pressed
 * leaves the bar.
 */
export function Tabs({ label, value, options, onGo }: { label: string; value: string; options: { id: string; name: string; icon: ReactNode; to: To }[]; onGo?: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const held = document.activeElement;
    if (held instanceof HTMLElement && ref.current?.contains(held) && held.offsetParent === null) {
      ref.current.querySelector<HTMLElement>('a:not([aria-current])')?.focus({ preventScroll: true });
    }
  }, [value]);
  return (
    <nav ref={ref} className="r4-tabs" aria-label={label}>
      {options.map((option) => (
        <Link key={option.id} to={option.to} aria-current={option.id === value ? 'page' : undefined} draggable={false} onClick={onGo}>
          {option.icon}
          <span>{option.name}</span>
        </Link>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; name: string; icon?: ReactNode }[];
  onChange: (id: T) => void;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  return (
    <div className="r4-seg" role="group" aria-label={label} style={{ '--i': index, '--n': options.length } as CSSProperties}>
      {options.map((option) => (
        <button key={option.id} type="button" aria-pressed={option.id === value} onClick={() => onChange(option.id)}>
          {option.icon}
          <span>{option.name}</span>
        </button>
      ))}
    </div>
  );
}

/** A filter that is on, with the way to take it off. */
export const Chip = ({ children, icon, gold, onRemove, removeLabel, disabled, removeClass = '' }: { children: ReactNode; icon?: ReactNode; gold?: boolean; onRemove?: () => void; removeLabel: string; disabled?: boolean; removeClass?: string }) => (
  <span className={`r4-chip${gold ? ' is-gold' : ''}`}>
    {icon}
    {children}
    <button type="button" className={removeClass} disabled={disabled} aria-label={removeLabel} onClick={onRemove}>
      <X />
    </button>
  </span>
);

/** A deck's name on the deck's own colour. */
export const DeckLabel = ({ deck, children }: { deck: Deck; children?: ReactNode }) => (
  <span className="r4-label" style={tint(deck)}>
    <Layers aria-hidden="true" />
    <span translate="no">{children ?? deck.name}</span>
  </span>
);

export const Switch = ({ on, onChange, children, className = '', disabled }: { on: boolean; onChange?: (on: boolean) => void; children: ReactNode; className?: string; disabled?: boolean }) => (
  <button type="button" role="switch" aria-checked={on} className={`r4-switch ${className}`} disabled={disabled} onClick={() => onChange?.(!on)}>
    <span>
      <i />
    </span>
    {children}
  </button>
);

/**
 * What just happened, said once. It waits while the pointer or the focus is on
 * it, and after its action focus goes back to where it came from.
 */
export function Toast({ toast, dismiss, hold, release, className = '' }: { toast: ToastState; dismiss?: () => void; hold?: () => void; release?: () => void; className?: string }) {
  const before = useRef<Element | null>(null);
  return (
    <div
      role="status"
      className={`r4-toast ${className}`}
      data-open={toast.open}
      data-tone={toast.tone}
      onPointerEnter={hold}
      onPointerLeave={release}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) before.current = e.relatedTarget;
        hold?.();
      }}
      onBlur={release}
    >
      {toast.text && (
        <>
          {toast.tone ? <CircleAlert key={toast.n} aria-hidden="true" /> : <Check key={toast.n} aria-hidden="true" />}
          <span key={`t${toast.n}`}>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              tabIndex={toast.open ? 0 : -1}
              onClick={() => {
                const back = before.current;
                toast.action?.run();
                dismiss?.();
                if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
              }}
            >
              {toast.action.label}
            </button>
          )}
        </>
      )}
    </div>
  );
}
