import { describe, expect, it } from 'vitest';
import { applyChanges, type AppliedChange } from './changes';
import { createMemoryRepository } from './memory';
import { createDemoData } from './memory/demoData';
import { isOnToRead, isReadFromList, readItems, toReadChange, toReadItems, toReadSnapshot, type ToReadFields } from './toRead';
import type { Link } from './types';

const link = (id: string, fields: ToReadFields = {}) => ({ id, ...fields });

describe('To-Read', () => {
  it('treats a missing column the same as not on the list', () => {
    expect(isOnToRead({})).toBe(false);
    expect(isOnToRead({ to_read_at: null, read_at: null })).toBe(false);
    expect(isOnToRead({ read_at: '2026-12-01T00:00:00.000Z' })).toBe(false);
    expect(toReadItems([link('a'), link('b', { to_read_at: null })])).toEqual([]);
  });

  it('is on the list only while it is unread', () => {
    expect(isOnToRead({ to_read_at: '2026-12-01T00:00:00.000Z' })).toBe(true);
    expect(isOnToRead({ to_read_at: '2026-12-01T00:00:00.000Z', read_at: null })).toBe(true);
    expect(isOnToRead({ to_read_at: '2026-12-01T00:00:00.000Z', read_at: '2026-12-02T00:00:00.000Z' })).toBe(false);
  });

  it('orders the open list by when it was added, oldest first', () => {
    const rows = [
      link('new', { to_read_at: '2026-12-03T00:00:00.000Z' }),
      link('read', { to_read_at: '2026-11-01T00:00:00.000Z', read_at: '2026-12-01T00:00:00.000Z' }),
      link('old', { to_read_at: '2026-12-01T00:00:00.000Z' }),
      link('mid', { to_read_at: '2026-12-02T00:00:00.000Z' }),
      link('plain'),
    ];
    expect(toReadItems(rows).map((row) => row.id)).toEqual(['old', 'mid', 'new']);
  });

  it('the fixture list is three unread links, oldest addition first, and a read one stays off it', () => {
    const data = createDemoData(Date.parse('2026-12-17T18:00:00.000Z'));
    expect(toReadItems(data.links).map((row) => row.id)).toEqual(['ln-4', 'ln-6', 'ln-21']);
    const read = data.links.find((row) => row.id === 'ln-15');
    expect(read?.to_read_at).toEqual(expect.any(String));
    expect(read?.read_at).toEqual(expect.any(String));
    expect(isOnToRead(read!)).toBe(false);
  });
});

const at = '2026-12-17T18:00:00.000Z';
const asFields = (fields: ToReadFields): AppliedChange['fields'] => ({ ...fields });
const quiet = (key: string, fields: AppliedChange['fields']): AppliedChange => ({
  table: 'links',
  key,
  kind: 'update',
  fields,
  at,
  quiet: true,
});

describe('To-Read writes', () => {
  const base = (): Link[] => [
    {
      id: 'old',
      user_id: 'u',
      project_id: 'p',
      url: 'https://example.test/old',
      title: 'Already there',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
      order_index: 0,
    },
  ];

  it('add, mark read and remove show at once, and a title edit does not clear the list', () => {
    let rows = base();
    rows = applyChanges('links', rows, [quiet('old', asFields(toReadChange('add', '2026-12-02T00:00:00.000Z')))]);
    expect(toReadItems(rows).map((row) => row.id)).toEqual(['old']);
    expect(rows[0].updated_at).toBe('2026-12-01T00:00:00.000Z');
    rows = applyChanges('links', rows, [quiet('old', { title: 'Renamed' })]);
    expect(rows[0]).toMatchObject({ title: 'Renamed', to_read_at: '2026-12-02T00:00:00.000Z' });
    rows = applyChanges('links', rows, [quiet('old', asFields(toReadChange('read', '2026-12-03T00:00:00.000Z')))]);
    expect(toReadItems(rows)).toEqual([]);
    expect(rows[0]).toMatchObject({ to_read_at: '2026-12-02T00:00:00.000Z', read_at: '2026-12-03T00:00:00.000Z' });
    rows = applyChanges('links', rows, [quiet('old', asFields(toReadChange('add', '2026-12-04T00:00:00.000Z')))]);
    expect(toReadItems(rows).map((row) => row.id)).toEqual(['old']);
    expect(rows[0].read_at).toBeNull();
    rows = applyChanges('links', rows, [quiet('old', asFields(toReadChange('remove', at)))]);
    expect(isOnToRead(rows[0])).toBe(false);
    expect(rows[0].to_read_at).toBeNull();
    expect(rows[0].read_at).toBeNull();
  });

  it('fixture mode keeps the timestamps', async () => {
    const data = createDemoData(Date.parse(at));
    const repo = createMemoryRepository(data);
    await repo.links.update('ln-1', toReadChange('add', '2026-12-10T00:00:00.000Z'));
    const added = (await repo.links.getAll()).find((row) => row.id === 'ln-1');
    expect(added).toMatchObject({ to_read_at: '2026-12-10T00:00:00.000Z', read_at: null });
    await repo.links.update('ln-1', toReadChange('read', '2026-12-11T00:00:00.000Z'));
    const read = (await repo.links.getAll()).find((row) => row.id === 'ln-1');
    expect(isOnToRead(read!)).toBe(false);
    expect(read?.to_read_at).toBe('2026-12-10T00:00:00.000Z');
  });
});

describe('read items', () => {
  it('keeps what a list has read, newest read first, and leaves history off', () => {
    const rows = [
      { id: 'a', to_read_at: '2026-12-01T00:00:00.000Z', read_at: '2026-12-02T00:00:00.000Z' },
      { id: 'b', to_read_at: '2026-12-01T00:00:00.000Z', read_at: '2026-12-05T00:00:00.000Z' },
      { id: 'c', to_read_at: null, read_at: '2026-12-06T00:00:00.000Z' },
      { id: 'd', to_read_at: '2026-12-01T00:00:00.000Z', read_at: null },
      { id: 'e' },
    ];
    expect(readItems(rows).map((row) => row.id)).toEqual(['b', 'a']);
    expect(rows.filter(isReadFromList).map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('snapshots both fields, missing as null, so an Undo restores them exactly', () => {
    expect(toReadSnapshot({})).toEqual({ to_read_at: null, read_at: null });
    expect(toReadSnapshot({ to_read_at: 'x' })).toEqual({ to_read_at: 'x', read_at: null });
  });
});
