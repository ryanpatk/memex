import { useCallback, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { applyChanges, type ChangeTable } from '@memex/core';
import { TABLE_KEYS } from './changes';
import { useChanges } from './DataProvider';

/**
 * A table's rows: the server's, with what you've done since laid over them
 * (changes.ts), so everything shows at once and survives being offline.
 */
export const useRows = <Row extends object>(table: ChangeTable, getAll: () => Promise<Row[]>, options?: { refetchInterval?: number }) => {
  const changes = useChanges();
  const view = useSyncExternalStore(changes.subscribe, () => changes.view(table));
  return useQuery({
    queryKey: TABLE_KEYS[table] ?? [table],
    queryFn: () => changes.fetch(table, getAll),
    select: useCallback((rows: Row[]) => applyChanges(table, rows, view), [table, view]),
    ...options,
  });
};
