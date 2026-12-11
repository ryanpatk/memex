import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateLinkData, Link, LinkWithTag, ProfileLinkMembership, UpdateLinkData } from '@memex/core';
import { createLinkSaves, withPendingLinks, withPendingMembership, type LinkSavePorts, type PageDetails, type PendingFill } from './createLinkSaves';

/*
 * Saving a link off the keyboard's path: the card at once, then insert, file
 * and fill in behind it. A made-up server whose answers the tests hold back
 * or refuse.
 */

const offline = () => new TypeError('Failed to fetch');
const refusal = () => Object.assign(new Error('not allowed'), { code: '42501', status: 403 });
const row = (id: string, more: Partial<LinkWithTag> = {}): LinkWithTag => ({
  id, project_id: 'p', user_id: 'u', url: `https://site.test/${id}`, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', order_index: 5, ...more,
});

const setUp = (over: Partial<LinkSavePorts> = {}, disk: { saves: string | null; fills: Map<string, PendingFill> } = { saves: null, fills: new Map() }) => {
  const server: LinkWithTag[] = [];
  const updates: [string, UpdateLinkData][] = [];
  const filed: [string, string][] = [];
  let links: LinkWithTag[] | undefined = [row('old')];
  let membership: ProfileLinkMembership[] = [];
  let n = 0;
  const create = vi.fn(async (data: CreateLinkData): Promise<Link> => {
    const there = server.find((r) => r.id === data.id);
    if (there) return there;
    const made = row(data.id!, { ...data, updated_at: new Date().toISOString() } as Partial<LinkWithTag>);
    server.push(made);
    return made;
  });
  const ports: LinkSavePorts = {
    createLink: create,
    updateLink: async (id, changes) => void updates.push([id, changes]),
    addToSpace: async (spaceId, [id]) => void filed.push([spaceId, id]),
    scrape: async (url) => ({ title: `Title of ${url.split('/').pop()}` }),
    readLinks: () => links,
    writeLinks: (change) => { links = links && change(links); },
    writeMembership: (change) => { membership = change(membership); },
    storage: { read: async () => disk.saves, write: async (value) => { disk.saves = value; } },
    fillStorage: { read: () => [...disk.fills.values()], add: (f) => disk.fills.set(f.id, f), remove: (id) => disk.fills.delete(id) },
    newId: () => `new-${(n += 1)}`,
    ...over,
  };
  const saves = createLinkSaves(ports);
  saves.setOwner('u');
  /** What the list on screen shows. */
  const shown = () => withPendingLinks(links ?? [], saves.pending());
  return { saves, server, updates, filed, create, shown, disk, links: () => links, setLinks: (next: LinkWithTag[]) => { links = next; }, membership: () => withPendingMembership(membership, saves.pending()) };
};

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z') }));
afterEach(() => void vi.useRealTimers());
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

describe('saving a link', () => {
  it('is on the list, filed, before anything is sent', () => {
    const t = setUp();
    const { id } = t.saves.save('https://a.test/page', [{ id: 's', name: 'Reading' }]);
    expect(t.create).not.toHaveBeenCalled();
    expect(t.shown()[0]).toMatchObject({ id, url: 'https://a.test/page', title: 'page', save_state: 'saving' });
    expect(t.membership()).toEqual([{ profile_id: 's', link_id: id }]);
  });

  it('then inserts it under the same id, files it, and fills in its title', async () => {
    const t = setUp();
    const { id } = t.saves.save('https://a.test/page', [{ id: 's', name: 'Reading' }]);
    await settle();
    expect(t.server).toHaveLength(1);
    expect(t.create.mock.calls[0][0]).toMatchObject({ id, url: 'https://a.test/page', captured_by: 'app', order_index: 0, created_at: '2026-12-11T10:00:00.000Z' });
    expect(t.filed).toEqual([['s', id]]);
    expect(t.shown()[0]).toMatchObject({ id, title: 'Title of page' });
    expect(t.shown()[0].save_state).toBeUndefined();
    expect(t.saves.pending()).toEqual([]);
    expect(t.shown()).toHaveLength(2);
    expect(t.disk.fills.size).toBe(0);
    expect(JSON.parse(t.disk.saves!).items).toEqual([]);
  });

  it('keeps ten quick saves in order, even when their pages answer out of order', async () => {
    const t = setUp({ scrape: (url) => new Promise((r) => setTimeout(() => r({ title: `T${url}` }), url.endsWith('0') ? 3000 : 100)) });
    const urls = Array.from({ length: 10 }, (_, i) => `https://a.test/${i}`);
    urls.forEach((url) => t.saves.save(url, []));
    expect(t.shown().map((r) => r.url).slice(0, 10)).toEqual([...urls].reverse());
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
    t.saves.forget(id);
    t.setLinks(t.links()!.map((r) => (r.id === id ? { ...r, title: 'Mine' } : r)));
    await settle(1500);
    expect(t.updates).toEqual([[id, { description: 'd' }]]);
    expect(t.shown()[0]).toMatchObject({ title: 'Mine', description: 'd' });
  });
});

describe('when saving fails', () => {
  it('offline: keeps the link, tries again by itself, makes one', async () => {
    let down = true;
    const t = setUp();
    const real = t.create.getMockImplementation()!;
    t.create.mockImplementation(async (data) => { if (down) throw offline(); return real(data); });
    const { id } = t.saves.save('https://a.test/x', []);
    await settle();
    expect(t.shown()[0]).toMatchObject({ id, save_state: 'retrying' });
    down = false;
    await settle(20_000);
    expect(t.server.map((r) => r.id)).toEqual([id]);
    expect(t.shown()[0].save_state).toBeUndefined();
  });

  it('a newer save never overtakes one that’s waiting', async () => {
    let down = true;
    const t = setUp();
    const real = t.create.getMockImplementation()!;
    t.create.mockImplementation(async (data) => { if (down) throw offline(); return real(data); });
    t.saves.save('https://a.test/1', []);
    await settle();
    down = false;
    t.saves.save('https://a.test/2', []);
    await settle();
    expect(t.server.map((r) => r.url)).toEqual(['https://a.test/1', 'https://a.test/2']);
  });

  it('refused: waits on its card for Retry; the others still go', async () => {
    const onRefused = vi.fn();
    const t = setUp({ onRefused });
    t.create.mockImplementationOnce(async () => { throw refusal(); });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = t.saves.save('https://a.test/bad', []);
    t.saves.save('https://a.test/good', []);
    await settle();
    expect(t.server.map((r) => r.url)).toEqual(['https://a.test/good']);
    expect(t.shown().find((r) => r.id === bad.id)).toMatchObject({ save_state: 'failed' });
    expect(onRefused).toHaveBeenCalledOnce();
    t.saves.retry(bad.id);
    await settle();
    expect(t.server).toHaveLength(2);
    quiet.mockRestore();
  });

  it('survives closing the tab, and only for whoever saved it', async () => {
    const disk = { saves: null as string | null, fills: new Map<string, PendingFill>() };
    const before = setUp({ createLink: async () => { throw offline(); } }, disk);
    const { id } = before.saves.save('https://a.test/x', [{ id: 's', name: 'Reading' }]);
    await settle();

    const other = setUp({}, { saves: disk.saves, fills: new Map() });
    other.saves.setOwner('someone-else');
    await settle();
    expect(other.server).toEqual([]);
    expect(other.saves.pending()).toEqual([]);

    const after = setUp({}, disk);
    await settle(20_000);
    expect(after.server.map((r) => r.id)).toEqual([id]);
    expect(after.filed).toEqual([['s', id]]);
  });

  it('fills in a title the last visit didn’t get to', async () => {
    const disk = { saves: null, fills: new Map<string, PendingFill>([['l1', { id: 'l1', url: 'https://a.test/l1', owner: 'u' }], ['l2', { id: 'l2', url: 'https://a.test/l2', owner: 'x' }]]) };
    const t = setUp({}, disk);
    await settle();
    expect(t.updates).toEqual([['l1', { title: 'Title of l1' }]]);
    expect([...disk.fills.keys()]).toEqual(['l2']);
  });

  it('can be given up on', async () => {
    const t = setUp({ createLink: async () => { throw refusal(); } });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id } = t.saves.save('https://a.test/x', []);
    await settle();
    expect(t.saves.discard(id)).toBe(true);
    expect(t.shown().map((r) => r.id)).toEqual(['old']);
    expect(t.saves.discard(id)).toBe(false);
    quiet.mockRestore();
  });

  it('saved but its space is gone: it’s saved, unfiled, and you’re told', async () => {
    const onNotFiled = vi.fn();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = setUp({ onNotFiled, addToSpace: async () => { throw refusal(); } });
    t.saves.save('https://a.test/x', [{ id: 's', name: 'Reading' }]);
    await settle();
    expect(t.server).toHaveLength(1);
    expect(onNotFiled).toHaveBeenCalledWith([{ id: 's', name: 'Reading' }]);
    expect(t.saves.pending()).toEqual([]);
    quiet.mockRestore();
  });
});

describe('a list fetched while you save', () => {
  it('that left before the link was confirmed still shows it', async () => {
    const t = setUp();
    let answer!: (rows: LinkWithTag[]) => void;
    const fetching = t.saves.fetchLinks(() => new Promise((r) => { answer = r; }));
    const inSpaces = t.saves.fetchMembership(async () => { await settle(200); return []; });
    const { id } = t.saves.save('https://a.test/x', [{ id: 's', name: 'Reading' }]);
    await settle(200);
    expect(t.saves.pending()).toEqual([]);
    answer([row('old')]);
    expect((await fetching).map((r) => r.id)).toEqual([id, 'old']);
    expect(await inSpaces).toEqual([{ profile_id: 's', link_id: id }]);
  });

  it('doesn’t bring back a link you deleted', async () => {
    const t = setUp();
    let answer!: (rows: LinkWithTag[]) => void;
    const fetching = t.saves.fetchLinks(() => new Promise((r) => { answer = r; }));
    const { id } = t.saves.save('https://a.test/x', []);
    await settle(200);
    t.saves.forget(id);
    answer([row('old')]);
    expect((await fetching).map((r) => r.id)).toEqual(['old']);
  });

  it('doesn’t take back a title that’s on its way to the server', async () => {
    const t = setUp({ updateLink: () => new Promise(() => {}) });
    const { id } = t.saves.save('https://a.test/x', []);
    await settle();
    const rows = await t.saves.fetchLinks(async () => [row(id, { title: 'x', updated_at: 'later' }), row('old')]);
    expect(rows[0]).toMatchObject({ title: 'Title of x', updated_at: '2026-12-11T10:00:00.000Z' });
    expect((rows[0] as LinkWithTag & PageDetails).id).toBe(id);
  });
});
