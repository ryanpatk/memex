import { RotateCw } from 'lucide-react';
import type { ChangeTable, SaveState as State } from '@memex/core';
import { changes } from '../../data/changes';

interface SaveStateProps {
  table: ChangeTable;
  id: string;
  state: State;
  /** Give up on it (the page adds Undo). Left out: only Retry. */
  onRemove?: () => void;
  /** In a row: just the buttons. */
  compact?: boolean;
}

/**
 * On something you made while it isn't on the server: “Not saved yet”
 * (offline; it tries again by itself) or “Didn’t save” (the server refused
 * it), with Retry and, for a refusal, Remove.
 */
const SaveState = ({ table, id, state, onRemove, compact = false }: SaveStateProps) => {
  const failed = state === 'failed';
  return (
    <div className={`mc-unsaved${failed ? ' is-failed' : ''}`}>
      {!compact && <span role="status">{failed ? 'Didn’t save' : 'Not saved yet'}</span>}
      <button type="button" className="mc-btn is-small" onClick={() => void changes.retry({ table, key: id })}>
        <RotateCw aria-hidden="true" />
        Retry
      </button>
      {failed && onRemove && (
        <button type="button" className="mc-btn is-small is-quiet" onClick={onRemove}>
          Remove
        </button>
      )}
    </div>
  );
};

export default SaveState;
