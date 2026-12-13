import type { AnimationEvent } from 'react';
import { Check } from 'lucide-react';

export type FeedbackToastPhase = 'entering' | 'exiting';

interface FeedbackToastProps {
  message: string;
  phase: FeedbackToastPhase;
  onAnimationEnd?: (event: AnimationEvent<HTMLDivElement>) => void;
  /** Optional inline actions, e.g. Undo after a delete; or Open, Open tabs, Undo after making a deck. */
  action?: { label: string; onClick: () => void } | { label: string; onClick: () => void }[];
}

/**
 * The feedback toast: the kit's pill toast, bottom-centre (s08).
 * Presentational only — the caller owns timing and phase transitions (see
 * useFeedbackToast).
 */
const FeedbackToast = ({ message, phase, onAnimationEnd, action }: FeedbackToastProps) => {
  return (
    <div className="mc-toast-host">
      <div className={`mc-toast is-${phase}`} role="status" aria-live="polite" onAnimationEnd={onAnimationEnd}>
        <span className="mc-toast-mark" aria-hidden="true">
          <Check />
        </span>
        <span>{message}</span>
        {(Array.isArray(action) ? action : action ? [action] : []).map((one) => (
          <button key={one.label} type="button" onClick={one.onClick}>
            {one.label}
          </button>
        ))}
      </div>
    </div>
  );
};

export default FeedbackToast;
