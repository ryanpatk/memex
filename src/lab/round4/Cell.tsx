import { useRef } from 'react';
import { Link2, StickyNote } from 'lucide-react';
import MemoryCard from '../../components/cards/MemoryCard';
import type { Card, Deck } from './data';
import { AddButton } from './parts';
import { color, middleOf, type Origin } from './util';

/**
 * One card in the grid. Its name says what its look says: pinned, and which
 * decks hold it. While a deck is being built it also carries the add button.
 */
export function CardCell({
  card,
  labels,
  pinned,
  fresh,
  adding,
  open,
}: {
  card: Card;
  /** The decks that hold this card; the first is the one its strip shows. */
  labels: Deck[];
  pinned: boolean;
  fresh: boolean;
  adding?: { deck: Deck; on: boolean; toggle: () => void };
  open: (origin: Origin) => void;
}) {
  const cell = useRef<HTMLDivElement>(null);
  const first = adding?.on ? adding.deck : labels[0];
  // One text run keeps the suffix from moving independently when the deck changes.
  const strip = first && labels.length > 1 ? `${first.name} +${labels.length - 1}` : first?.name;
  const said = [card.title, pinned && 'pinned', labels.length > 0 && `in ${labels.map((deck) => deck.name).join(', ')}`].filter(Boolean).join(', ');
  return (
    <div ref={cell} className="r4-cell" data-new={fresh || undefined}>
      <MemoryCard
        kind={card.art ? 'picture' : card.url ? 'link' : 'jot'}
        title={card.title}
        label={{ name: strip ?? null, color: first ? color(first) : null, extra: 0 }}
        meta={card.when}
        ariaLabel={said}
        pinned={pinned}
        onActivate={() => open(middleOf(cell.current!))}
        top={
          <>
            {card.art && <img className="mc-card-pic is-loaded" alt="" draggable={false} src={card.art.image} style={{ aspectRatio: card.art.ratio }} />}
            <span className="r4-source">
              {card.favicon ? <img alt="" draggable={false} src={card.favicon} /> : card.url ? <Link2 /> : <StickyNote />}
              <span translate="no">{card.site ?? (card.url ? 'Link' : 'Jot')}</span>
            </span>
          </>
        }
      />
      {adding && <AddButton on={adding.on} label={`${card.title} in ${adding.deck.name}`} onClick={adding.toggle} />}
    </div>
  );
}
