import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyChanges, createChangeLog, createChangeSender, type AppliedChange, type Change, type ChangeStorage, type LinkWithTag, type UpdateLinkData } from '@memex/core';
import { createLinkSaves, previewGap, type LinkSavePorts, type PendingFill } from './createLinkSaves';

/*
 * Saving a link through the change log (the log itself: @memex/core
 * changes/log.test.ts): the card at once, and its page's title and picture
 * when they come, stored in the order the links were saved.
 */

const offline = () => new TypeError('Failed to fetch');
const row = (id: string, more: Partial<LinkWithTag> = {}): LinkWithTag => ({
  id, project_id: 'p', user_id: 'u', url: `https://site.test/${id}`, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', order_index: 5, ...more,
});

interface Disk { kept: Map<string, Change>; fills: Map<string, PendingFill> }
const newDisk = (): Disk => ({ kept: new Map(), fills: new Map() });

const setUp = (over: Partial<LinkSavePorts> & { create?: (data: LinkWithTag) => Promise<unknown> } = {}, disk = newDisk()) => {
  const server: LinkWithTag[] = [];
  const updates: [string, UpdateLinkData][] = [];
  const filed: string[][] = [];
  let links: LinkWithTag[] = [row('old')];
  let n = 0;
  const create = vi.fn(over.create ?? (async (data: LinkWithTag) => {
    const there = server.find((r) => r.id === data.id);
    if (there) return there;
    const made = row(data.id, { ...data, updated_at: new Date().toISOString() });
    server.push(made);
    return made;
  }));
  const send = createChangeSender({
    links: { create, update: async (id: string, changes: UpdateLinkData) => void updates.push([id, changes]), delete: async () => {} },
    spaceLinks: { addLinks: async (space: string, ids: string[]) => void filed.push([space, ...ids]) },
  } as unknown as Parameters<typeof createChangeSender>[0]);
  const storage: ChangeStorage = { load: () => [...disk.kept.values()], put: (c) => void disk.kept.set(c.id, c), remove: (id) => void disk.kept.delete(id) };
  const changes = createChangeLog({
    send,
    storage,
    newId: () => `c${Math.random()}`,
    random: () => 0.5,
    onConfirmed: (change: AppliedChange) => {
      links = applyChanges('links', links, [change]);
      if (change.table === 'links' && change.kind === 'create') saves.onSaved(change.key);
    },
  });
  const shown = () => applyChanges('links', links, changes.view('links'));
  const ports: Partial<LinkSavePorts> = { ...over };
  delete (ports as { create?: unknown }).create;
  const saves = createLinkSaves({
    changes,
    scrape: async (url) => ({ title: `Title of ${url.split('/').pop()}` }),
    links: shown,
    fills: { read: () => [...disk.fills.values()], add: (f) => void disk.fills.set(f.id, f), remove: (id) => void disk.fills.delete(id) },
    newId: () => `new-${(n += 1)}`,
    ...ports,
  });
  const signIn = (id: string | null = 'u') => {
    changes.setOwner(id);
    void changes.load().then(() => saves.setOwner(id));
  };
  signIn();
  return { saves, changes, server, updates, filed, create, shown, disk, signIn, filedNow: () => applyChanges('spaceLinks', [], changes.view('spaceLinks')) };
};

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z') }));
afterEach(() => void vi.useRealTimers());
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

describe('saving a link', () => {
  it('is on the list, filed, before anything is sent', () => {
    const t = setUp();
    const { id } = t.saves.save('https://a.test/page', [{ id: 's' }]);
    expect(t.create).not.toHaveBeenCalled();
    expect(t.shown()[0]).toMatchObject({ id, url: 'https://a.test/page', title: 'page', save_state: 'saving' });
    expect(t.filedNow()).toMatchObject([{ profile_id: 's', link_id: id }]);
  });

  it('then is sent under the same id, filed, and given its title', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r({ title: 'The page' }), 500)) });
    const { id } = t.saves.save('https://a.test/page', [{ id: 's' }]);
    await settle();
    expect(t.create.mock.calls[0][0]).toMatchObject({ id, url: 'https://a.test/page', captured_by: 'app', url_key: 'a.test/page', order_index: 0, created_at: '2026-12-11T10:00:00.000Z' });
    expect(t.create.mock.calls[0][0]).not.toHaveProperty('save_state');
    expect(t.filed).toEqual([['s', id]]);
    expect(t.disk.fills.size).toBe(1);
    await settle(1000);
    expect(t.updates).toMatchObject([[id, { title: 'The page' }]]);
    expect(t.updates).toHaveLength(1);
    expect(t.shown()[0]).toMatchObject({ id, title: 'The page', updated_at: '2026-12-11T10:00:00.000Z' });
    expect(t.shown()[0].save_state).toBeUndefined();
    expect(t.shown()).toHaveLength(2);
    expect(t.disk.fills.size).toBe(0);
    expect(t.disk.kept.size).toBe(0);
  });

  it('a title that beats the save goes with it', async () => {
    let up!: () => void;
    const t = setUp({ create: () => new Promise((r) => { up = () => r(undefined); }) });
    const first = t.saves.save('https://a.test/1', []);
    const { id } = t.saves.save('https://a.test/2', []);
    await settle();
    expect(t.shown().find((l) => l.id === id)!.title).toBe('Title of 2');
    up();
    await settle();
    expect(t.create.mock.calls[1][0]).toMatchObject({ id, title: 'Title of 2' });
    up();
    await settle();
    // …and the second is written again all the same, to stay the newer of the two
    expect(t.updates).toMatchObject([[first.id, { title: 'Title of 1' }], [id, { url: 'https://a.test/2' }]]);
    expect(t.updates).toHaveLength(2);
    expect(Object.keys(t.updates[1][1])).toEqual(['url']);
  });

  it('keeps ten quick saves in order, even when their pages answer out of order', async () => {
    const t = setUp({ scrape: (url) => new Promise((r) => setTimeout(() => r({ title: `T${url}` }), url.endsWith('0') ? 3000 : 100)) });
    const urls = Array.from({ length: 10 }, (_, i) => `https://a.test/${i}`);
    urls.forEach((url) => t.saves.save(url, []));
    expect(t.shown().map((r) => r.url).slice(0, 10)).toEqual([...urls].reverse());
    await settle(1000);
    expect(t.shown()[0].title).toBe('Thttps://a.test/9'); // seen as soon as it's known
    await settle(5000);
    expect(t.server.map((r) => r.url)).toEqual(urls);
    const times = t.server.map((r) => r.created_at);
    expect(new Set(times).size).toBe(10);
    expect([...times].sort()).toEqual(times);
    expect(t.updates.map(([id]) => id)).toEqual(t.server.map((r) => r.id));
    expect(t.shown().map((r) => r.url).slice(0, 10)).toEqual([...urls].reverse());
  });

  it('counts the same URL twice in one breath as one save', async () => {
    const t = setUp();
    expect(t.saves.save('https://a.test/x', []).id).toBe(t.saves.save('https://a.test/x', []).id);
    await settle();
    expect(t.server).toHaveLength(1);
  });

  it('keeps a title you gave it while the page was still being read', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r({ title: 'Theirs', description: 'd' }), 1000)) });
    const { id } = t.saves.save('https://a.test/x', []);
    await settle(100);
    t.changes.update('links', id, { title: 'Mine' });
    await settle(1500);
    expect(t.updates).toMatchObject([[id, { title: 'Mine' }], [id, { description: 'd' }]]);
    expect(t.updates[1][1]).not.toHaveProperty('title');
    expect(t.shown()[0]).toMatchObject({ title: 'Mine', description: 'd' });
  });

  it('says nothing more about a link you deleted meanwhile', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r({ title: 'Late' }), 1000)) });
    const { id } = t.saves.save('https://a.test/x', []);
    await settle(100);
    t.changes.remove('links', id);
    await settle(3000);
    expect(t.updates).toEqual([]);
    expect(t.shown().map((l) => l.id)).toEqual(['old']);
  });
});

describe('another visit', () => {
  it('sends what this one couldn’t, with its title', async () => {
    const disk = newDisk();
    const before = setUp({ create: async () => { throw offline(); }, scrape: async () => ({}) }, disk);
    const { id } = before.saves.save('https://a.test/x', [{ id: 's' }]);
    await settle();
    expect(before.shown()[0]).toMatchObject({ id, save_state: 'retrying' });
    before.signIn(null);
    const after = setUp({}, disk);
    await settle(20_000);
    expect(after.server.map((r) => r.id)).toEqual([id]);
    expect(after.filed).toEqual([['s', id]]);
    expect(after.shown()[0].title).toBe('Title of x');
    expect(disk.fills.size).toBe(0);
  });

  it('fills in a title the last one didn’t get to, for whoever saved it', async () => {
    const disk = newDisk();
    disk.fills.set('old', { id: 'old', url: 'https://site.test/old', owner: 'u' }).set('l2', { id: 'l2', url: 'https://a.test/l2', owner: 'x' });
    const t = setUp({}, disk);
    await settle();
    expect(t.updates).toMatchObject([['old', { title: 'Title of old' }]]);
    expect([...disk.fills.keys()]).toEqual(['l2']);
  });
});

describe('a list fetched while titles are being stored', () => {
  it('doesn’t shuffle the cards', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r({ title: 'T' }), 1000)) });
    const { id } = t.saves.save('https://a.test/x', []);
    await settle();
    const during = await t.saves.fetch(async () => [row(id, { updated_at: 'later' }), row('old')]);
    expect(during[0].updated_at).toBe('2026-12-11T10:00:00.000Z');
    await settle(3000);
    const after = await t.saves.fetch(async () => [row(id, { updated_at: 'later' })]);
    expect(after[0].updated_at).toBe('later');
  });
});

describe('what the page says (docs/link-content.md)', () => {
  const post = {
    title: 'Lee Sample (@lee_sample) on X', description: 'Three thin coats.', image: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg', logo: 'https://x.test/fav.ico',
    url: 'https://x.com/lee_sample/status/1', excerpt: 'Three thin coats.', kind: 'x-post' as const, source: 'fxtwitter' as const,
    author: { name: 'Lee Sample', handle: 'lee_sample', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
  };

  it('is pending in the save itself, then stored with the details in one quiet change', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r(post), 500)) });
    const { id } = t.saves.save('https://x.com/lee_sample/status/1', []);
    expect(t.shown()[0]).toMatchObject({ id, content_status: 'pending' });
    await settle(100);
    expect(t.create.mock.calls[0][0]).toMatchObject({ id, content_status: 'pending' });
    await settle(1000);
    expect(t.updates).toHaveLength(1);
    expect(t.updates[0][1]).toMatchObject({
      title: 'Lee Sample (@lee_sample) on X', excerpt: 'Three thin coats.', content_status: 'done', content_fetched_at: expect.any(String),
      content_meta: { kind: 'x-post', source: 'fxtwitter', author: { handle: 'lee_sample' }, attempts: 1, fetched_by: 'app' },
    });
    // The avatar is not a picture, and a post's words are not your description
    expect(t.updates[0][1]).not.toHaveProperty('preview_image_url');
    expect(t.updates[0][1]).not.toHaveProperty('description');
    // Quiet: the card keeps the time it was saved
    expect(t.shown()[0]).toMatchObject({ excerpt: 'Three thin coats.', content_status: 'done', updated_at: '2026-12-11T10:00:00.000Z' });
  });

  it('a page with no words is skipped, not failed', async () => {
    const t = setUp({ scrape: async () => ({ title: 'A shell', kind: 'page' as const, source: 'page' as const }) });
    t.saves.save('https://a.test/shell', []);
    await settle(1000);
    expect(t.shown()[0]).toMatchObject({ title: 'A shell', content_status: 'skipped' });
  });

  it('no answer, asked twice: failed, and the save itself is untouched', async () => {
    const scrape = vi.fn(async () => ({}));
    const t = setUp({ scrape });
    const { id } = t.saves.save('https://a.test/gone', []);
    await settle(1000);
    expect(scrape).toHaveBeenCalledTimes(2);
    expect(t.server.map((l) => l.id)).toEqual([id]);
    expect(t.updates).toMatchObject([[id, { url: 'https://a.test/gone', content_status: 'failed', content_meta: { attempts: 1 } }]]);
    expect(t.shown()[0]).toMatchObject({ title: 'gone', content_status: 'failed' });
  });

  it('never writes over a description you gave it', async () => {
    const t = setUp({ scrape: () => new Promise((r) => setTimeout(() => r({ title: 'T', description: 'Theirs', excerpt: 'Words of the page.', kind: 'page' as const }), 800)) });
    const { id } = t.saves.save('https://a.test/mine', []);
    await settle(100);
    t.changes.update('links', id, { description: 'Mine' });
    await settle(1500);
    expect(t.shown()[0]).toMatchObject({ description: 'Mine', excerpt: 'Words of the page.', content_status: 'done' });
  });

  const page = {
    title: 'The real title',
    description: 'From the page',
    logo: 'https://cdn.test/favicon.ico',
    image: 'https://cdn.test/preview.jpg',
    excerpt: 'The first readable lines.',
    kind: 'page' as const,
    source: 'page' as const,
    url: 'https://a.test/page',
  };

  it('shows the title, picture, description, favicon and excerpt without a refetch', async () => {
    const t = setUp({ scrape: () => new Promise((resolve) => setTimeout(() => resolve(page), 2500)) });
    const { id } = t.saves.save('https://a.test/page', []);
    expect(t.shown()[0]).toMatchObject({ id, title: 'page', content_status: 'pending' });
    expect(t.shown()[0].preview_image_url).toBeUndefined();
    await settle(100);
    expect(t.server).toHaveLength(1);
    await settle(4000);
    expect(t.shown()[0]).toMatchObject({
      id,
      title: 'The real title',
      description: 'From the page',
      favicon_url: 'https://cdn.test/favicon.ico',
      preview_image_url: 'https://cdn.test/preview.jpg',
      excerpt: 'The first readable lines.',
      content_status: 'done',
      updated_at: '2026-12-11T10:00:00.000Z',
    });
  });

  it('puts the preview back when the saved row comes back without it', async () => {
    const t = setUp({
      // Read the page before the create is sent, then have the server answer
      // with the placeholder row (the picture never landed on that insert).
      defer: (run) => run(),
      scrape: async () => page,
      create: async (data: LinkWithTag) => ({
        ...row(data.id, { url: data.url, title: 'page', favicon_url: data.favicon_url, content_status: 'pending' }),
        // The insert was the placeholder: the database echoed empty preview fields.
        preview_image_url: null,
        description: null,
        excerpt: null,
        content_meta: null,
        content_fetched_at: null,
      }) as unknown as LinkWithTag,
    });
    const { id } = t.saves.save('https://a.test/page', []);
    await settle(1000);
    expect(t.shown().find((link) => link.id === id)).toMatchObject({
      title: 'The real title',
      description: 'From the page',
      favicon_url: 'https://cdn.test/favicon.ico',
      preview_image_url: 'https://cdn.test/preview.jpg',
      excerpt: 'The first readable lines.',
      content_status: 'done',
    });
  });
});

describe('previewGap', () => {
  it('writes only the preview the row is still missing', () => {
    const have = row('a', { title: 'The real title', description: 'From the page', favicon_url: 'https://cdn.test/old.ico', content_status: 'done', excerpt: 'Kept' });
    expect(previewGap(have, { title: 'The real title', description: 'From the page', favicon_url: 'https://cdn.test/new.ico', excerpt: 'Kept', content_status: 'done' })).toEqual({
      favicon_url: 'https://cdn.test/new.ico',
    });
    const empty = row('a', { title: 'page', content_status: 'pending' });
    expect(previewGap(empty, { title: 'The real title', preview_image_url: 'https://cdn.test/p.jpg', content_status: 'done', excerpt: null })).toEqual({
      title: 'The real title',
      preview_image_url: 'https://cdn.test/p.jpg',
      content_status: 'done',
    });
  });
});
