import { useCallback, useMemo } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import {
  UNFILED,
  movePin,
  nextPinPosition,
  parseList,
  pinPositionUpdates,
  pinsFor,
  type PinPosition,
  type Profile,
} from '@memex/core';
import { setLinkPin, setSpacePin } from '../data/writes';
import { LIBRARY_PATH, SPACE_PARAM, SPACES_PATH } from '../constants/modules';
import { useAllLinks } from './useLinks';
import { useProfileLinkMembership } from './useProfileLinks';
import { useProfiles } from './useProfiles';

/*
 * Pinned sites on the web (docs/pinned-sites.md): the Pinned launcher (the
 * gold pin button in the top bar) shows the space you're in (a space page,
 * or Cards with one space chosen) and the global pins everywhere else.
 * Order, positions and moves come from @memex/core (pins.ts). Every move
 * shows at once (data/writes.ts).
 */

/** The space whose pins the launcher shows, or null for the global pins. */
export const pinScopeOf = (pathname: string, search: string, spaces: readonly Pick<Profile, 'id'>[] | undefined) => {
  const onSpacePage = matchPath(`${SPACES_PATH}/:spaceId`, pathname)?.params.spaceId;
  let id: string | null = onSpacePage ?? null;
  if (!id && pathname === LIBRARY_PATH) {
    const chosen = parseList(new URLSearchParams(search).get(SPACE_PARAM));
    id = chosen.length === 1 && chosen[0] !== UNFILED ? chosen[0] : null;
  }
  // An id that isn't one of your spaces (deleted, mistyped) falls back to the global pins
  return id && spaces?.some((space) => space.id === id) ? id : null;
};

export const usePinScope = () => {
  const { pathname, search } = useLocation();
  const { data: spaces } = useProfiles();
  const spaceId = pinScopeOf(pathname, search, spaces);
  const space = spaceId ? spaces?.find((s) => s.id === spaceId) : undefined;
  return { spaceId, spaceName: space?.name ?? null };
};

export function usePins(spaceId: string | null) {
  const { data: links } = useAllLinks();
  const { data: membership } = useProfileLinkMembership();

  const pins = useMemo(() => pinsFor(links ?? [], membership ?? [], spaceId), [links, membership, spaceId]);

  /** Each pin's current place in this scope. */
  const positions = useMemo(() => {
    const map = new Map<string, PinPosition>();
    if (spaceId) {
      (membership ?? []).forEach((row) => {
        if (row.profile_id === spaceId && row.is_super_favorite) map.set(row.link_id, row.pin_position ?? null);
      });
    } else {
      pins.forEach((link) => map.set(link.id, link.pin_position ?? null));
    }
    return map;
  }, [membership, pins, spaceId]);

  const isPinned = useCallback((linkId: string) => positions.has(linkId), [positions]);

  /** Sets pins' places (and pinned state) in this scope. */
  const write = useCallback(
    (changes: { id: string; pinned: boolean; position: number | null }[]) => {
      if (!spaceId) return changes.forEach(({ id, pinned, position }) => setLinkPin(id, pinned, position));
      const filed = new Set((membership ?? []).filter((row) => row.profile_id === spaceId).map((row) => row.link_id));
      changes.forEach(({ id, pinned, position }) => setSpacePin(spaceId, id, pinned, position, filed.has(id)));
    },
    [membership, spaceId],
  );

  /** Pins links at the end of this scope's pins (already pinned ones are skipped). */
  const pin = useCallback(
    (linkIds: string[]) => {
      let next = nextPinPosition([...positions.values()]);
      const fresh = Array.from(new Set(linkIds)).filter((id) => !positions.has(id));
      write(fresh.map((id) => ({ id, pinned: true, position: next++ })));
      return fresh;
    },
    [positions, write],
  );

  /** Unpins one link; returns a function that puts it back where it was (Undo). */
  const unpin = useCallback(
    (linkId: string) => {
      const was = positions.get(linkId) ?? null;
      write([{ id: linkId, pinned: false, position: null }]);
      return () => write([{ id: linkId, pinned: true, position: was }]);
    },
    [positions, write],
  );

  /** Moves the pin at `from` to `to` (indexes in `pins`); writes only the pins whose place changes. */
  const move = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      const order = movePin(
        pins.map((link) => link.id),
        from,
        to,
      );
      write(pinPositionUpdates(order, positions).map(({ id, position }) => ({ id, pinned: true, position })));
    },
    [pins, positions, write],
  );

  return { pins, isPinned, pin, unpin, move };
}

export type Pins = ReturnType<typeof usePins>;
