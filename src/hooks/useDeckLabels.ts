import { useMemo } from 'react';
import { useDeckData } from './useDecks';
import { NEUTRAL_DECK_COLOR, useDeckColor } from './useDeckColor';
import type { CardLabel } from '../components/cards/LabelStrip';

const LOOSE: CardLabel = { name: null, color: null, extra: 0 };

/**
 * What each memory card's label strip says on Everything: an item key
 * (`link:<id>`, `note:<id>`, `task:<id>`) → the first deck that shows it
 * (name and colour) plus how many more do. A card in no deck gets no words (the strip stays).
 * Decks are worked out once by the shared index (rule matches + added −
 * hidden), so the label agrees with the deck page and the “In a deck” chip.
 */
export const useDeckLabels = () => {
  const { decks, index } = useDeckData();
  const colorOf = useDeckColor();
  const deckById = useMemo(() => new Map(decks.map((deck) => [deck.id, deck])), [decks]);

  // One label object per key per render of the data, so memoized cards stay put
  const labelFor = useMemo(() => {
    const cache = new Map<string, CardLabel>();
    return (key: string): CardLabel => {
      const cached = cache.get(key);
      if (cached) return cached;
      const ids = index.decksOf(key).filter((id) => deckById.has(id));
      let label = LOOSE;
      if (ids.length) {
        const first = deckById.get(ids[0])!;
        const color = colorOf(first);
        label = { name: first.name, color: color === NEUTRAL_DECK_COLOR ? null : color, extra: ids.length - 1 };
      }
      cache.set(key, label);
      return label;
    };
  }, [colorOf, deckById, index]);

  return { labelFor };
};
