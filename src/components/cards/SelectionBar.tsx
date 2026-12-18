import type { Ref } from 'react';
import { BookOpen, Copy, ExternalLink, Layers, ListPlus, Share2, Trash2, X } from 'lucide-react';
import Menu from './Menu';

interface CardsSelectionBarProps {
  count: number;
  /** Selected cards the search hides right now. */
  hiddenCount: number;
  /** How many of the selected are links: only links go in a deck or open as tabs. */
  linkCount: number;
  onNewDeck: () => void;
  onAddToDeck: () => void;
  onOpenAll: () => void;
  /** Put the selected links on the To-Read reading list (Hypergarden). */
  onToRead?: () => void;
  onCopy: (format: 'links' | 'markdown') => void;
  /** A phone's share sheet, in place of Copy. */
  onShare?: () => void;
  onDelete: () => void;
  onExit: () => void;
  /** What the Save as deck and Add to deck popovers open from. */
  newDeckRef?: Ref<HTMLButtonElement>;
  addRef?: Ref<HTMLButtonElement>;
}

/**
 * The selection bar: N selected · New deck (S) · Add to deck… (A) · Open N
 * (⇧O) · To-Read · Copy · Delete, and one ✕ (Esc still works). Floats bottom-centre
 * while cards are selected; on a phone it sits clear of the tab bar and the
 * home indicator, with Share in place of Copy.
 */
const CardsSelectionBar = ({ count, hiddenCount, linkCount, onNewDeck, onAddToDeck, onOpenAll, onToRead, onCopy, onShare, onDelete, onExit, newDeckRef, addRef }: CardsSelectionBarProps) => (
  <div className="mc-selbar" role="toolbar" aria-label="Selection">
    <p className="mc-selbar-count" aria-live="polite">
      <strong>{count}</strong>
      <span className="mc-selbar-word"> selected</span>
      {hiddenCount > 0 && <span className="mc-lab mc-selbar-hidden"> · {hiddenCount} not shown</span>}
    </p>
    <button ref={newDeckRef} type="button" className="mc-btn is-primary" onClick={onNewDeck} disabled={linkCount === 0}>
      <Layers aria-hidden="true" /> <span>New deck</span>
    </button>
    <button ref={addRef} type="button" className="mc-btn" onClick={onAddToDeck} disabled={linkCount === 0}>
      <ListPlus aria-hidden="true" /> <span>Add to deck…</span>
    </button>
    <button type="button" className="mc-btn" onClick={onOpenAll} disabled={linkCount === 0} aria-label={`Open ${linkCount} as tabs`}>
      <ExternalLink aria-hidden="true" /> <span>Open {linkCount}</span>
    </button>
    {onToRead && (
      <button type="button" className="mc-btn" onClick={onToRead} disabled={linkCount === 0} aria-label={`Add ${linkCount} to To-Read`}>
        <BookOpen aria-hidden="true" /> <span>To-Read</span>
      </button>
    )}
    {onShare ? (
      <button type="button" className="mc-btn" onClick={onShare} disabled={linkCount === 0}>
        <Share2 aria-hidden="true" /> <span>Share</span>
      </button>
    ) : (
      <Menu
        label="Copy"
        align="end"
        entries={[
          { id: 'links', label: 'Copy links', onSelect: () => onCopy('links') },
          { id: 'markdown', label: 'Copy as a Markdown list', onSelect: () => onCopy('markdown') },
        ]}
        trigger={(triggerProps) => (
          <button {...triggerProps} type="button" className="mc-btn" disabled={linkCount === 0}>
            <Copy aria-hidden="true" /> <span>Copy</span>
          </button>
        )}
      />
    )}
    <button type="button" className="mc-btn mc-selbar-delete" onClick={onDelete} disabled={count === 0}>
      <Trash2 aria-hidden="true" /> <span>Delete</span>
    </button>
    <button type="button" className="mc-rb" onClick={onExit} aria-label="Stop selecting (Esc)">
      <X aria-hidden="true" />
    </button>
  </div>
);

export default CardsSelectionBar;
