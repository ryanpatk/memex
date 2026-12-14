import { useMemo, useRef } from 'react';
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
  // Reuse the previous label object across index rebuilds when its fields are
  // unchanged so memoized cards skip re-rendering when another card is saved.
  const stableRef = useRef(new Map<string, CardLabel>());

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
        const nextColor = color === NEUTRAL_DECK_COLOR ? null : color;
        const extra = ids.length - 1;
        const prev = stableRef.current.get(key);
        label =
          prev && prev.name === first.name && prev.color === nextColor && prev.extra === extra
            ? prev
            : { name: first.name, color: nextColor, extra };
      }
      stableRef.current.set(key, label);
      cache.set(key, label);
      return label;
    };
  }, [colorOf, deckById, index]);

  return { labelFor };
};
