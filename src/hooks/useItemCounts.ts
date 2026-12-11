import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ItemCounts } from '@memex/core';
import { repository } from '../data/repository';
import { usePendingLinks } from './useLinks';
import { patchCounts } from '../utils/patchCounts';

/** The lists the counts count, by query key. */
const LISTS = { links: ['links', 'list'], notes: ['notes', 'list'], tasks: ['tasks', 'list'], jots: ['self-messages', 'list'] };
const WATCHED = new Set(Object.values(LISTS).map(([head]) => head));

export const itemCountKeys = { all: ['item-counts'] as const };

/**
 * Exact item counts from the database (core CountsRepository: count queries,
 * no rows), for the Cards hero's total (core stream/cardsCount.ts). They're
 * asked for once and again when you come back to memex, not after every
 * change: the lists in the cache hold every row, so when one changes (a
 * save, a delete, a refetch) the counts are taken from it. A link still
 * being saved counts already.
 */
export const useItemCounts = () => {
  const queryClient = useQueryClient();

  useEffect(() => {
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      const head = event.query.queryKey[0];
      if (typeof head !== 'string' || !WATCHED.has(head)) return;
      queryClient.setQueryData<ItemCounts>(itemCountKeys.all, (counts) =>
        counts &&
        patchCounts(counts, {
          links: queryClient.getQueryData(LISTS.links),
          notes: queryClient.getQueryData(LISTS.notes),
          tasks: queryClient.getQueryData(LISTS.tasks),
          jots: queryClient.getQueryData(LISTS.jots),
        }),
      );
    });
  }, [queryClient]);

  const pending = usePendingLinks();
  return useQuery({
    queryKey: itemCountKeys.all,
    queryFn: () => repository.counts.get(),
    select: useCallback(
      (counts: ItemCounts) => {
        if (pending.length === 0) return counts;
        const listed = new Set(queryClient.getQueryData<{ id: string }[]>(LISTS.links)?.map((link) => link.id));
        return { ...counts, links: counts.links + pending.filter(({ row }) => !listed.has(row.id)).length };
      },
      [pending, queryClient],
    ),
  });
};
