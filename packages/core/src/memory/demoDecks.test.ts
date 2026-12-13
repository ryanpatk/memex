import { describe, expect, it } from 'vitest';
import { createDeckIndex, deckKindFor, deckSummary } from '../deckRules';
import { buildStreamItems } from '../stream/items';
import { createDemoData } from './demoData';
import type { MemoryData } from './repository';
import { createWorstData } from './worstData';

/*
 * The demo and worst-case data carry one deck of each kind of the one deck
 * concept (a rule; a rule with a card added and a card hidden; frozen). The
 * browser checks and the styleguide count on these ids and on what they show.
 */
const indexOf = (data: MemoryData) =>
  createDeckIndex({ decks: data.decks ?? [], rows: data.deckLinks ?? [], items: buildStreamItems(data.links, data.notes, data.tasks) });
const keys = (data: MemoryData, id: string) => indexOf(data).contents(id).entries.map((entry) => entry.key);

describe.each([
  ['demo', createDemoData(Date.UTC(2026, 11, 1))],
  ['worst case', createWorstData(Date.UTC(2026, 11, 1))],
])('%s decks', (_name, data) => {
  it('store the kind their rule gives, a colour that is #rrggbb or nothing, and a name within 80 characters', () => {
    for (const deck of data.decks ?? []) {
      expect(deck.kind).toBe(deckKindFor(deck.query));
      expect(deck.color ?? '#000000').toMatch(/^#[0-9a-f]{6}$/);
      expect(deck.name.length).toBeLessThanOrEqual(80);
    }
  });

  it('point every row at a deck and a link that exist, once', () => {
    const decks = new Set((data.decks ?? []).map((deck) => deck.id));
    const links = new Set(data.links.map((link) => link.id));
    const seen = new Set<string>();
    for (const row of data.deckLinks ?? []) {
      expect(decks.has(row.deck_id)).toBe(true);
      expect(links.has(row.link_id)).toBe(true);
      expect(seen.has(`${row.deck_id}/${row.link_id}`)).toBe(false);
      seen.add(`${row.deck_id}/${row.link_id}`);
      if (row.hidden) expect(row.position).toBe(0);
    }
  });
});

describe('demo decks', () => {
  const data = createDemoData(Date.UTC(2026, 11, 1));
  const index = indexOf(data);

  it('keeps the three hand-picked decks as they were', () => {
    expect(keys(data, 'dk-tiles')).toEqual(['link:ln-1', 'link:ln-5', 'link:ln-15', 'link:ln-8', 'link:ln-20']);
    expect(keys(data, 'dk-kyoto')).toHaveLength(4);
    expect(keys(data, 'dk-morning')).toHaveLength(6);
  });

  it('dk-plaster follows a search', () => {
    const contents = index.contents('dk-plaster');
    expect(contents.entries.map((entry) => entry.key)).toEqual(['task:tk-6', 'link:ln-8', 'link:ln-15', 'link:ln-20']);
    expect(contents.entries.every((entry) => entry.origin === 'rule')).toBe(true);
    expect(deckSummary(contents)).toBe('Follows “plaster”');
  });

  it('dk-pins follows a site, with one card added by hand and one match hidden', () => {
    const contents = index.contents('dk-pins');
    expect(contents.entries[0]).toMatchObject({ key: 'link:ln-3', origin: 'added' });
    expect(contents.entries.slice(1).map((entry) => entry.key)).toEqual(['link:ln-1', 'link:ln-5', 'link:ln-9', 'link:ln-16', 'link:ln-20']);
    expect(contents.hiddenIds).toEqual(['ln-12']);
    expect(deckSummary(contents)).toBe('Follows pinterest.com · 1 added · 1 hidden');
  });

  it('dk-watch is frozen: no rule, four links as picked', () => {
    const contents = index.contents('dk-watch');
    expect(contents.rule).toBeNull();
    expect(contents.entries.map((entry) => entry.key)).toEqual(['link:ln-14', 'link:ln-3', 'link:ln-18', 'link:ln-8']);
    expect(deckSummary(contents)).toBe('Hand-picked · 4 cards');
  });
});

describe('worst-case decks', () => {
  const data = createWorstData(Date.UTC(2026, 11, 1));
  const index = indexOf(data);

  it('wd-4 follows a search that matches links, notes and tasks', () => {
    const contents = index.contents('wd-4');
    expect(contents.added).toBe(0);
    expect(new Set(contents.entries.map((entry) => entry.item.type))).toEqual(new Set(['link', 'note', 'task']));
    expect(contents.entries.length).toBeGreaterThan(20);
  });

  it('wd-5 follows a site, with one card added by hand and two matches hidden', () => {
    const contents = index.contents('wd-5');
    expect(contents.entries[0]).toMatchObject({ key: 'link:wl-0', origin: 'added' });
    expect(contents.added).toBe(1);
    expect([...contents.hiddenIds].sort()).toEqual(['wl-5', 'wl-9']);
    expect(contents.entries.length).toBeGreaterThanOrEqual(10);
  });

  it('wd-6 is frozen and wd-7 follows a search nothing matches', () => {
    expect(index.contents('wd-6')).toMatchObject({ rule: null, added: 5, hidden: 0 });
    expect(index.contents('wd-7').rule).not.toBeNull();
    expect(index.contents('wd-7').entries).toEqual([]);
  });
});
