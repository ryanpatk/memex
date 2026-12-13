import { describe, expect, it } from 'vitest';
import type { Deck } from '@memex/core';
import {
  BG_TAB_TIP_TEXT,
  consumeBackgroundTabTip,
  orderFilterDecks,
  readBuilderPreference,
  resolveBuilderDeck,
  writeBuilderDeckId,
  writeBuilderOpen,
} from './deckBuilder';

const makeStorage = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
};

const deck = (id: string, name: string, lastOpened: string | null, position = 1): Deck => ({
  id,
  user_id: 'u1',
  name,
  space_id: null,
  kind: 'manual',
  query: null,
  color: null,
  layout: {},
  position,
  last_opened_at: lastOpened,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
});

describe('deckBuilder helpers', () => {
  it('remembers open state and active deck id in storage', () => {
    const store = makeStorage();
    expect(readBuilderPreference(store)).toEqual({ open: false, deckId: null });
    writeBuilderOpen(true, store);
    writeBuilderDeckId('dk-2', store);
    expect(readBuilderPreference(store)).toEqual({ open: true, deckId: 'dk-2' });
    writeBuilderOpen(false, store);
    expect(readBuilderPreference(store)).toEqual({ open: false, deckId: 'dk-2' });
  });

  it('resolves active deck to stored id if present, otherwise most recently opened', () => {
    const decks = [
      deck('dk-1', 'Older', '2026-12-01T10:00:00Z', 1),
      deck('dk-2', 'Newest', '2026-12-10T10:00:00Z', 2),
      deck('dk-3', 'Never opened', null, 3),
    ];
    expect(resolveBuilderDeck(decks, 'dk-3')?.id).toBe('dk-3');
    expect(resolveBuilderDeck(decks, 'missing')?.id).toBe('dk-2');
    expect(resolveBuilderDeck(decks, null)?.id).toBe('dk-2');
    expect(resolveBuilderDeck([], 'dk-1')).toBeNull();
  });

  it('pins selected decks at the top of the filter dropdown while keeping recent order', () => {
    const recent = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    expect(orderFilterDecks(recent, []).map((d) => d.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(orderFilterDecks(recent, ['c']).map((d) => d.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(orderFilterDecks(recent, ['d', 'b']).map((d) => d.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('shows the background-tab tip once per device', () => {
    const store = makeStorage();
    expect(consumeBackgroundTabTip(store)).toBe(BG_TAB_TIP_TEXT);
    expect(consumeBackgroundTabTip(store)).toBeNull();
    expect(consumeBackgroundTabTip(store)).toBeNull();
  });
});
