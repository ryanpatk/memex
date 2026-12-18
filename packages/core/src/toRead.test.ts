import { describe, expect, it } from 'vitest';
import { isToRead, selectToReadLinks, TO_READ_LIST, withToRead } from './toRead';
import { at, link } from './testing/fixtures';

describe('To-Read reading queue helpers', () => {
  it('detects whether a link is in To-Read', () => {
    expect(isToRead(link('1', { lists: [] }))).toBe(false);
    expect(isToRead(link('2', { lists: ['bookmarked'] }))).toBe(false);
    expect(isToRead(link('3', { lists: ['bookmarked', TO_READ_LIST] }))).toBe(true);
    expect(isToRead(null)).toBe(false);
  });

  it('adds and removes to-read without disturbing existing source lists', () => {
    expect(withToRead(['bookmarked', 'liked'], true)).toEqual(['bookmarked', 'liked', TO_READ_LIST]);
    expect(withToRead(['bookmarked', TO_READ_LIST], true)).toEqual(['bookmarked', TO_READ_LIST]);
    expect(withToRead(['bookmarked', TO_READ_LIST, 'saved'], false)).toEqual(['bookmarked', 'saved']);
    expect(withToRead(undefined, true)).toEqual([TO_READ_LIST]);
    expect(withToRead(undefined, false)).toEqual([]);
  });

  it('selects only To-Read links ordered newest updated first', () => {
    const older = link('a', { lists: [TO_READ_LIST], created_at: at(0), updated_at: at(10) });
    const newer = link('b', { lists: ['saved', TO_READ_LIST], created_at: at(5), updated_at: at(30) });
    const plain = link('c', { lists: ['saved'], created_at: at(40), updated_at: at(40) });
    expect(selectToReadLinks([older, plain, newer]).map((item) => item.id)).toEqual(['b', 'a']);
  });
});
