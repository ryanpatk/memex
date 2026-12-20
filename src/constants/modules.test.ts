import { describe, expect, it } from 'vitest';
import { SHOW_INBOX, SHOW_SAVED_FACET, searchWithPane, toggleShow } from './modules';

describe('searchWithPane', () => {
  it('leaves To-Read keeping everything else Everything had', () => {
    const search = '?q=ramen&type=link&in=loose&sort=updated%3Adesc&view=list&show=read';
    const back = new URLSearchParams(searchWithPane(search, 'read', false));
    expect(back.get('show')).toBeNull();
    expect(back.get('q')).toBe('ramen');
    expect(back.get('type')).toBe('link');
    expect(back.get('in')).toBe('loose');
    expect(back.get('sort')).toBe('updated:desc');
    expect(back.get('view')).toBe('list');
  });

  it('turns To-Read on over the same search', () => {
    const on = new URLSearchParams(searchWithPane('?q=ramen&deck=dinner', 'read', true));
    expect(on.get('show')).toBe('read');
    expect(on.get('q')).toBe('ramen');
    expect(on.get('deck')).toBe('dinner');
  });

  it('toggles when no direction is given', () => {
    expect(searchWithPane('?show=read', 'read')).toBe('');
    expect(searchWithPane('', 'read')).toBe('?show=read');
  });

  it('is empty when nothing is left', () => {
    expect(searchWithPane('?show=read', 'read', false)).toBe('');
    expect(searchWithPane('', 'read', false)).toBe('');
  });

  it('agrees with toggleShow on the pane itself', () => {
    expect(toggleShow('read', 'read', false)).toBeNull();
    expect(new URLSearchParams(searchWithPane('?show=decks,read', 'read', true)).get('show')).toBe('read');
  });
});

describe('hidden for now', () => {
  it('keeps the Saved facet and the Inbox off', () => {
    expect(SHOW_SAVED_FACET).toBe(false);
    expect(SHOW_INBOX).toBe(false);
  });
});
