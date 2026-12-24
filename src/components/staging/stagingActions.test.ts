import { describe, expect, it, vi } from 'vitest';
import type { Deck } from '@memex/core';
import { link } from '../../../packages/core/src/testing/fixtures';
import { addStagedToDeck, saveStagedAsDeck, stagedDeckLinks, stagedDeckName } from './stagingActions';

const deck = (id: string, name: string, color: string | null = null) => ({ id, name, color }) as unknown as Deck;

describe('stagedDeckLinks', () => {
  it('keeps the tray’s order and only loaded, saved links', () => {
    const byId = new Map([
      ['a', link('a')],
      ['b', link('b')],
      ['temp-1', link('temp-1')],
    ]);
    expect(stagedDeckLinks(['link:b', 'note:n', 'link:a', 'link:temp-1', 'link:gone'], byId).map((l) => l.id)).toEqual(['b', 'a']);
  });
});

describe('stagedDeckName', () => {
  it('uses what was typed, else the suggestion, never empty, at most 80 characters', () => {
    expect(stagedDeckName('  Reading  ', 'example.test')).toBe('Reading');
    expect(stagedDeckName('   ', 'example.test')).toBe('example.test');
    expect(stagedDeckName('', '')).toBe('New deck');
    expect(stagedDeckName('x'.repeat(120), 'y')).toHaveLength(80);
  });
});

describe('saveStagedAsDeck', () => {
  it('makes one deck with the name and colour, holding the links in tray order', () => {
    const createDeck = vi.fn((input: { name: string; color?: string | null }) => deck('d1', input.name, input.color ?? null));
    const addToDeck = vi.fn((_deckId: string, ids: readonly string[]) => [...ids]);
    const made = saveStagedAsDeck({ links: [link('b'), link('a')], name: 'Trip', suggested: 'New deck', color: '#2fbf71' }, { createDeck, addToDeck });
    expect(createDeck).toHaveBeenCalledWith({ name: 'Trip', color: '#2fbf71' });
    expect(addToDeck).toHaveBeenCalledWith('d1', ['b', 'a']);
    expect(made?.added).toEqual(['b', 'a']);
  });

  it('makes nothing without a link', () => {
    const createDeck = vi.fn();
    expect(saveStagedAsDeck({ links: [], name: 'x', suggested: 'y', color: null }, { createDeck, addToDeck: vi.fn() })).toBeNull();
    expect(createDeck).not.toHaveBeenCalled();
  });
});

describe('addStagedToDeck', () => {
  it('adds only what the deck doesn’t show yet', () => {
    const addToDeck = vi.fn((_deckId: string, ids: readonly string[]) => [...ids]);
    expect(addStagedToDeck('d1', [link('a'), link('b')], (id) => id === 'a', { addToDeck })).toEqual(['b']);
    expect(addToDeck).toHaveBeenCalledWith('d1', ['b']);
  });

  it('writes nothing when every link is there already', () => {
    const addToDeck = vi.fn();
    expect(addStagedToDeck('d1', [link('a')], () => true, { addToDeck })).toEqual([]);
    expect(addToDeck).not.toHaveBeenCalled();
  });
});
