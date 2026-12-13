import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { deckFollows, decksByRecent, foldText, itemKey, normalizeDeckName, searchWords } from '@memex/core';
import { useDeckData } from '../../hooks/useDecks';
import { useDeckColor } from '../../hooks/useDeckColor';
import { addToDeck, createDeck, deleteDeck, removeFromDeck } from '../../data/writes';
import { cue } from '../../utils/sound';
import type { ToastAction } from '../../hooks/useFeedbackToast';
import PopSheet from '../cards/PopSheet';

/*
 * Add to deck (the A key; docs/decks.md → Adding). Type to filter, the decks
 * opened last come first, Enter picks the first, and Create “<what you
 * typed>” makes a new one. Adding puts the links in by hand, after the
 * deck's last card; one the deck already shows stays as it is. Every add
 * toasts with Undo, which takes back out only what it put in.
 */

interface DeckPickerProps {
  open: boolean;
  onClose: () => void;
  anchor: HTMLElement | null;
  linkIds: string[];
  flash: (message: string, action?: ToastAction | ToastAction[]) => void;
  dismiss: () => void;
  onAdded?: () => void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const DeckPicker = ({ open, onClose, anchor, linkIds, flash, dismiss, onAdded }: DeckPickerProps) => {
  const { decks, index, countOf } = useDeckData();
  const colorOf = useDeckColor();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);

  useEffect(() => {
    if (open) {
      setText('');
      setAt(0);
    }
  }, [open]);

  const recent = useMemo(() => decksByRecent(decks), [decks]);
  const typed = normalizeDeckName(text);
  const shown = useMemo(() => {
    const words = searchWords(typed ?? '');
    return words.length ? recent.filter((deck) => words.every((word) => foldText(deck.name).includes(word))) : recent;
  }, [recent, typed]);
  const exact = typed ? shown.some((deck) => deck.name.toLowerCase() === typed.toLowerCase()) : true;
  const rows = shown.length + (typed && !exact ? 1 : 0);
  const active = Math.min(at, Math.max(0, rows - 1));

  const addTo = (deckId: string, deckName: string) => {
    // What the deck shows already (a rule match, or added before) stays as it is
    const fresh = linkIds.filter((id) => !index.deckHas(deckId, itemKey('link', id)));
    const added = addToDeck(deckId, fresh);
    onClose();
    onAdded?.();
    if (!added.length) {
      flash(linkIds.length === 1 ? `Already in “${deckName}”.` : `Those are already in “${deckName}”.`);
      return;
    }
    cue('move');
    flash(`Added ${plural(added.length, 'link')} to “${deckName}”.`, {
      label: 'Undo',
      onClick: () => {
        removeFromDeck(deckId, added);
        cue('confirm');
        dismiss();
      },
    });
  };

  const create = () => {
    if (!typed) return;
    const deck = createDeck({ name: typed });
    const added = addToDeck(deck.id, linkIds);
    cue('confirm');
    onClose();
    onAdded?.();
    flash(`Deck “${deck.name}” made · ${added.length}`, {
      label: 'Undo',
      onClick: () => {
        deleteDeck(deck.id);
        cue('confirm');
        dismiss();
      },
    });
  };

  const pick = (row: number) => {
    const deck = shown[row];
    if (deck) addTo(deck.id, deck.name);
    else if (typed && !exact) create();
  };

  const n = linkIds.length;
  return (
    <PopSheet open={open} onClose={onClose} anchor={anchor} title={n === 1 ? 'Add to deck' : `Add ${plural(n, 'link')} to a deck`} initialFocus={inputRef} className="mc-deck-picker">
      {n === 0 ? (
        <p className="mc-lab">Only links go in a deck. Pick some link cards first.</p>
      ) : (
        <>
          <label className="mc-sr-only" htmlFor="mc-deck-picker-field">
            Find or name a deck
          </label>
          <input
            ref={inputRef}
            id="mc-deck-picker-field"
            name="deck-filter"
            className="mc-inp"
            autoComplete="off"
            maxLength={80}
            placeholder="Find or name a deck…"
            value={text}
            role="combobox"
            aria-expanded="true"
            aria-controls="mc-deck-picker-list"
            aria-activedescendant={rows ? `mc-deck-picker-row-${active}` : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setAt(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setAt(Math.min(rows - 1, active + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setAt(Math.max(0, active - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                pick(active);
              }
            }}
          />
          <ul id="mc-deck-picker-list" className="mc-deck-pick" role="listbox" aria-label="Decks">
            {shown.map((deck, row) => {
              const follows = deckFollows(deck);
              return (
                <li key={deck.id} id={`mc-deck-picker-row-${row}`} role="option" aria-selected={row === active}>
                  <button type="button" tabIndex={-1} className={`mc-deck-pick-btn${row === active ? ' is-active' : ''}`} onClick={() => addTo(deck.id, deck.name)} onMouseMove={() => setAt(row)}>
                    <span className="mc-deck-pick-dot" style={{ background: colorOf(deck) }} aria-hidden="true" />
                    <span className="mc-deck-pick-name">{deck.name}</span>
                    <span className="mc-lab">
                      {plural(countOf(deck.id), 'card')}
                      {follows ? ' · follows a search' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
            {typed && !exact && (
              <li id={`mc-deck-picker-row-${shown.length}`} role="option" aria-selected={active === shown.length}>
                <button type="button" tabIndex={-1} className={`mc-deck-pick-btn${active === shown.length ? ' is-active' : ''}`} onClick={create} onMouseMove={() => setAt(shown.length)}>
                  <span className="mc-deck-pick-dot is-new" aria-hidden="true">
                    <Plus />
                  </span>
                  <span className="mc-deck-pick-name">Create “{typed}”</span>
                </button>
              </li>
            )}
            {rows === 0 && <li className="mc-lab mc-deck-pick-none">No decks yet. Type a name to make one.</li>}
          </ul>
        </>
      )}
    </PopSheet>
  );
};

export default DeckPicker;
