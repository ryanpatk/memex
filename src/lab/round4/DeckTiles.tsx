import { Plus } from 'lucide-react';
import type { Card, Deck } from './data';
import { count, tint } from './util';

/**
 * Deck covers: up to three of the deck's own pictures, fanned, over its name,
 * with the count on the deck's colour. An empty deck shows the slot its first
 * card will fill. A cover is one button: the whole of it opens the deck.
 */
export function DeckTiles({ decks, contents, build }: { decks: Deck[]; contents: (deck: Deck) => Card[]; build: (index: number) => void }) {
  return (
    <section className="r4-tiles">
      <div className="r4-row r4-tiles-head">
        <h1>Decks</h1>
        <span>{count(decks.length, 'deck')}</span>
      </div>
      <div className="r4-tiles-grid">
        {decks.map((deck, i) => {
          const prints = contents(deck)
            .filter((card) => card.art)
            .slice(0, 3);
          const held = deck.ids.length;
          return (
            <button key={deck.name} type="button" className="r4-cover" style={tint(deck)} onClick={() => build(i)} aria-label={`${deck.name}, ${held ? count(held) : 'empty'}`}>
              <span className="r4-fan">
                {prints.length ? (
                  prints.map((card) => <img key={card.id} src={card.art!.image} alt="" draggable={false} />)
                ) : (
                  <i>
                    <Plus />
                  </i>
                )}
              </span>
              <strong translate="no">{deck.name}</strong>
              <span className="r4-row r4-strip">
                <span>{held ? count(held) : 'Empty'}</span>
                {!held && <span>Add cards</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
