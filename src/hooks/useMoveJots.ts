import { useCallback, useMemo } from 'react';
import { planJotMoves, type JotMove } from '@memex/core';
import { updateJot } from '../data/writes';
import { useAllSelfMessages } from './useSelfMessages';

/**
 * Moving jots between spaces (a jot lives in one place: a space, or the
 * Journal when unfiled). `plan` turns stream keys into moves (core's
 * `planJotMoves`); `apply` makes them. useAddToSpace and useRemoveFromSpace
 * use it, so “File to…”, drag onto a space pill and the selection bar all
 * move jots, with their Undo.
 */
export function useMoveJots() {
  const { data: jots } = useAllSelfMessages();
  const plan = useCallback((keys: string[], to: string | null) => planJotMoves(jots ?? [], keys, to), [jots]);
  const apply = useCallback((moves: JotMove[]) => moves.forEach(({ id, to }) => updateJot(id, { profile_id: to })), []);
  return useMemo(() => ({ plan, apply }), [apply, plan]);
}
