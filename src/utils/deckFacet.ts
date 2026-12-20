import type { SearchQuery } from '@memex/core';
import type { MenuEntry } from '../components/cards/Menu';

/** A deck as the Decks facet lists it. */
export interface DeckFacetItem {
  id: string;
  name: string;
  color: string;
}

const toggle = (list: readonly string[], value: string) => (list.includes(value) ? list.filter((one) => one !== value) : [...list, value]);

/**
 * The Decks facet's menu under Everything's search bar (EverythingBar): In
 * any deck (`in:deck`), No deck (`in:loose`, what the Loose chip was), then
 * each deck (`deck:`). No deck drops any picked deck, and picking a deck
 * drops In any deck and No deck, so the menu never asks for nothing.
 */
export const deckFacetEntries = (
  query: SearchQuery,
  decks: readonly DeckFacetItem[],
  onQuery: (next: SearchQuery) => void,
): MenuEntry[] => [
  {
    id: 'any',
    label: 'In any deck',
    checked: query.in === 'deck',
    onSelect: () => onQuery({ ...query, in: query.in === 'deck' ? null : 'deck' }),
  },
  {
    id: 'none',
    label: 'No deck',
    checked: query.in === 'loose',
    onSelect: () => onQuery({ ...query, in: query.in === 'loose' ? null : 'loose', decks: query.in === 'loose' ? query.decks : [] }),
  },
  ...(decks.length ? [{ kind: 'separator', id: 'sep' } as const] : []),
  ...decks.map(
    (deck): MenuEntry => ({
      id: deck.id,
      label: deck.name,
      color: deck.color,
      checked: query.decks.includes(deck.id),
      onSelect: () => onQuery({ ...query, in: null, decks: toggle(query.decks, deck.id) }),
    }),
  ),
];

/** Whether the Decks facet shows as on: any of its choices is picked. */
export const deckFacetOn = (query: SearchQuery) => query.in !== null || query.decks.length > 0;
