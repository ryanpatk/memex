import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { isEmptyQuery, normalizeDeckName, type LinkWithTag, type SearchQuery } from '@memex/core';
import { addToDeck, createDeck, deleteDeck, markDeckOpened } from '../../data/writes';
import { deckPath } from '../../constants/modules';
import { openAll } from '../../utils/openAll';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import { Switch } from '../cards/Controls';
import PopSheet from '../cards/PopSheet';

/*
 * Save as deck (the S key; docs/decks.md → Making one). From a search it
 * makes a deck that follows the search (the switch turns that off: a fixed
 * set of what's shown now). From a selection it makes a hand-picked deck of
 * the links chosen. You stay where you were; the toast offers Open, Open
 * tabs and Undo, which removes only the deck it made.
 */

const numberFormat = new Intl.NumberFormat();

interface SaveAsDeckProps {
  open: boolean;
  onClose: () => void;
  anchor: HTMLElement | null;
  /** `search`: the search and chips as they are. `selection`: the cards picked. */
  mode: 'search' | 'selection';
  query: SearchQuery;
  /** How many cards that is: what the search shows, or how many are selected. */
  count: number;
  /** The links among them, in order: a fixed set is made of these. */
  links: LinkWithTag[];
  suggestedName: string;
  flash: (message: string, action?: ToastAction | ToastAction[]) => void;
  dismiss: () => void;
  /** After a deck was made from a selection. */
  onMade?: () => void;
}

const SaveAsDeck = ({ open, onClose, anchor, mode, query, count, links, suggestedName, flash, dismiss, onMade }: SaveAsDeckProps) => {
  const navigate = useNavigate();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(suggestedName);
  const canFollow = mode === 'search' && !isEmptyQuery(query);
  const [follow, setFollow] = useState(canFollow);

  useEffect(() => {
    if (!open) return;
    setName(suggestedName);
    setFollow(canFollow);
    requestAnimationFrame(() => nameRef.current?.select());
    // Only when it opens: typing a name must not be undone by the search settling
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const make = () => {
    const deckName = normalizeDeckName(name) || 'New deck';
    const following = canFollow && follow;
    const deck = createDeck({ name: deckName, query: following ? query : null });
    if (!following) addToDeck(deck.id, links.map((link) => link.id));
    const shown = following ? count : links.length;
    cue('confirm');
    onClose();
    onMade?.();
    flash(`Deck “${deck.name}” made · ${numberFormat.format(shown)}`, [
      { label: 'Open', onClick: () => navigate(deckPath(deck.id)) },
      ...(links.length
        ? [{ label: 'Open tabs', onClick: () => openAll(links, { name: deck.name, say: flash, onOpened: () => markDeckOpened(deck.id) }) }]
        : []),
      {
        label: 'Undo',
        onClick: () => {
          deleteDeck(deck.id);
          cue('confirm');
          dismiss();
        },
      },
    ]);
  };

  const fixed = mode === 'selection' ? links.length : links.length;
  return (
    <PopSheet open={open} onClose={onClose} anchor={anchor} title="Save as deck" initialFocus={nameRef} className="mc-save-deck">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          make();
        }}
      >
        <label className="mc-flab" htmlFor="mc-save-deck-name">
          Name
        </label>
        <input
          ref={nameRef}
          id="mc-save-deck-name"
          name="deck-name"
          className="mc-inp"
          autoComplete="off"
          maxLength={80}
          placeholder="New deck…"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="mc-save-deck-follow">
          <Switch checked={canFollow && follow} onChange={setFollow} label="Keep following this search" disabled={!canFollow} />
          <span className="mc-save-deck-follow-text">
            <span>Keep following this search</span>
            <span className="mc-lab">
              {canFollow && follow
                ? `New matches join it. Off = a fixed set of these ${numberFormat.format(fixed)}.`
                : mode === 'selection'
                  ? `A fixed set of the ${numberFormat.format(fixed)} link${fixed === 1 ? '' : 's'} selected.`
                  : `A fixed set of these ${numberFormat.format(fixed)} link${fixed === 1 ? '' : 's'}.`}
            </span>
          </span>
        </div>
        <div className="mc-save-deck-foot">
          <button type="button" className="mc-btn is-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="mc-btn is-primary">
            Make deck <kbd className="mc-kb" aria-hidden="true">↵</kbd>
          </button>
        </div>
      </form>
    </PopSheet>
  );
};

export default SaveAsDeck;
