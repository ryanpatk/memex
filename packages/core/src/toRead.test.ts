import { describe, expect, it } from 'vitest';
import type { LinkWithTag } from './types';
import { isRead, isToRead, readingList, withRead, withToRead } from './toRead';

const link = (id: string, created_at: string, lists: string[] = []): LinkWithTag =>
  ({ id, url: `https://example.com/${id}`, title: id, created_at, updated_at: created_at, lists }) as unknown as LinkWithTag;

describe('To-Read', () => {
  it('reads the list from lists', () => {
    expect(isToRead(link('a', '2026-01-01', ['bookmarked']))).toBe(false);
    expect(isToRead(link('a', '2026-01-01', ['to-read']))).toBe(true);
    expect(isRead(link('a', '2026-01-01', ['to-read']))).toBe(false);
    expect(isRead(link('a', '2026-01-01', ['to-read', 'read']))).toBe(true);
    // `read` alone (say, a source's own list) is not this list
    expect(isRead(link('a', '2026-01-01', ['read']))).toBe(false);
    expect(isToRead({ lists: null })).toBe(false);
  });

  it('puts on and takes off without touching a source’s lists', () => {
    expect(withToRead(['bookmarked'], true)).toEqual(['bookmarked', 'to-read']);
    expect(withToRead(['bookmarked', 'to-read'], true)).toEqual(['bookmarked', 'to-read']);
    expect(withToRead(['bookmarked', 'to-read', 'read'], false)).toEqual(['bookmarked']);
    expect(withToRead(undefined, true)).toEqual(['to-read']);
  });

  it('marks read and unread, keeping the link on the list', () => {
    expect(withRead(['liked'], true)).toEqual(['liked', 'to-read', 'read']);
    expect(withRead(['to-read', 'read'], false)).toEqual(['to-read']);
    expect(withRead(null, false)).toEqual(['to-read']);
  });

  it('splits read from unread, newest first', () => {
    const list = readingList([
      link('old', '2026-01-01T00:00:00Z', ['to-read']),
      link('new', '2026-03-01T00:00:00Z', ['to-read']),
      link('done', '2026-02-01T00:00:00Z', ['to-read', 'read']),
      link('other', '2026-04-01T00:00:00Z'),
    ]);
    expect(list.unread.map((l) => l.id)).toEqual(['new', 'old']);
    expect(list.read.map((l) => l.id)).toEqual(['done']);
  });
});
