import { useCallback } from 'react';
import { useProfileLinkMembership } from './useProfileLinks';
import { useProfileNoteMembership } from './useProfileNotes';
import { useProfileTaskMembership } from './useProfileTasks';
import { useProfiles } from './useProfiles';
import { useMoveJots } from './useMoveJots';
import type { ToastAction } from './useFeedbackToast';
import { parseItemKey, undoMoves } from '@memex/core';
import { fileIn, takeOut } from '../data/writes';
import { cue } from '../utils/sound';

type Flash = (message: string, action?: ToastAction) => void;

/**
 * Add stream items (by `${type}:${id}` key) to a space. Shared by the space
 * pills (drop targets), the selection bar, the Journal's
 * “File to…” and the Tasks view, so all of them report the same way:
 * toast with Undo, "already there" counts, move cue. Undo takes
 * back out only what this call newly filed. Jots (`jot:<id>`) live in one
 * place, so filing one moves it here, and Undo moves it back to where it
 * was. Returns how many items were newly added (0 when they were all
 * already there).
 */
export function useAddToSpace(flash: Flash) {
  const { data: profiles } = useProfiles();
  const { data: linkMembership } = useProfileLinkMembership();
  const { data: noteMembership } = useProfileNoteMembership();
  const { data: taskMembership } = useProfileTaskMembership();
  const jots = useMoveJots();

  return useCallback(
    (spaceId: string, keys: string[], spaceName?: string): number => {
      // A space made a moment ago isn't in the list yet: its name comes along
      const name = spaceName ?? (profiles ?? []).find((space) => space.id === spaceId)?.name ?? 'space';

      const unique = Array.from(new Set(keys));
      const usable = unique.filter((key) => {
        const { type } = parseItemKey(key);
        return (type === 'link' || type === 'note' || type === 'task');
      });
      // Jots: the ones that would move, and the ones already here
      const jotMoves = jots.plan(unique, spaceId);
      const jotsHere = jots.plan(unique, null).filter((move) => move.from === spaceId).length;

      const already = new Set<string>();
      (linkMembership ?? []).forEach((row) => {
        if (row.profile_id === spaceId) already.add(`link:${row.link_id}`);
      });
      (noteMembership ?? []).forEach((row) => {
        if (row.profile_id === spaceId) already.add(`note:${row.note_id}`);
      });
      (taskMembership ?? []).forEach((row) => {
        if (row.profile_id === spaceId) already.add(`task:${row.task_id}`);
      });
      const total = usable.length + jotMoves.length + jotsHere;
      const fresh = usable.filter((key) => !already.has(key));
      const newlyAdded = fresh.length + jotMoves.length;
      const onlyJots = usable.length === 0;
      const items = (n: number) => (onlyJots ? `${n === 1 ? 'the jot' : `${n} jots`}` : `${n} item${n === 1 ? '' : 's'}`);

      if (total === 0) return 0;
      if (newlyAdded === 0) {
        flash(`${total === 1 ? 'That item was' : 'Those items were'} already in “${name}”.`);
        return 0;
      }

      const idsOf = (type: string) =>
        fresh.map(parseItemKey).filter((key) => key.type === type).map((key) => key.id);
      const linkIds = idsOf('link');
      const noteIds = idsOf('note');
      const taskIds = idsOf('task');

      fileIn(spaceId, 'link', linkIds);
      fileIn(spaceId, 'note', noteIds);
      fileIn(spaceId, 'task', taskIds);
      jots.apply(jotMoves);

      let undone = false;
      const undo = () => {
        if (undone) return;
        undone = true;
        takeOut(spaceId, 'link', linkIds);
        takeOut(spaceId, 'note', noteIds);
        takeOut(spaceId, 'task', taskIds);
        jots.apply(undoMoves(jotMoves));
        cue('dismiss');
        flash(
          onlyJots
            ? `Moved ${newlyAdded === 1 ? 'it' : items(newlyAdded)} back.`
            : `Took ${newlyAdded === 1 ? 'it' : items(newlyAdded)} back out of “${name}”.`,
        );
      };

      cue('move');
      const verb = onlyJots ? 'Moved' : 'Added';
      flash(
        newlyAdded === total
          ? `${verb} ${items(newlyAdded)} to “${name}”.`
          : `${verb} ${items(newlyAdded)} to “${name}” (${total - newlyAdded} already there).`,
        { label: 'Undo', onClick: undo },
      );

      return newlyAdded;
    },
    [flash, jots, linkMembership, noteMembership, profiles, taskMembership],
  );
}
