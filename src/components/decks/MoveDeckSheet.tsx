import { type Deck, type Profile } from '@memex/core';
import Sheet from '../cards/Sheet';

/** Move to space…: a deck's home space, or none (across spaces). Its links stay where they are. */
const MoveDeckSheet = ({
  deck,
  spaces,
  colors,
  open,
  onClose,
  onMove,
}: {
  deck: Deck;
  spaces: Profile[];
  colors: Map<string, string>;
  open: boolean;
  onClose: () => void;
  onMove: (spaceId: string | null) => void;
}) => (
  <Sheet open={open} onClose={onClose} title="Move to space" titleSize="h2" width={560}>
    <p className="mc-body mc-sheet-lede">Where “{deck.name}” lives. Its links stay in their own spaces.</p>
    <ul className="mc-move-list" role="list">
      {spaces.map((space) => (
        <li key={space.id}>
          <button
            type="button"
            className={`mc-pill mc-move-pill${deck.space_id === space.id ? ' is-on' : ''}`}
            aria-pressed={deck.space_id === space.id}
            onClick={() => onMove(space.id)}
          >
            <span className="mc-pill-dot" style={{ background: colors.get(space.id) }} aria-hidden="true" />
            <span className="mc-pill-label">{space.name}</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" className={`mc-pill is-plain mc-move-pill${deck.space_id ? '' : ' is-on'}`} aria-pressed={!deck.space_id} onClick={() => onMove(null)}>
          Across spaces (no home)
        </button>
      </li>
    </ul>
  </Sheet>
);

export default MoveDeckSheet;
