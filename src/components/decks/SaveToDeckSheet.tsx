import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { normalizeDeckName, type Profile } from '@memex/core';
import { useDeckData } from '../../hooks/useDecks';
import { addToDeck, createDeck, removeFromDeck } from '../../data/writes';
import { IN_A_DECK_PATH } from '../../constants/modules';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import Sheet from '../cards/Sheet';

/*
 * Save as deck… (the selection bar) and Add to deck… (an open card's •••):
 * the chosen links into a new deck, or after the last link of one you have.
 * Links can come from any space; a link already in a deck stays where it is.
 * Every save toasts with Undo, which takes back out only what it added.
 */

interface SaveToDeckSheetProps {
  open: boolean;
  onClose: () => void;
  linkIds: string[];
  /** The space Cards shows: a new deck's home. */
  spaceId: string | null;
  spaces: Profile[];
  /** A name for a new deck (the space's, the view's). */
  suggestedName: string;
  flash: (message: string, action?: ToastAction) => void;
  dismiss: () => void;
  /** “Add to deck…” for one card reads differently from a selection. */
  title?: string;
}

const SaveToDeckSheet = ({ open, onClose, linkIds, spaceId, spaces, suggestedName, flash, dismiss, title }: SaveToDeckSheetProps) => {
  const { decks, countOf } = useDeckData();
  const [name, setName] = useState(suggestedName);
  const nameRef = useRef<HTMLInputElement>(null);
  const n = linkIds.length;
  const home = spaceId ? spaces.find((space) => space.id === spaceId) : undefined;

  useEffect(() => {
    if (open) setName(suggestedName);
  }, [open, suggestedName]);

  const undoable = (deckId: string, deckName: string, added: string[], isNew: boolean) => {
    flash(
      added.length ? `${isNew ? 'Made' : 'Added to'} “${deckName}”${isNew ? ` with ${added.length} link${added.length === 1 ? '' : 's'}` : `: ${added.length} link${added.length === 1 ? '' : 's'}`}.` : `Those are in “${deckName}” already.`,
      added.length
        ? {
            label: 'Undo',
            onClick: () => {
              removeFromDeck(deckId, added);
              cue('confirm');
              dismiss();
            },
          }
        : undefined,
    );
  };

  const saveNew = () => {
    const deckName = normalizeDeckName(name);
    if (!deckName) return nameRef.current?.focus();
    const deck = createDeck({ name: deckName, space_id: spaceId });
    const added = addToDeck(deck.id, linkIds);
    cue('confirm');
    onClose();
    undoable(deck.id, deck.name, added, true);
  };

  const saveTo = (deckId: string, deckName: string) => {
    const added = addToDeck(deckId, linkIds);
    if (added.length) cue('move');
    onClose();
    undoable(deckId, deckName, added, false);
  };

  return (
    <Sheet open={open} onClose={onClose} title={title ?? `Save ${n} link${n === 1 ? '' : 's'} as a deck`} titleSize="h2" width={640} initialFocus={nameRef}>
      {n === 0 ? (
        <p className="mc-body mc-sheet-lede">Only links go in a deck. Pick some link cards first.</p>
      ) : (
        <>
          <form
            className="mc-deck-new-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              saveNew();
            }}
          >
            <label className="mc-flab" htmlFor="mc-new-deck-name">
              New deck{home ? ` in ${home.name}` : ''}
            </label>
            <div className="mc-deck-new-row">
              <input
                ref={nameRef}
                id="mc-new-deck-name"
                name="deck-name"
                className="mc-inp"
                autoComplete="off"
                maxLength={80}
                placeholder="Morning tabs…"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit" className="mc-btn is-primary">
                Save deck
              </button>
            </div>
          </form>
          {decks.length > 0 && (
            <>
              <p className="mc-sec mc-view-sec">Or add to a deck</p>
              <ul className="mc-deck-pick" role="list">
                {decks.map((deck) => (
                  <li key={deck.id}>
                    <button type="button" className="mc-deck-pick-btn" onClick={() => saveTo(deck.id, deck.name)}>
                      <span className="mc-deck-pick-name">{deck.name}</span>
                      <span className="mc-lab">
                        {countOf(deck.id)} link{(countOf(deck.id)) === 1 ? '' : 's'}
                        {deck.space_id ? ` · ${spaces.find((s) => s.id === deck.space_id)?.name ?? ''}` : ' · across spaces'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mc-lab mc-deck-pick-foot">
            See every card in a deck with the <Link to={IN_A_DECK_PATH}>In a deck</Link> filter in Everything.
          </p>
        </>
      )}
    </Sheet>
  );
};

export default SaveToDeckSheet;
