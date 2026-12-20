import { describe, expect, it } from 'vitest';
import { buildStreamItems } from '../stream/items';
import { BUILT_IN_VIEWS, countMatching, savedViewsToTabs, spaceIdsByItem } from '../stream/views';
import { createDemoData } from './demoData';
import { createMemoryRepository } from './repository';

describe('memory repository', () => {
  it('starts signed in, or signed out when asked', async () => {
    expect((await createMemoryRepository(createDemoData()).auth.getSession())?.user.id).toBe('demo-user');
    expect(await createMemoryRepository(createDemoData(), { signedOut: true }).auth.getSession()).toBeNull();
  });

  it('notifies sign-out', async () => {
    const repo = createMemoryRepository(createDemoData());
    const seen: unknown[] = [];
    repo.auth.onAuthStateChange((session) => seen.push(session));
    await repo.auth.signOut();
    expect(seen).toEqual([null]);
  });

  it('creates, updates and deletes saved views', async () => {
    const repo = createMemoryRepository(createDemoData());
    const before = await repo.views.getAll();
    const created = await repo.views.create({ name: '[test] view', definition: { filters: { types: ['note'] } }, position: 9 });
    await repo.views.update(created.id, { name: 'Renamed' });
    const after = await repo.views.getAll();
    expect(after).toHaveLength(before.length + 1);
    expect(after[after.length - 1].name).toBe('Renamed');
    await repo.views.delete(created.id);
    expect(await repo.views.getAll()).toHaveLength(before.length);
  });

  it('keeps a task’s due date unless an update sets or clears it', async () => {
    const repo = createMemoryRepository(createDemoData());
    const dated = (await repo.tasks.getAll()).find((t) => t.due_date)!;
    await repo.tasks.update(dated.id, { title: 'Renamed', is_done: true });
    expect((await repo.tasks.getAll()).find((t) => t.id === dated.id)?.due_date).toBe(dated.due_date);
    await repo.tasks.update(dated.id, { due_date: null });
    expect((await repo.tasks.getAll()).find((t) => t.id === dated.id)?.due_date).toBeUndefined();
  });

  it('edits a jot and moves it between spaces', async () => {
    const repo = createMemoryRepository(createDemoData());
    const [space] = await repo.spaces.getAll();
    const created = await repo.jots.create({ body: '[test] jot', profile_id: null });
    const edited = await repo.jots.update(created.id, { body: '[test] jot, edited' });
    expect(edited).toMatchObject({ body: '[test] jot, edited', profile_id: null });
    const moved = await repo.jots.update(created.id, { profile_id: space.id });
    expect(moved).toMatchObject({ body: '[test] jot, edited', profile_id: space.id });
    const out = await repo.jots.update(created.id, { profile_id: null });
    expect(out.profile_id).toBeNull();
    expect((await repo.jots.getAll()).find((j) => j.id === created.id)).toMatchObject({ body: '[test] jot, edited', profile_id: null });
    await expect(repo.jots.update('missing', { body: 'x' })).rejects.toThrow();
  });

  it('returns copies, never the store itself', async () => {
    const repo = createMemoryRepository(createDemoData());
    const [first] = await repo.links.getAll();
    first.title = 'mutated';
    expect((await repo.links.getById(first.id))?.title).not.toBe('mutated');
  });

  it('keeps tags and membership on items', async () => {
    const repo = createMemoryRepository(createDemoData());
    const link = (await repo.links.getAll()).find((l) => l.id === 'ln-1');
    expect(link?.link_tags?.map((j) => j.tag?.name)).toEqual(['inspiration']);
    await repo.links.delete('ln-1');
    expect((await repo.spaceLinks.listMembership()).some((row) => row.link_id === 'ln-1')).toBe(false);
  });

  it('gives every built-in view something to show', async () => {
    const repo = createMemoryRepository(createDemoData());
    const items = buildStreamItems(await repo.links.getAll(), await repo.notes.getAll(), await repo.tasks.getAll());
    const spaces = spaceIdsByItem({
      links: await repo.spaceLinks.listMembership(),
      notes: await repo.spaceNotes.listMembership(),
      tasks: await repo.spaceTasks.listMembership(),
    });
    const context = { spacesOf: (key: string) => spaces.get(key) ?? [] };
    BUILT_IN_VIEWS.forEach((view) => expect(countMatching(items, view.definition.filters, context)).toBeGreaterThan(0));
    savedViewsToTabs(await repo.views.getAll()).forEach((view) =>
      expect(countMatching(items, view.definition.filters, context)).toBeGreaterThan(0),
    );
  });
});

describe('memory repository: link content', () => {
  const meta = { kind: 'x-post', source: 'fxtwitter', author: { name: 'Lee Sample', handle: 'lee_sample' }, attempts: 1 };

  it('keeps the four content columns on a create and an update', async () => {
    const repo = createMemoryRepository(createDemoData());
    const created = await repo.links.create({ url: 'https://x.com/lee_sample/status/42', title: '[test] post', content_status: 'pending' });
    expect(created).toMatchObject({ excerpt: null, content_meta: null, content_status: 'pending', content_fetched_at: null });

    const fetchedAt = '2026-12-13T10:00:00.000Z';
    await repo.links.update(created.id, { excerpt: 'Line one\nline two', content_meta: meta, content_status: 'done', content_fetched_at: fetchedAt });
    const read = await repo.links.getById(created.id);
    expect(read).toMatchObject({ title: '[test] post', excerpt: 'Line one\nline two', content_meta: meta, content_status: 'done', content_fetched_at: fetchedAt });
    expect((await repo.links.getAll()).find((link) => link.id === created.id)?.excerpt).toBe('Line one\nline two');
  });

  it('a link saved with its text already known keeps it', async () => {
    const repo = createMemoryRepository(createDemoData());
    const created = await repo.links.create({ url: 'https://x.com/lee_sample/status/43', excerpt: 'Known at save', content_meta: meta, content_status: 'done' });
    expect(created).toMatchObject({ excerpt: 'Known at save', content_meta: meta, content_status: 'done' });
  });

  it('a link saved the old way has none', async () => {
    const repo = createMemoryRepository(createDemoData());
    const created = await repo.links.create({ url: 'https://example.test/old' });
    expect(created).toMatchObject({ excerpt: null, content_meta: null, content_status: null, content_fetched_at: null });
  });
});

describe('memory repository: creates with a client-chosen id', () => {
  it('uses the id, and a second create with it returns the first row', async () => {
    const repo = createMemoryRepository(createDemoData());
    const id = '7d1f9a64-2b9e-4c1a-9a51-3f0c2d9e8b11';
    const jot = await repo.jots.create({ id, profile_id: null, body: '[test] once' });
    const again = await repo.jots.create({ id, profile_id: null, body: '[test] once' });
    expect(jot.id).toBe(id);
    expect(again).toEqual(jot);
    expect((await repo.jots.getAll()).filter((j) => j.id === id)).toHaveLength(1);

    const task = await repo.tasks.create({ id: `${id.slice(0, -1)}2`, title: '[test] task' });
    await repo.tasks.create({ id: task.id, title: '[test] task' });
    expect((await repo.tasks.getAll()).filter((t) => t.id === task.id)).toHaveLength(1);

    const note = await repo.notes.create({ id: `${id.slice(0, -1)}3`, title: '[test] note', body: 'x' });
    await repo.notes.create({ id: note.id, title: '[test] note', body: 'x' });
    expect((await repo.notes.getAll()).filter((n) => n.id === note.id)).toHaveLength(1);
  });
});

describe('memory repository: reading links at scale', () => {
  it('reads some links by id, leaving out ids it doesn’t have', async () => {
    const repo = createMemoryRepository(createDemoData());
    const all = await repo.links.getAll();
    const picked = await repo.links.getByIds([all[0].id, all[2].id, 'not-a-link']);
    expect(picked.map((l) => l.id).sort()).toEqual([all[0].id, all[2].id].sort());
  });

  it('reports one progress step for a whole read', async () => {
    const repo = createMemoryRepository(createDemoData());
    const seen: unknown[] = [];
    const all = await repo.links.getAll({ onProgress: (progress) => seen.push(progress) });
    expect(seen).toEqual([{ loaded: all.length, total: all.length }]);
  });

  it('gives a delta: links changed since, deletions as tombstones, and the newest time seen', async () => {
    const repo = createMemoryRepository(createDemoData());
    const all = await repo.links.getAll();
    const since = new Date(Date.now() - 1000).toISOString();
    const before = await repo.links.getDelta(new Date(Date.now() + 60_000).toISOString());
    expect(before).toEqual({ supported: true, upserts: [], deletedIds: [], watermark: null });

    await repo.links.update(all[1].id, { title: '[test] renamed' });
    await repo.links.delete(all[2].id);
    await repo.links.delete('not-a-link');
    const delta = await repo.links.getDelta(since);
    if (!delta.supported) throw new Error('memory deltas are always supported');
    expect(delta.upserts.map((l) => l.id)).toContain(all[1].id);
    expect(delta.upserts.find((l) => l.id === all[1].id)?.title).toBe('[test] renamed');
    expect(delta.deletedIds).toEqual([all[2].id]);
    expect(delta.watermark).not.toBeNull();
    expect(Date.parse(delta.watermark as string)).toBeGreaterThanOrEqual(Date.parse(since));
  });

  it('orders links newest first, then by id, like the server', async () => {
    const repo = createMemoryRepository(createDemoData());
    const all = await repo.links.getAll();
    for (let i = 1; i < all.length; i += 1) {
      const a = Date.parse(all[i - 1].created_at);
      const b = Date.parse(all[i].created_at);
      expect(a > b || (a === b && all[i - 1].id < all[i].id)).toBe(true);
    }
  });
});

describe('memory repository: tags on links', () => {
  it('shows a link’s tags as last set, even when one is swapped for another', async () => {
    const repo = createMemoryRepository(createDemoData());
    const [link] = await repo.links.getAll();
    const first = await repo.tags.create({ name: '[test] one', color: '#0135e1' });
    const second = await repo.tags.create({ name: '[test] two', color: '#7d9bff' });
    await repo.links.setTags(link.id, [first.id]);
    const tagNames = async () => (await repo.links.getAll()).find((l) => l.id === link.id)?.link_tags?.map((lt) => lt.tag?.name);
    expect(await tagNames()).toEqual(['[test] one']);
    await repo.links.setTags(link.id, [second.id]);
    expect(await tagNames()).toEqual(['[test] two']);
    await repo.tags.delete(second.id);
    expect(await tagNames()).toEqual([]);
  });
});

describe('memory repository: a slow first read', () => {
  it('reads links in pages with progress when asked, like a slow network', async () => {
    const repo = createMemoryRepository(createDemoData(), { linkPageDelayMs: 1 });
    const seen: { loaded: number; total: number | null }[] = [];
    const all = await repo.links.getAll({ onProgress: (progress) => seen.push(progress) });
    expect(seen.at(-1)).toEqual({ loaded: all.length, total: all.length });
  });
});
