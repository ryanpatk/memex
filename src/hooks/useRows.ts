import { useCallback, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { applyChanges, rowKey, type ChangeState, type ChangeTable } from '@memex/core';
import { CACHE_KEYS, changes } from '../data/changes';
import { shareRows } from '../utils/shareRows';

const sharing = new Map<ChangeTable, ReturnType<typeof shareRows>>();
const sharingFor = (table: ChangeTable) => {
  let share = sharing.get(table);
  if (!share) sharing.set(table, (share = shareRows<object>((row) => rowKey(table, row))));
  return share;
};

interface RowsOptions<Row extends object> {
  /** A number, or a function of the cached rows (another client's pending preview). */
  refetchInterval?: number | false | ((query: { state: { data: Row[] | undefined } }) => number | false | undefined);
}

/**
 * A table's rows: the server's, with the changes still on their way laid
 * over them, so everything you do shows in the same frame (data/changes.ts).
 */
export const useRows = <Row extends object>(table: ChangeTable, getAll: () => Promise<Row[]>, options?: RowsOptions<Row>) => {
  const view = useSyncExternalStore(changes.subscribe, () => changes.view(table));
  return useQuery({
    queryKey: CACHE_KEYS[table],
    queryFn: () => changes.fetch(table, getAll),
    select: useCallback((rows: Row[]) => applyChanges(table, rows, view), [table, view]),
    structuralSharing: sharingFor(table),
    ...options,
  });
};

/** How a row's changes are doing; undefined when the server has them all. */
export const useChangeState = (table: ChangeTable, key: string): ChangeState | undefined =>
  useSyncExternalStore(changes.subscribe, () => changes.stateOf(table, key));

/** Everything not on the server yet, for the shell's line. */
export const useChangeStatus = () => useSyncExternalStore(changes.subscribe, changes.status);
