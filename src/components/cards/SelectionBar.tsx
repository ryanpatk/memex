import { ExternalLink, FolderInput, Layers, Trash2, X } from 'lucide-react';

interface CardsSelectionBarProps {
  count: number;
  /** Selected cards the filters hide right now. */
  hiddenCount: number;
  onMove: () => void;
  onDelete: () => void;
  onExit: () => void;
  /** How many of the selected are links: Save as deck… and Open all (docs/decks.md). */
  linkCount?: number;
  onSaveAsDeck?: () => void;
  onOpenAll?: () => void;
}

/**
 * The selection bar (d09): the count, Move to… (primary), Save as deck… and
 * Open all (for the links among them), Delete, and one ✕ (Esc still works).
 * Floats bottom-centre while cards are selected.
 */
const CardsSelectionBar = ({ count, hiddenCount, onMove, onDelete, onExit, linkCount = 0, onSaveAsDeck, onOpenAll }: CardsSelectionBarProps) => (
  <div className="mc-selbar" role="toolbar" aria-label="Selection">
    <p className="mc-selbar-count" aria-live="polite">
      <strong>{count}</strong>
      <span className="mc-selbar-word"> selected</span>
      {hiddenCount > 0 && <span className="mc-lab"> · {hiddenCount} hidden by filters</span>}
    </p>
    <button type="button" className="mc-btn is-primary" onClick={onMove} disabled={count === 0}>
      <FolderInput aria-hidden="true" /> Move to…
    </button>
    {onSaveAsDeck && (
      <button type="button" className="mc-btn" onClick={onSaveAsDeck} disabled={linkCount === 0}>
        <Layers aria-hidden="true" /> Save as deck…
      </button>
    )}
    {onOpenAll && (
      <button type="button" className="mc-btn" onClick={onOpenAll} disabled={linkCount === 0}>
        <ExternalLink aria-hidden="true" /> Open {linkCount}
      </button>
    )}
    <button type="button" className="mc-btn" onClick={onDelete} disabled={count === 0}>
      <Trash2 aria-hidden="true" /> Delete
    </button>
    <button type="button" className="mc-rb" onClick={onExit} aria-label="Stop selecting (Esc)">
      <X aria-hidden="true" />
    </button>
  </div>
);

export default CardsSelectionBar;
