import { decksByRecent, type Deck } from '@memex/core';

export const BUILDER_OPEN_KEY = 'memex.builder.open';
export const BUILDER_DECK_KEY = 'memex.builder.deck';
export const BG_TAB_TIP_KEY = 'memex.tip.bg-tab-seen';
export const BG_TAB_TIP_TEXT = 'Tip: Cmd-click (Ctrl-click) opens in the background';

export interface BuilderPreference {
  open: boolean;
  deckId: string | null;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const safeStorage = (storage?: StorageLike): StorageLike | null => {
  if (storage) return storage;
  // The lab mounts the real grid and builder side by side. Neither frame
  // should change the other one's state or the device's remembered deck.
  if (import.meta.env.DEV && import.meta.env.VITE_MEMEX_FIXTURES && typeof document !== 'undefined' && document.documentElement.dataset.lab === 'speed-glass') return null;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

export function readBuilderPreference(storage?: StorageLike): BuilderPreference {
  const store = safeStorage(storage);
  if (!store) return { open: false, deckId: null };
  try {
    return {
      open: store.getItem(BUILDER_OPEN_KEY) === '1',
      deckId: store.getItem(BUILDER_DECK_KEY) || null,
    };
  } catch {
    return { open: false, deckId: null };
  }
}

export function writeBuilderOpen(open: boolean, storage?: StorageLike): void {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    if (open) store.setItem(BUILDER_OPEN_KEY, '1');
    else store.removeItem(BUILDER_OPEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function writeBuilderDeckId(deckId: string | null, storage?: StorageLike): void {
  const store = safeStorage(storage);
  if (!store) return;
  try {
    if (deckId) store.setItem(BUILDER_DECK_KEY, deckId);
    else store.removeItem(BUILDER_DECK_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Pick the active deck for building-deck mode: remembered id if present, else most recently used. */
export function resolveBuilderDeck(decks: readonly Deck[], storedId: string | null): Deck | null {
  if (decks.length === 0) return null;
  if (storedId) {
    const match = decks.find((deck) => deck.id === storedId);
    if (match) return match;
  }
  return decksByRecent(decks)[0] ?? null;
}

/** Order decks for a filter dropdown: selected decks pinned first, then remaining decks recent-first. */
export function orderFilterDecks<T extends { id: string }>(recentDecks: readonly T[], selectedIds: readonly string[]): T[] {
  if (selectedIds.length === 0) return [...recentDecks];
  const chosen = new Set(selectedIds);
  const pinned: T[] = [];
  const rest: T[] = [];
  for (const deck of recentDecks) {
    if (chosen.has(deck.id)) pinned.push(deck);
    else rest.push(deck);
  }
  return [...pinned, ...rest];
}

/** Returns the one-time background-tab tip string the first time it is called, then null. */
export function consumeBackgroundTabTip(storage?: StorageLike): string | null {
  const store = safeStorage(storage);
  if (!store) return BG_TAB_TIP_TEXT;
  try {
    if (store.getItem(BG_TAB_TIP_KEY) === '1') return null;
    store.setItem(BG_TAB_TIP_KEY, '1');
    return BG_TAB_TIP_TEXT;
  } catch {
    return BG_TAB_TIP_TEXT;
  }
}
