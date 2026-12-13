import { useCallback } from 'react';
import type { Deck } from '@memex/core';
import { useSpaceColors } from './useSpaceColors';

/** The neutral a deck with no colour of its own (and no space behind it) wears. */
export const NEUTRAL_DECK_COLOR = 'var(--mc-line)';

/**
 * A deck's colour: its own (`decks.color`), else the colour of the space it
 * has as home or was made from, else neutral. It goes on the label strip,
 * dots and fills; never on an edge or a band (AGENTS.md).
 */
export const useDeckColor = () => {
  const spaceColors = useSpaceColors();
  return useCallback(
    (deck: Pick<Deck, 'color' | 'space_id'>): string => deck.color || (deck.space_id && spaceColors.get(deck.space_id)) || NEUTRAL_DECK_COLOR,
    [spaceColors],
  );
};
