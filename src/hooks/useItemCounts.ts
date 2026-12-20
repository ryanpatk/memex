import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { repository } from '../data/repository';
import { ITEM_COUNTS_KEY } from '../data/cacheKeys';
import { useAllLinks } from './useLinks';
import { useAllNotes } from './useNotes';
import { useAllSelfMessages } from './useSelfMessages';
import { useAllTasks } from './useTasks';
import { patchCounts } from '../utils/patchCounts';

export const itemCountKeys = { all: ITEM_COUNTS_KEY };

/**
 * Exact item counts, for the Cards hero's total (core stream/cardsCount.ts).
 * The database is asked once, and again when you come back to memex
 * (CountsRepository: count queries, no rows). From then on the lists on
 * screen, which hold every row, say how many there are, so the total follows
 * what you do in the same frame.
 */
export const useItemCounts = () => {
  const query = useQuery({ queryKey: itemCountKeys.all, queryFn: () => repository.counts.get() });
  const { data: links } = useAllLinks();
  const { data: notes } = useAllNotes();
  const { data: tasks } = useAllTasks();
  const { data: jots } = useAllSelfMessages();
  const counts = query.data;
  return useMemo(() => ({ data: counts && patchCounts(counts, { links, notes, tasks, jots }) }), [counts, jots, links, notes, tasks]);
};
