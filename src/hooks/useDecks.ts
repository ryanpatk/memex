import { useCallback, useEffect, useMemo, useState } from 'react';
import { deckCounts, deckShareState, linksInDeck, orderDecks, type Deck, type DeckLink, type DeckShare, type LinkWithTag } from '@memex/core';
import { repository } from '../data/repository';
import { createDeckShare, type NewDeckShare } from '../data/memexApi';
import { useRows } from './useRows';
import { useAllLinks } from './useLinks';

/*
 * Decks on the web (docs/decks.md). Reads go through the change log like
 * every list (useRows), so making, filling, reordering and deleting decks
 * show in the same frame (data/writes.ts). Share links are made by
 * memex-api and listed and revoked here through RLS.
 */

export const useDecks = () => useRows<Deck>('decks', repository.decks.getAll);
export const useDeckLinks = () => useRows<DeckLink>('deckLinks', repository.deckLinks.getAll);

/** Decks in your order, each with how many links it holds, and a way to read any deck's links in order. */
export const useDeckData = () => {
  const { data: decks, isPending: decksPending } = useDecks();
  const { data: rows, isPending: rowsPending } = useDeckLinks();
  const { data: links, isPending: linksPending } = useAllLinks();

  const ordered = useMemo(() => orderDecks(decks ?? []), [decks]);
  const counts = useMemo(() => deckCounts(rows ?? [], new Set((links ?? []).map((link) => link.id))), [links, rows]);
  const linksOf = useCallback((deckId: string): LinkWithTag[] => linksInDeck(rows ?? [], deckId, links ?? []), [links, rows]);

  return { decks: ordered, rows: rows ?? [], counts, linksOf, isPending: decksPending || rowsPending || linksPending };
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
