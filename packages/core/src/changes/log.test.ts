import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyChanges, createChangeLog, createChangeSender, filingKey, fingerprint, type Change, type ChangeLogOptions, type ChangeStorage, type ChangeTable } from '.';
import { createMemoryRepository, type MemoryData } from '../memory';

/*
 * The change log: on screen at once, sent behind it, in order, combined,
 * kept until it's on the server, and rolled back by being taken out.
 */

const offline = () => new TypeError('Failed to fetch');
const serverError = () => Object.assign(new Error('upstream'), { status: 503 });
const refusal = () => Object.assign(new Error('not allowed'), { code: '42501', status: 403 });

type Row = Record<string, unknown>;

const disk = (): ChangeStorage & { kept: Map<string, Change> } => {
  const kept = new Map<string, Change>();
  return { kept, load: () => [...kept.values()], put: (c) => void kept.set(c.id, JSON.parse(JSON.stringify(c)) as Change), remove: (id) => void kept.delete(id) };
};

const setUp = (over: Partial<ChangeLogOptions> = {}, base: Partial<Record<ChangeTable, Row[]>> = {}) => {
  let n = 0;
  const rows: Partial<Record<ChangeTable, Row[]>> = { ...base };
  const sent: Change[] = [];
  const send = vi.fn(async (change: Change): Promise<unknown> => void sent.push(change));
  const log = createChangeLog({
    send,
    newId: () => `c${(n += 1)}`,
    random: () => 0.5,
    onConfirmed: (change) => {
      (Object.keys(rows) as ChangeTable[]).forEach((table) => { rows[table] = applyChanges(table, rows[table]!, [change]); });
    },
    ...over,
  });
  log.setOwner('u');
  /** What the screen shows. */
  const shown = (table: ChangeTable) => applyChanges(table, rows[table] ?? [], log.view(table));
  return { log, send, sent, rows, shown, what: () => sent.map((c) => `${c.kind} ${c.table} ${c.key}`) };
};

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z') }));
afterEach(() => void vi.useRealTimers());
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

describe('on screen at once', () => {
  it('shows a change before anything is sent, and the same thing after', async () => {
    const t = setUp({}, { tasks: [{ id: 'a', title: 'A', is_done: false }] });
    t.log.create('tasks', 'b', { id: 'b', title: 'B' });
    t.log.update('tasks', 'a', { is_done: true });
    expect(t.send).not.toHaveBeenCalled();
    expect(t.shown('tasks')).toMatchObject([{ id: 'b', title: 'B', save_state: 'saving' }, { id: 'a', is_done: true }]);
    await settle();
    expect(t.what()).toEqual(['create tasks b', 'update tasks a']);
    expect(t.log.status()).toEqual({ pending: 0, stalled: false, failed: 0 });
    expect(t.shown('tasks')).toMatchObject([{ id: 'b', title: 'B' }, { id: 'a', is_done: true }]);
    expect(t.shown('tasks')[0]).not.toHaveProperty('save_state');
  });

  it('keeps every row nothing happened to, and the list when nothing happened at all', () => {
    const rows = [{ id: 'a' }, { id: 'b' }];
    const t = setUp({}, { notes: rows });
    expect(t.shown('notes')).toBe(rows);
    t.log.update('notes', 'a', { title: 'x' });
    expect(t.shown('notes')[1]).toBe(rows[1]);
    const view = t.log.view('notes');
    t.log.update('links', 'z', { title: 'elsewhere' });
    expect(t.log.view('notes')).toBe(view);
  });

  it('deleting a space takes what was filed there and the jots written in it', () => {
    const t = setUp({}, {
      spaces: [{ id: 's', created_at: '' }],
      jots: [{ id: 'j1', profile_id: 's' }, { id: 'j2', profile_id: null }],
      spaceLinks: [{ profile_id: 's', link_id: 'l' }, { profile_id: 't', link_id: 'l' }],
    });
    t.log.remove('spaces', 's');
    expect(t.shown('spaces')).toEqual([]);
    expect(t.shown('jots').map((j) => j.id)).toEqual(['j2']);
    expect(t.shown('spaceLinks')).toEqual([{ profile_id: 't', link_id: 'l' }]);
  });

  it('keeps spaces in their order', () => {
    const t = setUp({}, { spaces: [{ id: 'a', position: 1, created_at: '' }, { id: 'b', position: 2, created_at: '' }] });
    t.log.update('spaces', 'b', { position: 0 });
    expect(t.shown('spaces').map((s) => s.id)).toEqual(['b', 'a']);
  });
});

describe('combined', () => {
  it('sends only where quick edits ended up', async () => {
    const t = setUp({}, { tasks: [{ id: 'a' }] });
    ['o', 'on', 'one'].forEach((title) => t.log.update('tasks', 'a', { title }));
    t.log.update('tasks', 'a', { is_done: true });
    t.log.update('tasks', 'a', { is_done: false });
    await settle();
    expect(t.sent.map((c) => c.fields)).toEqual([{ title: 'one', is_done: false }]);
  });

  it('an edit to something not sent yet is part of making it; deleting it sends nothing', async () => {
    const t = setUp({}, { notes: [], spaceNotes: [] });
    t.log.create('notes', 'n', { id: 'n', title: 'a', body: '' });
    t.log.create('spaceNotes', filingKey('s', 'n'), { profile_id: 's', note_id: 'n' });
    t.log.update('notes', 'n', { body: 'text' });
    expect(t.shown('notes')[0]).toMatchObject({ title: 'a', body: 'text', save_state: 'saving' });
    t.log.create('notes', 'm', { id: 'm' });
    t.log.create('spaceNotes', filingKey('s', 'm'), { profile_id: 's', note_id: 'm' });
    t.log.remove('notes', 'm');
    await settle();
    expect(t.what()).toEqual(['create notes n', 'create spaceNotes s n']);
    expect(t.sent[0].fields).toMatchObject({ title: 'a', body: 'text' });
  });

  it('an edit made while the one before is on its way goes after it', async () => {
    let done!: () => void;
    const t = setUp({}, { notes: [{ id: 'n' }] });
    t.send.mockImplementationOnce((c) => new Promise<void>((r) => { t.sent.push(c); done = r; }));
    t.log.update('notes', 'n', { body: '1' });
    await settle();
    t.log.update('notes', 'n', { body: '2' });
    t.log.update('notes', 'n', { body: '3' });
    expect(t.shown('notes')[0].body).toBe('3');
    done();
    await settle();
    expect(t.sent.map((c) => c.fields.body)).toEqual(['1', '3']);
    expect(t.shown('notes')[0].body).toBe('3');
  });

  it('in and out of a space ends where you left it', async () => {
    const t = setUp({}, { spaceLinks: [{ profile_id: 's', link_id: 'l' }] });
    const key = filingKey('s', 'l');
    t.log.remove('spaceLinks', key);
    t.log.create('spaceLinks', key, { profile_id: 's', link_id: 'l' });
    t.log.remove('spaceLinks', key);
    expect(t.shown('spaceLinks')).toEqual([]);
    await settle();
    expect(t.what()).toEqual(['delete spaceLinks s l']);
    t.log.create('spaceLinks', key, { profile_id: 's', link_id: 'l', is_super_favorite: true });
    expect(t.shown('spaceLinks')).toHaveLength(1);
  });
});

describe('in order', () => {
  it('a space before what goes in it, even when an earlier edit is joined by a later one', async () => {
    const t = setUp({}, { jots: [{ id: 'j', profile_id: null }], spaces: [] });
    t.log.update('jots', 'j', { body: 'edited' });
    t.log.create('spaces', 's', { id: 's', name: 'New', created_at: '' });
    t.log.update('jots', 'j', { profile_id: 's' });
    await settle();
    expect(t.what()).toEqual(['create spaces s', 'update jots j']);
    expect(t.sent[1].fields).toEqual({ body: 'edited', profile_id: 's' });
  });

  it('a newer link never overtakes one that’s waiting', async () => {
    let down = true;
    const t = setUp({}, { links: [] });
    t.send.mockImplementation(async (c) => { if (down) throw offline(); t.sent.push(c); });
    t.log.create('links', '1', { id: '1' });
    await settle();
    down = false;
    t.log.create('links', '2', { id: '2' });
    await settle();
    expect(t.what()).toEqual(['create links 1', 'create links 2']);
  });

  it('one the server chokes on doesn’t hold up the rest', async () => {
    const t = setUp({}, { notes: [{ id: 'a' }, { id: 'b' }] });
    t.send.mockImplementationOnce(async () => { throw serverError(); });
    t.log.update('notes', 'a', { body: 'A' });
    t.log.update('notes', 'b', { body: 'B' });
    await settle();
    expect(t.what()).toEqual(['update notes b']);
    expect(t.log.stateOf('notes', 'a')).toBe('retrying');
    await settle(20_000);
    expect(t.what()).toEqual(['update notes b', 'update notes a']);
  });
});

describe('when it can’t be sent', () => {
  it('offline: stays on screen, says so, goes by itself later', async () => {
    let down = true;
    const t = setUp({}, { tasks: [{ id: 'a', is_done: false }] });
    t.send.mockImplementation(async (c) => { if (down) throw offline(); t.sent.push(c); });
    t.log.update('tasks', 'a', { is_done: true });
    await settle();
    expect(t.log.status()).toEqual({ pending: 1, stalled: true, failed: 0 });
    expect(t.shown('tasks')[0].is_done).toBe(true);
    down = false;
    await settle(20_000);
    expect(t.what()).toEqual(['update tasks a']);
    expect(t.log.status().pending).toBe(0);
  });

  it('remembers what it tried to send, for telling its own edit from another device’s', async () => {
    let down = true;
    const t = setUp({}, { notes: [{ id: 'n', body: 'old' }] });
    t.send.mockImplementation(async (c) => { if (down) throw offline(); t.sent.push(c); });
    t.log.update('notes', 'n', { body: 'first' }, { base: { body: fingerprint('old') } });
    await settle();
    t.log.update('notes', 'n', { body: 'second' }, { base: { body: fingerprint('first') } });
    down = false;
    await settle(20_000);
    expect(t.sent).toMatchObject([{ fields: { body: 'second' }, base: { body: fingerprint('old') }, tried: [fingerprint('first')] }]);
  });

  it('refused, rolled back: everything is as it was', async () => {
    const rows = [{ id: 'a' }, { id: 'b' }];
    const t = setUp({ onRefused: () => 'drop' }, { links: rows });
    t.send.mockImplementation(async () => { throw refusal(); });
    t.log.remove('links', 'a');
    expect(t.shown('links')).toEqual([{ id: 'b' }]);
    await settle();
    expect(t.shown('links')).toBe(rows);
    expect(t.log.status().pending).toBe(0);
  });

  it('refused, kept: waits for Retry, and what needs it waits too', async () => {
    let no = true;
    const t = setUp({}, { notes: [], spaceNotes: [], tasks: [] });
    t.send.mockImplementation(async (c) => { if (no && c.table === 'notes') throw refusal(); t.sent.push(c); });
    t.log.create('notes', 'n', { id: 'n' });
    t.log.create('spaceNotes', filingKey('s', 'n'), { profile_id: 's', note_id: 'n' });
    t.log.create('tasks', 't', { id: 't' });
    await settle();
    expect(t.what()).toEqual(['create tasks t']);
    expect(t.shown('notes')[0]).toMatchObject({ save_state: 'failed' });
    no = false;
    await t.log.retry({ table: 'notes', key: 'n' });
    expect(t.what()).toEqual(['create tasks t', 'create notes n', 'create spaceNotes s n']);
  });

  it('can be given up on, with what was filed along with it', async () => {
    const t = setUp({}, { notes: [], spaceNotes: [] });
    t.send.mockImplementation(async () => { throw refusal(); });
    t.log.create('notes', 'n', { id: 'n' });
    t.log.create('spaceNotes', filingKey('s', 'n'), { profile_id: 's', note_id: 'n' });
    await settle();
    expect(t.log.discard('notes', 'n')).toBe(true);
    expect(t.shown('notes')).toEqual([]);
    expect(t.shown('spaceNotes')).toEqual([]);
    expect(t.log.status().pending).toBe(0);
  });

  it('survives a reload, for whoever made it', async () => {
    const storage = disk();
    const before = setUp({ storage, send: async () => { throw offline(); } });
    before.log.update('notes', 'n', { body: 'kept' });
    before.log.remove('tasks', 't');
    await settle();
    expect(storage.kept.size).toBe(2);
    before.log.setOwner(null); // the tab closes

    const stranger = setUp({ storage: { ...storage, put: () => {}, remove: () => {} } });
    stranger.log.setOwner('someone-else');
    await settle();
    expect(stranger.sent).toEqual([]);
    expect(stranger.log.status().pending).toBe(0);

    const after = setUp({ storage }, { notes: [{ id: 'n', body: 'old' }] });
    await settle(1);
    expect(after.shown('notes')[0].body).toBe('kept');
    await settle(20_000);
    expect(after.what()).toEqual(['update notes n', 'delete tasks t']);
    expect(storage.kept.size).toBe(0);
  });

  it('a request that never answers doesn’t block the rest for good', async () => {
    const t = setUp({}, { notes: [{ id: 'n' }] });
    t.send.mockImplementationOnce(() => new Promise(() => {}));
    t.log.update('notes', 'n', { body: 'x' });
    await settle(60_000);
    expect(t.what()).toEqual(['update notes n']);
  });

  it('a held change shows but waits for its turn', async () => {
    const t = setUp({}, { links: [{ id: 'l' }] });
    t.log.update('links', 'l', { title: 'Found' }, { quiet: true, hold: true });
    expect(t.shown('links')[0]).toEqual({ id: 'l', title: 'Found' });
    await settle(5_000);
    expect(t.sent).toEqual([]);
    t.log.release('links', 'l');
    await settle();
    expect(t.what()).toEqual(['update links l']);
  });
});

describe('a list fetched meanwhile', () => {
  it('that left before a change was confirmed still has it', async () => {
    const t = setUp({}, { notes: [] });
    let answer!: (rows: Row[]) => void;
    const fetching = t.log.fetch('notes', () => new Promise<Row[]>((r) => { answer = r; }));
    t.log.create('notes', 'n', { id: 'n', title: 'New' });
    t.log.remove('notes', 'gone');
    await settle();
    answer([{ id: 'gone' }, { id: 'a' }]);
    expect(await fetching).toEqual([{ id: 'n', title: 'New' }, { id: 'a' }]);
    expect(await t.log.fetch('notes', async () => [{ id: 'a' }])).toEqual([{ id: 'a' }]);
  });
});

describe('on the server', () => {
  const data = (): MemoryData =>
    JSON.parse(JSON.stringify({ user: { id: 'u', user_metadata: {} }, links: [], notes: [], tasks: [], jots: [], spaces: [], tags: [], linkTags: [], noteTags: [], taskTags: [], spaceLinks: [], spaceNotes: [], spaceTasks: [], views: [] })) as MemoryData;
  const at = '2026-12-11T10:00:00.000Z';
  const change = (over: Partial<Change>): Change => ({ id: 'c', table: 'notes', key: 'n', kind: 'create', fields: {}, owner: 'u', at, attempts: 0, status: 'waiting', nextAttemptAt: 0, lastError: null, ...over });

  it('every kind lands, and lands once however often it’s sent', async () => {
    const repo = createMemoryRepository(data());
    const send = createChangeSender(repo);
    const all = [
      change({ table: 'spaces', key: 's', fields: { name: 'Space', color: '#fff', position: 4 } }),
      change({ table: 'notes', key: 'n', fields: { title: 'Note', body: 'Text' } }),
      change({ table: 'tasks', key: 't', fields: { title: 'Task', is_done: true, order_index: -2 } }),
      change({ table: 'jots', key: 'j', fields: { body: 'Jot', profile_id: 's' } }),
      change({ table: 'links', key: 'l', fields: { url: 'https://a.test/', title: 'A', save_state: 'saving', user_id: '' } }),
      change({ table: 'views', key: 'v', fields: { name: 'View', definition: {}, position: 1 } }),
      change({ table: 'spaceLinks', key: 's l', fields: { is_super_favorite: true, pin_position: 2 } }),
      change({ table: 'spaceNotes', key: 's n' }),
      change({ table: 'spaceTasks', key: 's t' }),
    ];
    for (const c of [...all, ...all]) await send(c);
    expect(await repo.spaces.getAll()).toMatchObject([{ id: 's', name: 'Space', color: '#fff', position: 4 }]);
    expect(await repo.notes.getAll()).toMatchObject([{ id: 'n', title: 'Note', body: 'Text' }]);
    expect(await repo.tasks.getAll()).toMatchObject([{ id: 't', title: 'Task', is_done: true }]);
    expect(await repo.jots.getAll()).toMatchObject([{ id: 'j', body: 'Jot', profile_id: 's', created_at: at }]);
    expect(await repo.links.getAll()).toMatchObject([{ id: 'l', url: 'https://a.test/' }]);
    expect(await repo.views.getAll()).toMatchObject([{ id: 'v', name: 'View' }]);
    expect(await repo.spaceLinks.listMembership()).toMatchObject([{ profile_id: 's', link_id: 'l', is_super_favorite: true, pin_position: 2 }]);
    expect(await repo.spaceNotes.listMembership()).toHaveLength(1);
    expect(await repo.spaceTasks.listMembership()).toHaveLength(1);
    for (const [table, key] of [['spaceLinks', 's l'], ['notes', 'n'], ['tasks', 't'], ['links', 'l'], ['views', 'v'], ['spaces', 's']] as const) {
      await send(change({ table, key, kind: 'delete' }));
    }
    expect(await repo.notes.getAll()).toEqual([]);
    expect(await repo.spaces.getAll()).toEqual([]);
    expect(await repo.jots.getAll()).toEqual([]);
  });

  describe('a note edited offline and on another device', () => {
    const edited = async (theirs: string, over: Partial<Change>) => {
      const repo = createMemoryRepository(data());
      await repo.notes.create({ id: 'n', title: 'Plan', body: theirs });
      const onBothKept = vi.fn();
      const send = createChangeSender(repo, { now: () => Date.parse(at) + 3_600_000, onBothKept });
      const c = change({ id: 'copy', kind: 'update', fields: { body: 'mine' }, base: { body: fingerprint('as it was') }, ...over });
      await send(c);
      await send(c);
      return { notes: await repo.notes.getAll(), onBothKept };
    };

    it('keeps both versions', async () => {
      const { notes, onBothKept } = await edited('theirs', {});
      expect(notes.find((n) => n.id === 'n')!.body).toBe('mine');
      expect(notes.filter((n) => n.id !== 'n')).toMatchObject([{ title: 'Plan (from another device)', body: 'theirs' }]);
      expect(onBothKept).toHaveBeenCalled();
    });

    it('but not for an earlier try of yours that got there with its answer lost', async () => {
      expect((await edited('my first go', { attempts: 1, tried: [fingerprint('my first go')] })).notes).toMatchObject([{ body: 'mine' }]);
    });

    it('but not when nothing else touched it, or the edit went straight out (last one wins)', async () => {
      expect((await edited('as it was', {})).notes).toHaveLength(1);
      expect((await edited('theirs', { at: new Date(Date.parse(at) + 3_599_000).toISOString() })).notes).toMatchObject([{ body: 'mine' }]);
    });
  });
});
