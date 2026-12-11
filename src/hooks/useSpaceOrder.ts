import { useCallback } from 'react';
import { movePin, pinPositionUpdates, spacePositions } from '@memex/core';
import { updateSpace } from '../data/writes';
import { useProfiles } from './useProfiles';

/*
 * Space order and hiding (docs/spaces-row.md): Edit spaces moves spaces and
 * hides them from the pill rows. Both show at once (data/writes.ts). Moves
 * renumber every space 1…n (core pinPositionUpdates) but write only the ones
 * whose number changed.
 */
export function useSpaceOrder() {
  const { data: spaces } = useProfiles();

  /** Moves the space at `from` to `to` (indexes in the ordered list of every space). */
  const move = useCallback(
    (from: number, to: number) => {
      const list = spaces ?? [];
      if (from === to || !list[from]) return;
      const order = movePin(
        list.map((space) => space.id),
        from,
        to,
      );
      pinPositionUpdates(order, spacePositions(list)).forEach(({ id, position }) => updateSpace(id, { position }));
    },
    [spaces],
  );

  const setHidden = useCallback((id: string, hidden: boolean) => updateSpace(id, { hidden }), []);

  return { spaces: spaces ?? [], move, setHidden };
}
