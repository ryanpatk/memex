import { useCallback } from 'react';
import { parseItemKey, undoMoves } from '@memex/core';
import { useProfileLinkMembership } from './useProfileLinks';
import { useProfiles } from './useProfiles';
import { useMoveJots } from './useMoveJots';
import type { ToastAction } from './useFeedbackToast';
import { fileIn, setSpacePin, takeOut } from '../data/writes';
import { cue } from '../utils/sound';

type Flash = (message: string, action?: ToastAction) => void;

/**
 * Take stream items (by `${type}:${id}` key) out of a space: the other half
 * of useAddToSpace, used by “File to…” in the Journal and on space pages
 * (pressing a space that's already ticked). Toasts with Undo, which files
 * them back. A jot taken out of its space goes back to the Journal
 * (unfiled); Undo puts it back in the space.
 */
export function useRemoveFromSpace(flash: Flash) {
  const { data: profiles } = useProfiles();
  const { data: linkMembership } = useProfileLinkMembership();
  const jots = useMoveJots();

  return useCallback(
    (spaceId: string, keys: string[], label?: string) => {
      const name = (profiles ?? []).find((space) => space.id === spaceId)?.name ?? 'space';
      const parsed = Array.from(new Set(keys))
        .map(parseItemKey)
        .filter(({ type }) => type === 'link' || type === 'note' || type === 'task');
      // Only jots that are in this space leave it
      const jotMoves = jots.plan(keys, null).filter((move) => move.from === spaceId);
      if (parsed.length === 0 && jotMoves.length === 0) return;
      const idsOf = (type: string) => parsed.filter((key) => key.type === type).map((key) => key.id);
      const linkIds = idsOf('link');
      const noteIds = idsOf('note');
      const taskIds = idsOf('task');
      // Links pinned in this space get their pin (and its place) back on Undo
      const pinned = (linkMembership ?? []).filter(
        (row) => row.profile_id === spaceId && linkIds.includes(row.link_id) && row.is_super_favorite,
      );
      const count = parsed.length + jotMoves.length;
      const what = label ? `“${label.length > 40 ? `${label.slice(0, 40)}…` : label}”` : count === 1 ? 'it' : `${count} items`;

      takeOut(spaceId, 'link', linkIds);
      takeOut(spaceId, 'note', noteIds);
      takeOut(spaceId, 'task', taskIds);
      jots.apply(jotMoves);

      let undone = false;
      const undo = () => {
        if (undone) return;
        undone = true;
        const wasPinned = new Map(pinned.map((row) => [row.link_id, row.pin_position ?? null]));
        fileIn(spaceId, 'link', linkIds.filter((id) => !wasPinned.has(id)));
        wasPinned.forEach((position, linkId) => setSpacePin(spaceId, linkId, true, position, false));
        fileIn(spaceId, 'note', noteIds);
        fileIn(spaceId, 'task', taskIds);
        jots.apply(undoMoves(jotMoves));
        cue('confirm');
        flash(`Put ${what} back in “${name}”.`);
      };

      cue('move');
      flash(`Took ${what} out of “${name}”.`, { label: 'Undo', onClick: undo });
    },
    [flash, jots, linkMembership, profiles],
  );
}
