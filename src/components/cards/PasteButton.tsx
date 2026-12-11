import { ClipboardPaste } from 'lucide-react';
import { canReadClipboard, readClipboard } from '../../utils/clipboard';

/**
 * Paste, for fingers (hidden with a mouse: ⌘V is right there): one press
 * instead of a long press on the field, a wait and a menu. The phone asks
 * “Paste” once, over the button. `onEmpty` runs when there was nothing, or
 * it was waved away.
 */
const PasteButton = ({ onPaste, onEmpty, className = '', label = 'Paste' }: {
  onPaste: (text: string) => void;
  onEmpty?: () => void;
  className?: string;
  label?: string;
}) => {
  if (!canReadClipboard()) return null;
  return (
    <button
      type="button"
      className={`mc-rb mc-paste ${className}`}
      aria-label={label}
      onClick={async () => {
        const text = await readClipboard();
        if (text) onPaste(text);
        else onEmpty?.();
      }}
    >
      <ClipboardPaste aria-hidden="true" />
    </button>
  );
};

export default PasteButton;
