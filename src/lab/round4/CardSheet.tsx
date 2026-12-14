import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import Menu from '../../components/cards/Menu';
import type { Card, Deck } from './data';
import { DeckLabel, PinToggle } from './parts';
import { Sheet } from './Sheet';
import { color, type Origin } from './util';

const saved = (when: string) => (when === 'Now' ? 'just now' : /^[0-9]+[hd]$/.test(when) ? `${when} ago` : when);

/**
 * An open card. Its address is the other place a link is a raw hyperlink:
 * royal blue, underlined, purple once visited.
 */
export function CardSheet({
  card,
  origin,
  decks,
  pinned,
  pin,
  change,
  say,
  toast,
  close,
}: {
  card: Card;
  origin?: Origin;
  decks: Deck[];
  pinned: boolean;
  pin: () => void;
  change: (index: number) => void;
  say: (text: string) => void;
  toast: ReactNode;
  close: () => void;
}) {
  const [visited, setVisited] = useState(false);
  const member = decks.filter((deck) => deck.ids.includes(card.id));
  return (
    <Sheet title={card.title} caption={`Saved ${saved(card.when)}`} origin={origin} close={close} toast={toast} actions={<PinToggle on={pinned} onClick={pin} hint />}>
      {card.art && <img className="r4-hero" src={card.art.image} style={{ aspectRatio: card.art.ratio }} alt="" draggable={false} />}
      <h1>{card.title}</h1>
      {card.url && (
        <a
          href={card.url}
          className={`r4-url${visited ? ' visited' : ''}`}
          onClick={(e) => {
            e.preventDefault();
            setVisited(true);
            say('An example link: nothing opens in the lab');
          }}
        >
          {card.favicon && <img alt="" src={card.favicon} draggable={false} />}
          <span>{card.url.replace(/^https?:\/\//, '')}</span>
          <ArrowUpRight />
        </a>
      )}
      {card.note && <p className="r4-note">{card.note}</p>}
      {card.url && (
        <section className="r4-members">
          <div className="r4-row">
            <h2>Decks</h2>
            <Menu
              label="Add to deck"
              entries={decks.map((deck, i) => ({
                id: deck.name,
                label: deck.name,
                color: color(deck),
                checked: deck.ids.includes(card.id),
                onSelect: () => change(i),
              }))}
              trigger={(props) => (
                <button type="button" {...props} className="r4-btn is-primary">
                  <Plus />
                  Add to deck
                </button>
              )}
            />
          </div>
          <div className="r4-row">{member.length ? member.map((deck) => <DeckLabel key={deck.name} deck={deck} />) : <span className="r4-quiet">Not in a deck yet.</span>}</div>
        </section>
      )}
    </Sheet>
  );
}
