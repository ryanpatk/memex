import { useRef } from 'react';
import { ChevronUp, Link2, Plus, Share2, X } from 'lucide-react';
import type { Card, Deck } from './data';
import { DeckLabel, Kbd } from './parts';
import { OpenTabs } from './Share';
import { count, focusSoon, middleOf, tint, type Origin } from './util';

/**
 * The deck being built. Beside the grid on a desktop; on a phone a tray that
 * rests on the Cards field with only its header showing, and opens over the
 * lower half. Shut, its list is inert: nothing hidden can take focus or a tap.
 */
export function DeckPane({
  deck,
  cards,
  expanded,
  setExpanded,
  narrow,
  open,
  remove,
  share,
  close,
}: {
  deck: Deck;
  cards: Card[];
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
  /** Narrow enough that the pane is a tray. */
  narrow: boolean;
  open: (card: Card, origin: Origin) => void;
  remove: (card: Card) => void;
  share: () => void;
  close: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const lid = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  // Removing a row takes the button you pressed with it: hand focus to the row that moves up, or the last one left
  const take = (card: Card, index: number) => {
    remove(card);
    focusSoon(() => {
      const rows = list.current?.querySelectorAll<HTMLElement>('li > .r4-btn');
      return rows?.[Math.min(index, rows.length - 1)] ?? closer.current;
    });
  };
  return (
    <aside
      className="r4-pane"
      style={tint(deck)}
      data-expanded={expanded}
      aria-label={`Deck: ${deck.name}`}
      onKeyDown={(e) => {
        // Esc shuts an open tray first, and focus stays on its lid
        if (e.key !== 'Escape' || !narrow || !expanded) return;
        e.preventDefault();
        setExpanded(false);
        lid.current?.focus();
      }}
    >
      <div className="r4-row r4-pane-head">
        <h2>
          <DeckLabel deck={deck} />
        </h2>
        <span>{count(cards.length)}</span>
        <button ref={lid} type="button" className="r4-btn is-icon r4-expand" aria-label="Cards in this deck" aria-expanded={expanded} aria-controls="r4-tray" onClick={() => setExpanded(!expanded)}>
          <ChevronUp />
        </button>
        <button ref={closer} type="button" className="r4-btn is-icon" aria-label="Close builder" onClick={close}>
          <X />
        </button>
      </div>
      <div className="r4-tray" id="r4-tray" inert={narrow && !expanded}>
        <div className="r4-row r4-tray-bar">
          <span className="r4-badge">Hand-picked</span>
          <OpenTabs items={cards} main />
          <button type="button" className="r4-btn is-soft" onClick={share} disabled={!cards.length}>
            <Share2 />
            Share
          </button>
        </div>
        {cards.length ? (
          <ol ref={list}>
            {cards.map((card, i) => (
              <li key={card.id}>
                <span>{i + 1}</span>
                <button type="button" className="r4-member" onClick={(e) => open(card, middleOf(e.currentTarget))}>
                  {card.art ? (
                    <img alt="" draggable={false} src={card.art.image} />
                  ) : (
                    <i>
                      <Link2 />
                    </i>
                  )}
                  <span>
                    <span>{card.title}</span>
                    {card.site && <small translate="no">{card.site}</small>}
                  </span>
                </button>
                <button type="button" className="r4-btn is-icon" aria-label={`Remove ${card.title}`} onClick={() => take(card, i)}>
                  <X />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="r4-tray-empty">
            <Plus aria-hidden="true" />
            No cards yet. Press + on a card to add it here.
          </p>
        )}
        <footer>
          <Kbd>/</Kbd> Search <Kbd>Esc</Kbd> Close
        </footer>
      </div>
    </aside>
  );
}
