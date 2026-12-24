import { parseItemKey, type Deck, type LinkWithTag } from '@memex/core';

/**
 * What the Staging Tray does with what's staged, apart from the page: pure
 * over the writes it's given (data/writes.ts in the app), so it's tested
 * without a store or a network.
 */

/** The staged links, in tray order, that can go in a deck (loaded, and not still being saved). */
export const stagedDeckLinks = (keys: readonly string[], linkById: ReadonlyMap<string, LinkWithTag>): LinkWithTag[] =>
  keys.flatMap((key) => {
    const { type, id } = parseItemKey(key);
    if (type !== 'link' || id.startsWith('temp-')) return [];
    const link = linkById.get(id);
    return link ? [link] : [];
  });

export interface DeckWrites {
  createDeck: (input: { name: string; color?: string | null }) => Deck;
  addToDeck: (deckId: string, linkIds: readonly string[]) => string[];
}

/** The name a new deck gets: what was typed (trimmed, at most 80 characters), else the suggestion. */
export const stagedDeckName = (typed: string, suggested: string): string => (typed.trim() || suggested.trim() || 'New deck').slice(0, 80);

/**
 * Save as new deck: one deck, named and coloured, holding the staged links in
 * tray order. Nothing is made when no link is staged.
 */
export const saveStagedAsDeck = (
  input: { links: readonly LinkWithTag[]; name: string; suggested: string; color: string | null },
  writes: DeckWrites,
): { deck: Deck; added: string[] } | null => {
  if (input.links.length === 0) return null;
  const deck = writes.createDeck({ name: stagedDeckName(input.name, input.suggested), color: input.color });
  const added = writes.addToDeck(deck.id, input.links.map((link) => link.id));
  return { deck, added };
};

/**
 * Add to a deck that exists: only the links it doesn't show already
 * (`has`), after its last card. Returns what went in.
 */
export const addStagedToDeck = (
  deckId: string,
  links: readonly LinkWithTag[],
  has: (linkId: string) => boolean,
  writes: Pick<DeckWrites, 'addToDeck'>,
): string[] => {
  const fresh = links.map((link) => link.id).filter((id) => !has(id));
  return fresh.length ? writes.addToDeck(deckId, fresh) : [];
};
