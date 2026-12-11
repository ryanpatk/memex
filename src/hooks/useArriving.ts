import { useIsFetching } from '@tanstack/react-query';
import type { ChangeTable } from '@memex/core';
import { CACHE_KEYS, changes } from '../data/changes';

/** What the Journal, Cards and space pages are made of. */
const EVERYTHING: readonly ChangeTable[] = ['jots', 'links', 'notes', 'tasks', 'spaces', 'spaceLinks', 'spaceNotes', 'spaceTasks'];

/**
 * The lists a page is made of come in one by one; shown as they come, each
 * would push the last out of place (a jot above a link, a task under its
 * space). True while any is still on its way for the first time, so a page
 * keeps its skeleton until it can be drawn once, in order. Only a first visit
 * ever waits (later ones start from the saved copy), a list that failed once
 * is not waited for, and something you've just saved always shows.
 */
export const useArriving = (tables: readonly ChangeTable[] = EVERYTHING): boolean => {
  const keys = tables.map((table) => JSON.stringify(CACHE_KEYS[table]));
  const arriving = useIsFetching({
    predicate: ({ queryKey, state }) => state.data === undefined && state.fetchFailureCount === 0 && keys.includes(JSON.stringify(queryKey)),
  });
  return arriving > 0 && changes.status().pending === 0;
};
