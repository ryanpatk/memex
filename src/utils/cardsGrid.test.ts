import { describe, expect, it } from 'vitest';
import { gridShowsJots, interleaveNewestFirst, jotMatches, toggleShownType } from './cardsGrid';
import { compactCardHeight, compactPostHeight, jotCardHeight, linesFor, linkCardHeight, pictureCardHeight, postCardHeight, taskCardHeight, textLines, withoutBlankLines } from './memoryCardEstimates';

describe('interleaveNewestFirst', () => {
  it('weaves two newest-first lists into one', () => {
    const items = [
      { key: 'link:1', at: '2026-11-16T10:00:00Z' },
      { key: 'note:2', at: '2026-11-14T10:00:00Z' },
    ];
    const jots = [
      { key: 'jot:a', at: '2026-11-15T10:00:00Z' },
      { key: 'jot:b', at: '2026-11-13T10:00:00Z' },
    ];
    expect(interleaveNewestFirst(items, jots)).toEqual(['link:1', 'jot:a', 'note:2', 'jot:b']);
  });

  it('copes with an empty side', () => {
    expect(interleaveNewestFirst([], [{ key: 'jot:a', at: '1' }])).toEqual(['jot:a']);
    expect(interleaveNewestFirst([{ key: 'x', at: '1' }], [])).toEqual(['x']);
  });
});

describe('gridShowsJots', () => {
  const base = { types: [], sources: [], tagIds: [], untagged: false, sortField: 'updated', sortDirection: 'desc' as const };
  it('shows jots in the default, unfiltered date order', () => {
    expect(gridShowsJots(base)).toBe(true);
    expect(gridShowsJots({ ...base, sortField: 'saved' })).toBe(true);
  });
  it('leaves them out of filtered or re-sorted views', () => {
    expect(gridShowsJots({ ...base, types: ['link'] })).toBe(false);
    expect(gridShowsJots({ ...base, sources: ['x'] })).toBe(false);
    expect(gridShowsJots({ ...base, sortField: 'title' })).toBe(false);
    expect(gridShowsJots({ ...base, sortDirection: 'asc' })).toBe(false);
  });
});

describe('jotMatches', () => {
  const jot = { body: 'Brass pulls, not black.', profile_id: 'kitchen' };
  it('follows the Space filter, including Unfiled', () => {
    expect(jotMatches(jot, [], '')).toBe(true);
    expect(jotMatches(jot, ['kitchen'], '')).toBe(true);
    expect(jotMatches(jot, ['kyoto'], '')).toBe(false);
    expect(jotMatches({ ...jot, profile_id: null }, ['unfiled'], '')).toBe(true);
  });
  it('matches the search, ignoring case', () => {
    expect(jotMatches(jot, [], 'BRASS')).toBe(true);
    expect(jotMatches(jot, [], 'copper')).toBe(false);
  });
});

describe('memory card estimates', () => {
  it('wraps more lines in narrower cards, within the clamp', () => {
    expect(linesFor(80, 300, 13.6, 4)).toBeGreaterThan(linesFor(80, 600, 13.6, 4));
    expect(linesFor(10000, 300, 13.6, 4)).toBe(4);
    expect(linesFor(0, 300, 13.6, 4)).toBe(1);
  });
  it('gives every card at least its label strip and padding', () => {
    expect(jotCardHeight(400, 5)).toBeGreaterThan(44 + 48);
    expect(taskCardHeight(400, 5, true)).toBeGreaterThan(taskCardHeight(400, 5, false) - 1);
    expect(pictureCardHeight(400, 1, 20)).toBeGreaterThan(pictureCardHeight(400, 0.5, 20));
  });
});

describe('toggleShownType', () => {
  const all = ['link', 'note', 'task'] as const;
  it('unticking one from all leaves the other two', () => {
    expect(toggleShownType(all, [], 'link')).toEqual(['note', 'task']);
  });
  it('ticking the last one back means all again', () => {
    expect(toggleShownType(all, ['note', 'task'], 'link')).toEqual([]);
  });
  it('unticking the only one means all again', () => {
    expect(toggleShownType(all, ['note'], 'note')).toEqual([]);
  });
});

describe('cards that say what was saved', () => {
  it('counts a post’s lines with its own line breaks, up to the clamp', () => {
    expect(textLines('one', 300, 8.7, 8)).toBe(1);
    expect(textLines('one\ntwo\nthree', 300, 8.7, 8)).toBe(3);
    expect(textLines('word '.repeat(400), 300, 8.7, 8)).toBe(8);
    expect(textLines('a\n'.repeat(40), 300, 8.7, 8)).toBe(8);
    expect(withoutBlankLines('one\n\n\ntwo\n \nthree')).toBe('one\ntwo\nthree');
  });

  it('a post grows with its words, its picture and the post it quotes, and stops at eight lines', () => {
    const short = postCardHeight(400, 'A few words.');
    expect(postCardHeight(400, 'word '.repeat(60))).toBeGreaterThan(short);
    expect(postCardHeight(400, 'word '.repeat(2000))).toBe(postCardHeight(400, 'word '.repeat(4000)));
    expect(postCardHeight(400, 'A few words.', { pictureRatio: 0.75 })).toBeGreaterThan(short);
    expect(postCardHeight(400, 'A few words.', { quoted: 'Quoted words.' })).toBeGreaterThan(short);
    // 12 + 12 + the 24px author line + 10 + one 24px line + 22 + the 44px label strip
    expect(short).toBe(148);
  });

  it('a Compact post’s thumbnail sits beside its words, or under them in a phone’s narrow columns', () => {
    const plain = compactPostHeight(240, 'A few words.');
    expect(compactPostHeight(240, 'A few words.', { hasPicture: true })).toBe(plain + 36); // 56px thumbnail beside one 20px line
    expect(compactPostHeight(170, 'A few words.', { hasPicture: true, narrow: true })).toBe(compactPostHeight(170, 'A few words.', { narrow: true }) + 62);
  });

  it('a page’s first words add up to three lines under the title (two in Compact)', () => {
    expect(linkCardHeight(400, 20, 500) - linkCardHeight(400, 20)).toBe(8 + 23 * 3);
    expect(pictureCardHeight(400, 1, 20, 30) - pictureCardHeight(400, 1, 20)).toBeCloseTo(8 + 23);
    expect(compactCardHeight(240, false, 20, 500) - compactCardHeight(240, false, 20)).toBe(4 + 18 * 2);
  });
});
