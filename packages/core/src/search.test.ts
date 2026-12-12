import { describe, expect, it } from 'vitest';
import { scoreFields, searchLinks, searchNotes, searchTasks, searchWords } from './search';
import { itemMatchesSearch } from './stream/items';
import type { LinkWithTag, NoteWithTags, TaskWithTags } from './types';

const link = (id: string, url: string, title?: string, description?: string, updated_at = '2026-01-01T00:00:00Z'): LinkWithTag =>
  ({ id, user_id: 'u', project_id: 'p', url, title, description, created_at: updated_at, updated_at }) as LinkWithTag;
const note = (id: string, title: string, body: string): NoteWithTags =>
  ({ id, user_id: 'u', title, body, order_index: 0, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', tags: [] }) as NoteWithTags;
const task = (id: string, title: string): TaskWithTags =>
  ({ id, user_id: 'u', title, is_done: false, order_index: 0, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', tags: [] }) as TaskWithTags;

const links = [
  link('a', 'https://example.com/guides/lime-plaster', 'Lime plaster vs. drywall'),
  link('b', 'https://plaster.example.org/', 'A trade directory'),
  link('c', 'https://example.net/kitchen', 'Kitchen ideas', 'Notes on tadelakt and lime plaster finishes'),
  link('d', 'https://example.net/cafe', 'Crème brûlée at home'),
  link('e', 'https://example.net/unplastered', 'The unplastered wall'),
];

describe('searchWords', () => {
  it('folds case and accents and splits on spaces', () => {
    expect(searchWords('  Crème   BRÛLÉE ')).toEqual(['creme', 'brulee']);
  });
});

describe('searchLinks', () => {
  it('needs two letters', () => {
    expect(searchLinks(links, 'l')).toEqual([]);
  });

  it('ranks a word in the title over the site, the address and the description', () => {
    expect(searchLinks(links, 'plaster').map((l) => l.id)).toEqual(['a', 'b', 'e', 'c']);
  });

  it('wants every word, in any order, across fields', () => {
    expect(searchLinks(links, 'plaster kitchen').map((l) => l.id)).toEqual(['c']);
    expect(searchLinks(links, 'drywall lime').map((l) => l.id)).toEqual(['a']);
    expect(searchLinks(links, 'plaster zebra')).toEqual([]);
  });

  it('ignores accents both ways', () => {
    expect(searchLinks(links, 'creme brulee').map((l) => l.id)).toEqual(['d']);
  });

  it('breaks ties by the most recently changed, and keeps to the limit', () => {
    const same = [link('old', 'https://example.com/1', 'Oak shelf', undefined, '2026-01-01T00:00:00Z'), link('new', 'https://example.com/2', 'Oak table', undefined, '2026-02-01T00:00:00Z')];
    expect(searchLinks(same, 'oak').map((l) => l.id)).toEqual(['new', 'old']);
    expect(searchLinks(same, 'oak', 1).map((l) => l.id)).toEqual(['new']);
  });

  it('finds a link with no title by its address', () => {
    expect(searchLinks([link('x', 'https://example.com/terrazzo-floors')], 'terrazzo').map((l) => l.id)).toEqual(['x']);
  });
});

describe('notes and tasks', () => {
  it('finds notes by title before body, markdown ignored', () => {
    const notes = [note('1', 'Shopping', 'Buy **grout** and sealer'), note('2', 'Grout colours', 'warm grey')];
    expect(searchNotes(notes, 'grout').map((n) => n.id)).toEqual(['2', '1']);
  });
  it('finds tasks by title', () => {
    expect(searchTasks([task('1', 'Call the electrician'), task('2', 'Order tile')], 'electr').map((t) => t.id)).toEqual(['1']);
  });
});

describe('scoreFields', () => {
  it('is 0 without words or without a match', () => {
    expect(scoreFields([], [{ text: 'a', start: 1, word: 1, inside: 1 }])).toBe(0);
    expect(scoreFields(['x'], [{ text: null, start: 1, word: 1, inside: 1 }])).toBe(0);
  });
});

describe('itemMatchesSearch (Cards)', () => {
  const item = { type: 'link' as const, id: 'a', key: 'link:a', link: links[0], tags: [], createdAt: '', updatedAt: '' };
  it('matches every word in any order, and everything for an empty query', () => {
    expect(itemMatchesSearch(item as never, 'drywall LIME')).toBe(true);
    expect(itemMatchesSearch(item as never, 'lime oak')).toBe(false);
    expect(itemMatchesSearch(item as never, '  ')).toBe(true);
  });
  it('still matches one letter (the field filters as you type)', () => {
    expect(itemMatchesSearch(item as never, 'l')).toBe(true);
  });
});
