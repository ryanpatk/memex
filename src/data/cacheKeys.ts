import type { ChangeTable } from '@memex/core';

/*
 * Where each list lives in the React Query cache, in one module with no
 * imports of its own, so the change log (changes.ts), this browser's copy
 * (localCache.ts) and the hooks agree without importing each other.
 */

/** Where each table's rows are in the React Query cache. */
export const CACHE_KEYS: Record<ChangeTable, readonly string[]> = {
  jots: ['self-messages', 'list'],
  links: ['links', 'list'],
  notes: ['notes', 'list'],
  tasks: ['tasks', 'list'],
  spaces: ['profiles', 'list'],
  views: ['saved-views', 'list'],
  proposals: ['proposals', 'pending'],
  decks: ['decks', 'list'],
  deckLinks: ['deck-links', 'list'],
  spaceLinks: ['profile-links', 'list', 'membership'],
  spaceNotes: ['profile-notes', 'list', 'membership'],
  spaceTasks: ['profile-tasks', 'list', 'membership'],
};

/** Every tag (hooks/useTags.ts). */
export const TAG_LIST_KEY = ['tags', 'list'] as const;

/** The exact item counts (hooks/useItemCounts.ts). */
export const ITEM_COUNTS_KEY = ['item-counts'] as const;

/**
 * The lists this browser keeps between visits besides the links (which are
 * kept row by row): what Everything, the Timeline, decks and the counts are
 * drawn from on the first frame. Inbox proposals are left out: they are
 * read fresh.
 */
export const PERSISTED_LIST_KEYS: readonly (readonly string[])[] = [
  CACHE_KEYS.jots,
  CACHE_KEYS.notes,
  CACHE_KEYS.tasks,
  CACHE_KEYS.spaces,
  CACHE_KEYS.views,
  CACHE_KEYS.decks,
  CACHE_KEYS.deckLinks,
  CACHE_KEYS.spaceLinks,
  CACHE_KEYS.spaceNotes,
  CACHE_KEYS.spaceTasks,
  TAG_LIST_KEY,
  ITEM_COUNTS_KEY,
];
