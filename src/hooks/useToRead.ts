import { useMemo } from 'react';
import { toReadItems } from '@memex/core';
import { useAllLinks } from './useLinks';

/**
 * The open To-Read list, oldest addition first (docs/to-read.md).
 * Writes: `addToRead`, `removeFromRead`, `markLinkRead`, `toggleToRead`
 * in `src/data/toRead.ts`. Fixture mode includes three unread links.
 */
export const useToRead = () => {
  const query = useAllLinks();
  const items = useMemo(() => toReadItems(query.data ?? []), [query.data]);
  return { items, count: items.length, isLoading: query.isPending && query.data === undefined, error: query.error };
};
