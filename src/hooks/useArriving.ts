import { useIsFetching } from '@tanstack/react-query';
import type { ChangeTable } from '@memex/core';
import { CACHE_KEYS, changes } from '../data/changes';

/** What the Journal, Cards and space pages are made of. */
const EVERYTHING: readonly ChangeTable[] = ['jots', 'links', 'notes', 'tasks', 'spaces', 'spaceLinks', 'spaceNotes', 'spaceTasks'];

const LINKS_KEY = JSON.stringify(CACHE_KEYS.links);

/**
 * The lists a page is made of come in one by one; shown as they come, each
 * would push the last out of place (a jot above a link, a task under its
 * space). True while any is still on its way for the first time, so a page
 * keeps its skeleton until it can be drawn once, in order. Only a first visit
 * ever waits (later ones start from this device's copy, localCache.ts), and
 * a list that failed once is not waited for.
 *
 * Something you've just saved shows at once, except while the links are
 * still on their way for the first time: they are most of the page (20,000+
 * at scale, read with progress on the bar), and the notes and tasks drawn
 * alone with a count of them would be a misleading partial page.
 */
export const useArriving = (tables: readonly ChangeTable[] = EVERYTHING): boolean => {
  const keys = tables.map((table) => JSON.stringify(CACHE_KEYS[table]));
  const firstTime = (state: { data: unknown; fetchFailureCount: number }) => state.data === undefined && state.fetchFailureCount === 0;
  const arriving = useIsFetching({ predicate: (query) => firstTime(query.state) && keys.includes(JSON.stringify(query.queryKey)) });
  const linksArriving = useIsFetching({
    predicate: (query) => keys.includes(LINKS_KEY) && firstTime(query.state) && JSON.stringify(query.queryKey) === LINKS_KEY,
  });
  return linksArriving > 0 || (arriving > 0 && changes.status().pending === 0);
};
