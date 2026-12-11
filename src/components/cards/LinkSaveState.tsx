import { RotateCw } from 'lucide-react';
import type { LinkWithTag } from '@memex/core';
import { linkSaves } from '../../data/linkSaves';

interface LinkSaveStateProps {
  link: LinkWithTag;
  /** Give up on it (the page adds Undo). */
  onRemove?: (link: LinkWithTag) => void;
  /** In a row: just the buttons. */
  compact?: boolean;
}

/**
 * On a link's card while it isn't on the server: “Not saved yet” (offline; it
 * tries again by itself) or “Didn’t save” (the server refused it), with
 * Retry and, for a refusal, Remove. Saving normally shows nothing.
 */
const LinkSaveState = ({ link, onRemove, compact = false }: LinkSaveStateProps) => {
  const failed = link.save_state === 'failed';
  return (
    <div className={`mc-unsaved${failed ? ' is-failed' : ''}`}>
      {!compact && <span role="status">{failed ? 'Didn’t save' : 'Not saved yet'}</span>}
      <button type="button" className="mc-btn is-small" onClick={() => linkSaves.retry(link.id)}>
        <RotateCw aria-hidden="true" />
        Retry
      </button>
      {failed && onRemove && (
        <button type="button" className="mc-btn is-small is-quiet" onClick={() => onRemove(link)}>
          Remove
        </button>
      )}
    </div>
  );
};

export default LinkSaveState;
