import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildStreamItems,
  createDeckIndex,
  deckLinkEntries,
  deckShareState,
  orderDecks,
  spaceIdsByItem,
  type Deck,
  type DeckIndex,
  type DeckLink,
  type DeckShare,
  type LinkWithTag,
} from '@memex/core';
import { repository } from '../data/repository';
import { createDeckShare, type NewDeckShare } from '../data/memexApi';
import { useRows } from './useRows';
import { useAllLinks } from './useLinks';
import { useAllNotes } from './useNotes';
import { useAllTasks } from './useTasks';
import { useProfileLinkMembership } from './useProfileLinks';
import { useProfileNoteMembership } from './useProfileNotes';
import { useProfileTaskMembership } from './useProfileTasks';

const NO_IDS: readonly string[] = [];
const NO_ROWS: DeckLink[] = [];

/*
 * Decks on the web (docs/decks.md). Reads go through the change log like
 * every list (useRows), so making, filling, reordering and deleting decks
 * show in the same frame (data/writes.ts). Share links are made by
 * memex-api and listed and revoked here through RLS.
 */

export const useDecks = () => useRows<Deck>('decks', repository.decks.getAll);
export const useDeckLinks = () => useRows<DeckLink>('deckLinks', repository.deckLinks.getAll);

/**
 * Every deck worked out (core `createDeckIndex`): a deck's cards are its
 * rule's matches + what was added by hand − what's hidden, so what a deck
 * shows depends on every card, on what's filed in which space (the decks
 * made from spaces follow one) and on the other decks (a rule can follow a
 * deck). One index per change to any of those; each deck is worked out the
 * first time it's asked for.
 */
export const useDeckData = () => {
  const { data: decks, isPending: decksPending } = useDecks();
  const { data: rows, isPending: rowsPending } = useDeckLinks();
  const { data: links, isPending: linksPending } = useAllLinks();
  const { data: notes } = useAllNotes();
  const { data: tasks } = useAllTasks();
  const { data: linkMembership } = useProfileLinkMembership();
  const { data: noteMembership } = useProfileNoteMembership();
  const { data: taskMembership } = useProfileTaskMembership();

  const ordered = useMemo(() => orderDecks(decks ?? []), [decks]);
  const items = useMemo(() => buildStreamItems(links, notes, tasks), [links, notes, tasks]);
  const spacesByItem = useMemo(
    () => spaceIdsByItem({ links: linkMembership, notes: noteMembership, tasks: taskMembership }),
    [linkMembership, noteMembership, taskMembership],
  );
  /** Each space's pinned links, in their order: they lead the deck made from that space. */
  const pinsBySpace = useMemo(() => {
    const map = new Map<string, { id: string; at: number }[]>();
    (linkMembership ?? []).forEach((row) => {
      if (!row.is_super_favorite) return;
      const list = map.get(row.profile_id) ?? [];
      list.push({ id: row.link_id, at: row.pin_position ?? Number.MAX_SAFE_INTEGER });
      map.set(row.profile_id, list);
    });
    return new Map([...map].map(([space, list]) => [space, list.sort((a, b) => a.at - b.at).map((pin) => pin.id)]));
  }, [linkMembership]);

  const index = useMemo<DeckIndex>(
    () =>
      createDeckIndex({
        decks: ordered,
        rows: rows ?? [],
        items,
        spacesOf: (key) => spacesByItem.get(key) ?? NO_IDS,
        pinsOf: (spaceId) => pinsBySpace.get(spaceId) ?? NO_IDS,
      }),
    [items, ordered, pinsBySpace, rows, spacesByItem],
  );

  /** How many cards a deck shows right now. */
  const countOf = useCallback((deckId: string) => index.contents(deckId).entries.length, [index]);
  /** The links a deck shows right now, in order (what Open tabs, Copy and the tile's icons use). */
  const linksOf = useCallback(
    (deckId: string): LinkWithTag[] => deckLinkEntries(index.contents(deckId)).map((entry) => entry.item.link),
    [index],
  );

  return {
    decks: ordered,
    rows: rows ?? NO_ROWS,
    items,
    index,
    countOf,
    linksOf,
    spacesOf: useCallback((key: string) => spacesByItem.get(key) ?? NO_IDS, [spacesByItem]),
    isPending: decksPending || rowsPending || linksPending,
    /** Every list a card's decks are worked out from is in (a deck made from a space needs the filings too). */
    settled: !(decksPending || rowsPending || linksPending) && linkMembership !== undefined,
  };
};

/**
 * A deck's share links, for its Share sheet. Plain state, like agent tokens:
 * nothing here is kept in the query cache, and a new token lives only in the
 * sheet that shows it once.
 */
export const useDeckShares = (deckId: string | null, enabled: boolean) => {
  const [shares, setShares] = useState<DeckShare[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!deckId) return;
    setIsLoading(true);
    try {
      setShares((await repository.deckShares.getAll()).filter((share) => share.deck_id === deckId));
      setLoadError(null);
    } catch {
      setLoadError('Couldn’t load this deck’s share links.');
    } finally {
      setIsLoading(false);
    }
  }, [deckId]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const create = useCallback(async (input: Omit<NewDeckShare, 'deckId'>): Promise<string> => {
    if (!deckId) throw new Error('No deck');
    const { token, share } = await createDeckShare({ ...input, deckId });
    setShares((prev) => [share, ...prev]);
    return token;
  }, [deckId]);

  /** The kill switch: straight to the database, so it works even when memex-api is down. */
  const revoke = useCallback(async (id: string) => {
    await repository.deckShares.revoke(id);
    const at = new Date().toISOString();
    setShares((prev) => prev.map((share) => (share.id === id && !share.revoked_at ? { ...share, revoked_at: at } : share)));
  }, []);

  const live = useMemo(() => shares.filter((share) => deckShareState(share) === 'live'), [shares]);
  return { shares, live, isLoading, loadError, create, revoke };
};
