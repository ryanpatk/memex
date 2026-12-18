import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import { deckFollows, decksByRecent, foldText, searchWords, type Deck, type QueryNames } from '@memex/core';
import { SHOW_PARAM, deckPath } from '../../constants/modules';
import { useDeckData } from '../../hooks/useDecks';
import { useDeckColor } from '../../hooks/useDeckColor';
import { useProfiles } from '../../hooks/useProfiles';
import { useStableList } from '../../hooks/useStableKeyedList';
import { addToDeck, createDeck } from '../../data/writes';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import DeckItem from './DeckItem';

interface DeckStripProps {
  /** The deck whose page this is, marked in the strip. */
  currentId?: string | null;
  flash: (message: string, action?: ToastAction | ToastAction[]) => void;
  /** Hide the strip (the top bar's Decks toggle does the same). */
  onClose: () => void;
  /** Decks deleted a moment ago, still in their Undo window: not shown. */
  hidden?: ReadonlySet<string>;
}

/**
 * The deck strip (design/hypergarden/README.md → One layout): every deck in
 * one row across the top of the canvas, the ones opened last first, with a
 * filter and + New deck. It is how Decks lives inside Everything now that the
 * Decks page is gone: shown by `?show=decks`, on Everything and on a deck's
 * page, and it snaps in and settles like e-ink (eink.css). A deck is a drop
 * target for dragged cards, as it was in the list.
 */
const DeckStrip = ({ currentId, flash, onClose, hidden }: DeckStripProps) => {
  const navigate = useNavigate();
  const { data: spaces } = useProfiles();
  const { decks, countOf, linksOf, isPending } = useDeckData();
  const colorOf = useDeckColor();
  const [filter, setFilter] = useState('');

  const names = useMemo<QueryNames>(
    () => ({
      deck: (value) => decks.find((deck) => deck.id === value)?.name,
      space: (id) => (spaces ?? []).find((space) => space.id === id)?.name,
    }),
    [decks, spaces],
  );

  // The order is taken when the decks change, not on every open, so the row never jumps under the pointer
  const orderKey = decks.map((deck) => deck.id).join(' ');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recent = useMemo(() => decksByRecent(decks), [orderKey]);
  const rawListed = useMemo(() => {
    const words = searchWords(filter);
    const byId = new Map(decks.map((deck) => [deck.id, deck]));
    return recent
      .flatMap((deck) => byId.get(deck.id) ?? [])
      .filter((deck) => !hidden?.has(deck.id) && words.every((word) => foldText(deck.name).includes(word)));
  }, [decks, filter, hidden, recent]);
  const listed = useStableList(rawListed);

  const hrefFor = useCallback((deck: Deck) => `${deckPath(deck.id)}?${SHOW_PARAM}=decks`, []);

  const addCards = useCallback(
    (deck: Deck, linkIds: string[]) => {
      if (!linkIds.length) {
        flash('Only links go in a deck.');
        return;
      }
      const added = addToDeck(deck.id, linkIds);
      if (added.length) cue('move');
      flash(added.length ? `Added ${added.length} to “${deck.name}”.` : 'Already in that deck.');
    },
    [flash],
  );

  const newDeck = () => {
    const deck = createDeck({ name: 'New deck' });
    cue('confirm');
    navigate(hrefFor(deck), { state: { rename: true } });
  };

  const total = hidden ? decks.filter((deck) => !hidden.has(deck.id)).length : decks.length;

  return (
    <section className="hg-deck-strip hg-eink hg-eink-dither" aria-labelledby="hg-deck-strip-title">
      <div className="hg-strip-head">
        <h2 id="hg-deck-strip-title" className="hg-strip-title">
          Decks
          {!isPending && <span className="hg-strip-count">{total}</span>}
        </h2>
        {total > 1 && (
          <form className="mc-field hg-strip-filter" role="search" onSubmit={(event) => event.preventDefault()}>
            <span className="mc-field-glyph" aria-hidden="true">
              <Search />
            </span>
            <label className="mc-sr-only" htmlFor="hg-deck-filter">
              Filter decks by name
            </label>
            <input
              id="hg-deck-filter"
              type="text"
              name="deck-filter"
              autoComplete="off"
              spellCheck={false}
              placeholder="Filter decks…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && filter) {
                  event.stopPropagation();
                  setFilter('');
                }
              }}
            />
          </form>
        )}
        <button type="button" className="mc-btn is-small hg-strip-new" onClick={newDeck}>
          <Plus aria-hidden="true" /> New deck
        </button>
        <button type="button" className="mc-rb hg-strip-close" aria-label="Hide decks" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      {isPending ? (
        <ul className="mc-deck-items hg-strip-items" aria-busy="true" aria-label="Loading decks">
          {[0, 1, 2, 3].map((i) => (
            <li key={i} className="mc-deck-item is-loading">
              <span className="mc-sk" />
            </li>
          ))}
        </ul>
      ) : listed.length === 0 ? (
        <p className="mc-body hg-strip-none">
          {filter ? `No deck is called “${filter}”.` : 'No decks yet. Search, then press S to keep what you found as a deck.'}
        </p>
      ) : (
        <ul className="mc-deck-items hg-strip-items" aria-label="Decks, opened last first">
          {listed.map((deck) => (
            <DeckItem
              key={deck.id}
              deck={deck}
              count={countOf(deck.id)}
              links={linksOf(deck.id)}
              follows={deckFollows(deck, names)}
              color={colorOf(deck)}
              current={deck.id === currentId}
              href={hrefFor(deck)}
              onAdd={addCards}
            />
          ))}
        </ul>
      )}
    </section>
  );
};

export default DeckStrip;
