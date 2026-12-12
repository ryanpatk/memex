import {
  appendToDeck,
  deckRows,
  getUrlTitle,
  linkUrlKey,
  nextDeckPosition,
  planImport,
  WEB_IMPORT_CLIENT,
  type Deck,
  type DeckLink,
  type ImportPlan,
  type LinkWithTag,
  type ParsedBookmarks,
} from '@memex/core';
import { repository } from './repository';
import { queryClient } from './queryClient';
import { CACHE_KEYS, rowsNow } from './changes';

/*
 * Importing bookmarks (docs/import.md). The one write in the app that does
 * NOT go through the change log: an import is thousands of rows, and the log
 * sends one change at a time and keeps each in localStorage. It's sent in
 * batches instead, online only, with its progress on screen. Every row
 * carries its own id and decks are found by name, so running an import again
 * after it was cut short saves nothing twice.
 */

const BATCH = 200;

/** What an import of this file would do, against what's saved now. */
export const planBookmarkImport = (parsed: ParsedBookmarks): ImportPlan =>
  planImport(parsed, new Set((rowsNow<LinkWithTag>('links') ?? []).map(linkUrlKey)));

export interface ImportProgress {
  /** Links saved so far. */
  saved: number;
  /** Links to save. */
  total: number;
}

export interface ImportResult {
  links: number;
  /** Decks made, and decks that were there and gained links. */
  decksMade: number;
  decksFilled: number;
}

/**
 * Save the plan's links, then (when asked) a deck per folder. Throws what the
 * server said if a batch fails; what was saved before it stays saved.
 */
export const runBookmarkImport = async (
  plan: ImportPlan,
  { makeDecks, onProgress }: { makeDecks: boolean; onProgress?: (progress: ImportProgress) => void },
): Promise<ImportResult> => {
  const existing = rowsNow<LinkWithTag>('links') ?? [];
  /** Page key → link id, for the links saved already and the ones about to be. */
  const idOf = new Map(existing.map((link) => [linkUrlKey(link), link.id]));
  const top = existing.reduce((min, link) => Math.min(min, link.order_index ?? min), 1);
  const now = new Date().toISOString();

  // The file's first link ends up first in the manual order
  const rows = plan.links.map(({ bookmark, key }, index) => {
    const id = crypto.randomUUID();
    idOf.set(key, id);
    return {
      id,
      url: bookmark.url,
      title: bookmark.title ?? getUrlTitle(bookmark.url),
      ...(bookmark.description ? { description: bookmark.description } : {}),
      created_at: bookmark.addedAt ?? now,
      captured_by: 'app',
      captured_client: WEB_IMPORT_CLIENT,
      url_key: key,
      order_index: top - plan.links.length + index,
    };
  });

  try {
    for (let at = 0; at < rows.length; at += BATCH) {
      await repository.links.createMany(rows.slice(at, at + BATCH));
      onProgress?.({ saved: Math.min(rows.length, at + BATCH), total: rows.length });
    }

    let decksMade = 0;
    let decksFilled = 0;
    if (makeDecks) {
      const decks = [...(rowsNow<Deck>('decks') ?? [])];
      const deckLinks = rowsNow<DeckLink>('deckLinks') ?? [];
      for (const planned of plan.decks) {
        const linkIds = planned.keys.flatMap((key) => idOf.get(key) ?? []);
        if (linkIds.length === 0) continue;
        // A deck of that name from an earlier import gains what it's missing
        let deck = decks.find((d) => d.name.trim().toLowerCase() === planned.name.toLowerCase());
        const isNew = !deck;
        if (!deck) {
          deck = await repository.decks.create({ id: crypto.randomUUID(), name: planned.name, space_id: null, position: nextDeckPosition(decks) });
          decks.push(deck);
        }
        const add = appendToDeck(deckRows(deckLinks, deck.id), linkIds);
        if (add.length) await repository.deckLinks.add(deck.id, add.map((row) => ({ id: crypto.randomUUID(), ...row })));
        if (isNew) decksMade += 1;
        else if (add.length) decksFilled += 1;
      }
    }
    return { links: rows.length, decksMade, decksFilled };
  } finally {
    // Whatever got through shows, also when a batch failed
    await Promise.all([CACHE_KEYS.links, CACHE_KEYS.decks, CACHE_KEYS.deckLinks].map((queryKey) => queryClient.invalidateQueries({ queryKey: [...queryKey] })));
  }
};
