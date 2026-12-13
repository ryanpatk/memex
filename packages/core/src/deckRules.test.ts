import { describe, expect, it } from 'vitest';
import { createDeckIndex, deckFollows, deckKindFor, deckLinkEntries, deckRule, deckSpaceId, deckSummary, deckSummaryParts, evaluateDeck, freezeRows } from './deckRules';
import { deckCounts, deckRows, decksOfLink } from './decks';
import { parseQueryText, serializeQuery } from './query';
import { linkToItem, noteToItem } from './stream/items';
import { link, note } from './testing/fixtures';
import type { DeckLink } from './types';

const rule = (text: string) => serializeQuery(parseQueryText(text));
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T12:00:00.000Z`;
const row = (deck_id: string, link_id: string, position: number, hidden = false): DeckLink => ({ id: `${deck_id}-${link_id}`, user_id: 'u', deck_id, link_id, position, hidden, created_at: day(1) });

const items = [
  linkToItem(link('r1', { title: 'Ramen one', created_at: day(1) })),
  linkToItem(link('r2', { title: 'Ramen two', created_at: day(3) })),
  linkToItem(link('r3', { title: 'Ramen three', created_at: day(2) })),
  linkToItem(link('tile', { title: 'Tile ideas', created_at: day(4) })),
  linkToItem(link('paint', { title: 'Paint colours', created_at: day(5) })),
  noteToItem(note('n1', { title: 'Ramen notes', created_at: day(6) })),
];
const keys = (contents: { entries: { key: string }[] }) => contents.entries.map((entry) => entry.key);

describe('a deck’s rule', () => {
  it('is null for a hand-picked deck', () => {
    expect(deckRule({})).toBeNull();
    expect(deckRule({ query: null })).toBeNull();
    expect(deckRule({ query: {} })).toBeNull();
    expect(deckKindFor(null)).toBe('manual');
    expect(deckKindFor(rule('ramen'))).toBe('smart');
  });

  it('remembers the space a deck was made from', () => {
    expect(deckSpaceId({ query: { filters: { spaces: ['s1'] } } })).toBe('s1');
    expect(deckSpaceId({ query: null, layout: { from_space: 's2' } })).toBe('s2');
    expect(deckSpaceId({ query: rule('ramen') })).toBeNull();
    expect(deckSpaceId({ query: { filters: { spaces: ['unfiled'] } } })).toBeNull();
  });
});

describe('evaluateDeck', () => {
  it('a hand-picked deck shows its rows in order, and nothing else', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D' }, rows: [row('d', 'tile', 2), row('d', 'r1', 1), row('other', 'paint', 1)], items });
    expect(keys(contents)).toEqual(['link:r1', 'link:tile']);
    expect(contents).toMatchObject({ rule: null, added: 2, hidden: 0 });
    expect(contents.entries.every((entry) => entry.origin === 'added')).toBe(true);
  });

  it('a rule deck shows its matches, newest saved first, notes included', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen') }, rows: [], items });
    expect(keys(contents)).toEqual(['note:n1', 'link:r2', 'link:r3', 'link:r1']);
    expect(contents.entries.every((entry) => entry.origin === 'rule')).toBe(true);
  });

  it('rule + added − hidden: hand-placed first in their order, then the matches, without the hidden', () => {
    const rows = [row('d', 'paint', 2), row('d', 'r1', 1), row('d', 'r2', 0, true)];
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen type:link') }, rows, items });
    expect(keys(contents)).toEqual(['link:r1', 'link:paint', 'link:r3']);
    expect(contents.entries.map((entry) => entry.origin)).toEqual(['added', 'added', 'rule']);
    expect(contents).toMatchObject({ added: 2, hidden: 1, hiddenIds: ['r2'] });
  });

  it('a hidden row for something the rule no longer matches isn’t counted', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen type:link') }, rows: [row('d', 'tile', 0, true)], items });
    expect(contents.hidden).toBe(0);
    expect(keys(contents)).toEqual(['link:r2', 'link:r3', 'link:r1']);
  });

  it('a hidden row in a hand-picked deck shows nothing', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D' }, rows: [row('d', 'r1', 1), row('d', 'r2', 0, true)], items });
    expect(keys(contents)).toEqual(['link:r1']);
    expect(contents.hidden).toBe(0);
  });

  it('skips deleted links and ones not saved yet', () => {
    const withTemp = [...items, linkToItem(link('temp-1', { title: 'Ramen pending' }))];
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen type:link') }, rows: [row('d', 'gone', 1), row('d', 'temp-1', 2)], items: withTemp });
    expect(keys(contents)).toEqual(['link:r2', 'link:r3', 'link:r1']);
  });

  it('leads the matches with a space’s pins', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen type:link') }, rows: [], items, lead: ['r1', 'r3'] });
    expect(keys(contents)).toEqual(['link:r1', 'link:r3', 'link:r2']);
  });

  it('lists only the links for opening, copying and sharing', () => {
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen') }, rows: [], items });
    expect(deckLinkEntries(contents).map((entry) => entry.item.id)).toEqual(['r2', 'r3', 'r1']);
  });
});

describe('the header, in plain words', () => {
  const summary = (query: unknown, rows: DeckLink[]) => deckSummary(evaluateDeck({ deck: { id: 'd', name: 'D', query }, rows, items }));

  it('says what a deck follows, what was added and what is hidden', () => {
    expect(summary(rule('ramen'), [])).toBe('Follows “ramen”');
    expect(summary(rule('ramen'), [row('d', 'tile', 1), row('d', 'paint', 2), row('d', 'r1', 0, true)])).toBe('Follows “ramen” · 2 added · 1 hidden');
  });

  it('comes in two parts, the rule and the counts after it', () => {
    const parts = (query: unknown, rows: DeckLink[]) => deckSummaryParts(evaluateDeck({ deck: { id: 'd', name: 'D', query }, rows, items }));
    expect(parts(rule('ramen'), [row('d', 'tile', 1), row('d', 'r1', 0, true)])).toEqual({ lead: 'Follows “ramen”', counts: ['1 added', '1 hidden'] });
    expect(parts(rule('ramen'), [])).toEqual({ lead: 'Follows “ramen”', counts: [] });
    expect(parts(null, [row('d', 'tile', 1)])).toEqual({ lead: 'Hand-picked', counts: ['1 card'] });
  });

  it('says a hand-picked deck is one, and how many cards', () => {
    expect(summary(null, [row('d', 'tile', 1)])).toBe('Hand-picked · 1 card');
    expect(summary(null, [])).toBe('Hand-picked · 0 cards');
  });

  it('gives a tile its line', () => {
    expect(deckFollows({ query: rule('site:a.com') })).toBe('Follows a.com');
    expect(deckFollows({ query: null })).toBeNull();
  });
});

describe('freeze', () => {
  it('turns what the rule shows into rows, in order, after the hand-placed ones', () => {
    const rows = [row('d', 'paint', 4), row('d', 'r2', 0, true)];
    const contents = evaluateDeck({ deck: { id: 'd', name: 'D', query: rule('ramen') }, rows, items });
    const frozen = freezeRows(contents, rows, 'd');
    expect(frozen).toEqual([
      { link_id: 'r3', position: 5 },
      { link_id: 'r1', position: 6 },
    ]);
    // With the rule gone and those rows written, the deck shows the same links (the note has no row)
    const after = evaluateDeck({ deck: { id: 'd', name: 'D', query: null }, rows: [...rows, ...frozen.map((entry) => row('d', entry.link_id, entry.position))], items });
    expect(keys(after)).toEqual(['link:paint', 'link:r3', 'link:r1']);
    expect(keys(after)).toEqual(keys(contents).filter((key) => key.startsWith('link:')));
  });

  it('adds nothing to a hand-picked deck', () => {
    const rows = [row('d', 'paint', 1)];
    expect(freezeRows(evaluateDeck({ deck: { id: 'd', name: 'D' }, rows, items }), rows, 'd')).toEqual([]);
  });
});

describe('hidden rows and the older helpers', () => {
  const rows = [row('d', 'r1', 1), row('d', 'r2', 0, true), row('e', 'r2', 1)];
  it('aren’t in a deck', () => {
    expect(deckRows(rows, 'd').map((entry) => entry.link_id)).toEqual(['r1']);
    expect(deckCounts(rows, new Set(['r1', 'r2'])).get('d')).toBe(1);
    expect(decksOfLink(rows, 'r2')).toEqual(['e']);
  });
});

describe('createDeckIndex', () => {
  const decks = [
    { id: 'hand', name: 'Hand picked' },
    { id: 'ramen', name: 'Ramen night', query: rule('ramen type:link') },
    { id: 'both', name: 'Dinner', query: rule('deck:"ramen night"') },
    { id: 'loose', name: 'Loose ends', query: rule('in:loose type:link') },
    { id: 'selfish', name: 'Selfish', query: rule('deck:selfish') },
    { id: 'ring-a', name: 'Ring A', query: rule('deck:"ring b"') },
    { id: 'ring-b', name: 'Ring B', query: rule('deck:"ring a"') },
  ];
  const rows = [row('hand', 'tile', 1), row('ramen', 'r1', 0, true)];
  const index = createDeckIndex({ decks, rows, items });

  it('works out each deck', () => {
    expect(keys(index.contents('hand'))).toEqual(['link:tile']);
    expect(keys(index.contents('ramen'))).toEqual(['link:r2', 'link:r3']);
    expect(index.contents('nope').entries).toEqual([]);
  });

  it('a rule can follow another deck', () => {
    expect(keys(index.contents('both'))).toEqual(['link:r2', 'link:r3']);
  });

  it('says which decks a card is in right now', () => {
    expect(index.decksOf('link:tile')).toEqual(['hand']);
    expect([...index.decksOf('link:r2')].sort()).toEqual(['both', 'ramen']);
    // A deck of loose cards doesn't make its cards any less loose
    expect(index.decksOf('link:r1')).toEqual([]);
    expect(index.deckHas('loose', 'link:r1')).toBe(true);
    expect(index.deckHas('ramen', 'link:r1')).toBe(false);
  });

  it('finds a deck by id, then by name: exact, starting with, containing', () => {
    expect(index.resolveDeck('ramen')).toEqual(['ramen']);
    expect(index.resolveDeck('DINNER')).toEqual(['both']);
    expect(index.resolveDeck('ring')).toEqual(['ring-a', 'ring-b']);
    expect(index.resolveDeck('ends')).toEqual(['loose']);
    expect(index.resolveDeck('zzz')).toEqual([]);
  });

  it('never loops on a rule that names itself or a ring', () => {
    expect(index.contents('selfish').entries).toEqual([]);
    expect(index.contents('ring-a').entries).toEqual([]);
    expect(index.contents('ring-b').entries).toEqual([]);
  });

  it('“loose” means in no other deck', () => {
    // paint is in nothing else; r1 is hidden from the ramen deck, so it's loose too
    expect(keys(index.contents('loose')).sort()).toEqual(['link:paint', 'link:r1']);
  });

  it('leads a space’s deck with that space’s pins', () => {
    const spaced = createDeckIndex({
      decks: [{ id: 's', name: 'Space', query: { filters: { spaces: ['s1'] } } }],
      rows: [],
      items,
      spacesOf: (key) => (key.startsWith('link:r') ? ['s1'] : []),
      pinsOf: (spaceId) => (spaceId === 's1' ? ['r1'] : []),
    });
    expect(keys(spaced.contents('s'))).toEqual(['link:r1', 'link:r2', 'link:r3']);
  });
});

describe('a rule about who posted (link content)', () => {
  const posts = [
    // The handle from the fetched author
    linkToItem(link('p1', { url: 'https://x.com/i/web/status/101', title: 'Lee Sample (@lee_sample) on X', source: 'x', excerpt: 'Three thin coats.', content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'Lee_Sample' } }, created_at: day(3) })),
    // An older row: only its address says who
    linkToItem(link('p2', { url: 'https://twitter.com/lee_sample/status/102', title: 'Lee Sample (@lee_sample) on X', description: 'An older post.', created_at: day(2) })),
    linkToItem(link('p3', { url: 'https://x.com/sam_invented/status/103', title: 'Sam Invented (@sam_invented) on X', source: 'x', excerpt: 'A good tool disappears.', content_meta: { kind: 'x-post', author: { handle: 'sam_invented' } }, created_at: day(4) })),
    linkToItem(link('page', { url: 'https://example.test/lee_sample', title: 'About lee_sample', created_at: day(5) })),
    noteToItem(note('n9', { title: 'lee_sample said', created_at: day(6) })),
  ];

  it('from:@handle follows that author’s posts, new rows and old', () => {
    const deck = { id: 'd', name: 'Lee', query: rule('from:@lee_sample') };
    const contents = evaluateDeck({ deck, rows: [], items: posts });
    expect(keys(contents)).toEqual(['link:p1', 'link:p2']);
    expect(deckSummary(contents)).toBe('Follows from @lee_sample');
    expect(deckFollows(deck)).toBe('Follows from @lee_sample');
    // The @ is optional and case doesn't matter
    expect(keys(evaluateDeck({ deck: { id: 'd', name: 'Lee', query: rule('from:LEE_SAMPLE') }, rows: [], items: posts }))).toEqual(['link:p1', 'link:p2']);
  });

  it('type:post follows every post and nothing else; hidden and added still apply', () => {
    const deck = { id: 'd', name: 'Posts', query: rule('type:post') };
    expect(keys(evaluateDeck({ deck, rows: [], items: posts }))).toEqual(['link:p3', 'link:p1', 'link:p2']);
    const contents = evaluateDeck({ deck, rows: [row('d', 'page', 1), row('d', 'p3', 0, true)], items: posts });
    expect(keys(contents)).toEqual(['link:page', 'link:p1', 'link:p2']);
    expect(deckSummary(contents)).toBe(`${deckFollows(deck)} · 1 added · 1 hidden`);
  });

  it('a word with from: narrows by the post’s text', () => {
    const deck = { id: 'd', name: 'Coats', query: rule('coats from:@lee_sample') };
    const contents = evaluateDeck({ deck, rows: [], items: posts });
    expect(keys(contents)).toEqual(['link:p1']);
    expect(deckSummaryParts(contents).lead).toBe('Follows “coats” · from @lee_sample');
  });

  it('the rule survives being stored and read back', () => {
    const stored = JSON.parse(JSON.stringify(rule('from:@lee_sample type:post')));
    expect(keys(evaluateDeck({ deck: { id: 'd', name: 'D', query: stored }, rows: [], items: posts }))).toEqual(['link:p1', 'link:p2']);
  });
});
