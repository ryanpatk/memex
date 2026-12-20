import { describe, expect, it } from 'vitest';
import { EMPTY_QUERY, compileQuery, formatQueryParams, linkToItem, parseQueryText, queryChips, type SearchQuery } from '@memex/core';
import { link } from '../../packages/core/src/testing/fixtures';
import type { MenuEntry } from '../components/cards/Menu';
import { deckFacetEntries, deckFacetOn } from './deckFacet';

const decks = [
  { id: 'd1', name: '[test] Dinner', color: '#0135E1' },
  { id: 'd2', name: '[test] Trips', color: '#7D9BFF' },
];

type Item = Extract<MenuEntry, { label: string; onSelect?: unknown }> & { checked?: boolean; onSelect: () => void };
const items = (entries: MenuEntry[]) => entries.filter((entry): entry is Item => entry.kind === undefined || entry.kind === 'item');
const pick = (query: SearchQuery, id: string) => {
  let next: SearchQuery | null = null;
  const entry = items(deckFacetEntries(query, decks, (q) => (next = q))).find((one) => one.id === id);
  entry?.onSelect();
  return next as SearchQuery | null;
};

describe('deckFacetEntries', () => {
  it('offers In any deck, No deck, then each deck', () => {
    const entries = deckFacetEntries(EMPTY_QUERY, decks, () => {});
    expect(entries.map((entry) => ('label' in entry ? entry.label : entry.kind))).toEqual(['In any deck', 'No deck', 'separator', '[test] Dinner', '[test] Trips']);
  });

  it('leaves the separator out when there are no decks', () => {
    expect(deckFacetEntries(EMPTY_QUERY, [], () => {}).map((entry) => entry.id)).toEqual(['any', 'none']);
  });

  it('No deck is in:loose, the Loose chip that was', () => {
    const next = pick(EMPTY_QUERY, 'none')!;
    expect(next.in).toBe('loose');
    expect(formatQueryParams(next).in).toBe('loose');
    expect(queryChips(next).map((chip) => chip.label)).toEqual(['No deck']);
    expect(deckFacetOn(next)).toBe(true);
  });

  it('checks No deck when the URL or the bar says in:loose', () => {
    const typed = parseQueryText('in:loose');
    const none = items(deckFacetEntries(typed, decks, () => {})).find((entry) => entry.id === 'none');
    expect(none?.checked).toBe(true);
  });

  it('No deck again turns it off', () => {
    expect(pick({ ...EMPTY_QUERY, in: 'loose' }, 'none')?.in).toBeNull();
  });

  it('No deck drops any picked deck, and a deck drops No deck', () => {
    expect(pick({ ...EMPTY_QUERY, decks: ['d1'] }, 'none')).toMatchObject({ in: 'loose', decks: [] });
    expect(pick({ ...EMPTY_QUERY, in: 'loose' }, 'd2')).toMatchObject({ in: null, decks: ['d2'] });
    expect(pick({ ...EMPTY_QUERY, in: 'deck' }, 'd1')).toMatchObject({ in: null, decks: ['d1'] });
  });

  it('In any deck replaces No deck', () => {
    expect(pick({ ...EMPTY_QUERY, in: 'loose' }, 'any')?.in).toBe('deck');
  });

  it('is off with nothing picked', () => {
    expect(deckFacetOn(EMPTY_QUERY)).toBe(false);
    expect(deckFacetOn({ ...EMPTY_QUERY, decks: ['d1'] })).toBe(true);
  });

  it('keeps in:loose filtering underneath', () => {
    const loose = linkToItem(link('loose'));
    const filed = linkToItem(link('filed'));
    const decksOf = (key: string) => (key === filed.key ? ['d1'] : []);
    const matches = compileQuery(parseQueryText('in:loose'), { decksOf });
    expect([loose, filed].filter(matches).map((item) => item.key)).toEqual([loose.key]);
  });
});
