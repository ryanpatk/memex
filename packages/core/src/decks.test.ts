import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendToDeck,
  deckCounts,
  deckPositionUpdates,
  deckShareState,
  groupDecksBySpace,
  isDeckShareToken,
  linksAsMarkdown,
  linksAsText,
  linksInDeck,
  moveInDeck,
  normalizeDeckName,
  openableUrl,
  orderDecks,
  parseDeckLayout,
  parsePublicDeck,
  toPublicDeck,
} from './decks';
import { defaultDeckDensity, defaultDensity, isWorkMode, nextDensity, parseDensity } from './density';
import { applyChanges, createChangeLog, createChangeSender, filingKey, type Change, type ChangeTable } from './changes';
import { createMemoryRepository, type MemoryData } from './memory';
import { parseViewDefinition, serializeViewDefinition } from './stream/views';
import type { Deck, DeckLink, Profile } from './types';

const at = '2026-12-11T10:00:00.000Z';
const deck = (id: string, over: Partial<Deck> = {}): Deck => ({
  id, user_id: 'u', name: id, space_id: null, kind: 'manual', layout: {}, position: null, last_opened_at: null, created_at: at, updated_at: at, ...over,
});
const row = (deck_id: string, link_id: string, position: number, created_at = at): DeckLink => ({ id: `${deck_id}-${link_id}`, user_id: 'u', deck_id, link_id, position, created_at });
const space = (id: string, position: number): Profile => ({ id, user_id: 'u', name: id, position, created_at: at, updated_at: at });

describe('decks', () => {
  it('orders numbered decks first, then the rest oldest first', () => {
    const list = [deck('c', { created_at: '2026-01-03' }), deck('b', { position: 2 }), deck('a', { position: 1 }), deck('d', { created_at: '2026-01-01' })];
    expect(orderDecks(list).map((d) => d.id)).toEqual(['a', 'b', 'd', 'c']);
  });

  it('groups by home space in the spaces’ order, homeless (or deleted home) last', () => {
    const groups = groupDecksBySpace(
      [deck('x', { space_id: 's2' }), deck('y', { space_id: 's1' }), deck('z'), deck('gone', { space_id: 'deleted' })],
      [space('s1', 1), space('s2', 2), space('empty', 3)],
    );
    expect(groups.map((g) => [g.space?.id ?? null, g.decks.map((d) => d.id)])).toEqual([['s1', ['y']], ['s2', ['x']], [null, ['gone', 'z']]]);
  });

  it('normalizes names and reads layouts forgivingly', () => {
    expect(normalizeDeckName('  Morning   standup ')).toBe('Morning standup');
    expect(normalizeDeckName('   ')).toBeNull();
    expect(normalizeDeckName('x'.repeat(90))).toHaveLength(80);
    expect(parseDeckLayout({ density: 'dense', junk: 1 })).toEqual({ density: 'dense' });
    expect(parseDeckLayout({ density: 'huge' })).toEqual({});
    expect(parseDeckLayout(null)).toEqual({});
  });
});

describe('a deck’s links', () => {
  const rows = [row('d', 'b', 2), row('d', 'a', 1), row('e', 'a', 1), row('d', 'c', 3)];
  const links = [{ id: 'a' }, { id: 'b' }, { id: 'temp-x' }];

  it('come in the deck’s order, skipping deleted ones; the same link can be in several decks', () => {
    expect(linksInDeck(rows, 'd', links).map((l) => l.id)).toEqual(['a', 'b']);
    expect(linksInDeck(rows, 'e', links).map((l) => l.id)).toEqual(['a']);
    expect(deckCounts(rows, new Set(['a', 'b']))).toEqual(new Map([['d', 2], ['e', 1]]));
  });

  it('adding puts new links after the last, once each, in the order given', () => {
    expect(appendToDeck([{ link_id: 'a', position: 1 }, { link_id: 'b', position: 4 }], ['c', 'a', 'd', 'c'])).toEqual([
      { link_id: 'c', position: 5 },
      { link_id: 'd', position: 6 },
    ]);
    expect(appendToDeck([], ['x'])).toEqual([{ link_id: 'x', position: 1 }]);
  });

  it('a move renumbers 1…n and writes only the rows whose place changed', () => {
    const order = moveInDeck(['a', 'b', 'c', 'd'], 1, 2);
    expect(order).toEqual(['a', 'c', 'b', 'd']);
    const current = new Map([['a', 1], ['b', 2], ['c', 3], ['d', 4]]);
    expect(deckPositionUpdates(order, current)).toEqual([{ id: 'c', position: 2 }, { id: 'b', position: 3 }]);
  });
});

describe('opening and copying', () => {
  it('opens only http and https', () => {
    expect(openableUrl('https://a.test/x')).toBe('https://a.test/x');
    expect(openableUrl(' http://a.test ')).toBe('http://a.test/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'JAVASCRIPT:alert(1)', 'file:///etc', 'ftp://x', '', 'https://', 42, null]) {
      expect(openableUrl(bad)).toBeNull();
    }
  });

  it('copies links one per line and as Markdown, skipping ones that can’t be opened', () => {
    const links = [
      { url: 'https://a.test/1', title: 'First [one]' },
      { url: 'javascript:alert(1)', title: 'Bad' },
      { url: 'https://b.test/(x)', title: '' },
    ];
    expect(linksAsText(links)).toBe('https://a.test/1\nhttps://b.test/(x)');
    expect(linksAsMarkdown(links)).toBe('- [First \\[one\\]](https://a.test/1)\n- [b.test](https://b.test/(x%29)');
  });
});

describe('share links', () => {
  it('know a token’s shape', () => {
    expect(isDeckShareToken(`mxd_${'A'.repeat(43)}`)).toBe(true);
    for (const bad of [`mxd_${'A'.repeat(42)}`, `mxd_${'A'.repeat(44)}`, `mx_${'A'.repeat(43)}`, `mxd_${'A'.repeat(42)}=`, 'mxd_../../etc', 7]) {
      expect(isDeckShareToken(bad)).toBe(false);
    }
  });

  it('say whether they’re live', () => {
    const now = Date.parse(at);
    expect(deckShareState({ revoked_at: null, expires_at: null }, now)).toBe('live');
    expect(deckShareState({ revoked_at: null, expires_at: '2026-12-11T09:00:00Z' }, now)).toBe('expired');
    expect(deckShareState({ revoked_at: at, expires_at: null }, now)).toBe('revoked');
  });

  it('show the name and each link’s title (or host), URL and icon, and nothing else', () => {
    const shared = toPublicDeck(' Deck ', [
      { url: 'https://a.test/', title: 'A', favicon_url: 'https://a.test/f.ico', id: 'secret', user_id: 'u' } as never,
      { url: 'javascript:alert(1)', title: 'bad' },
      { url: 'https://b.test/x', title: '  ', favicon_url: 'data:image/png;base64,xx' },
    ]);
    expect(shared).toEqual({
      name: 'Deck',
      links: [
        { title: 'A', url: 'https://a.test/', favicon_url: 'https://a.test/f.ico' },
        { title: 'b.test', url: 'https://b.test/x', favicon_url: null },
      ],
    });
    expect(parsePublicDeck({ name: 'x' })).toBeNull();
    expect(parsePublicDeck('nope')).toBeNull();
  });
});

describe('density', () => {
  it('defaults to Cozy on a phone and Compact elsewhere, and reads stored values forgivingly', () => {
    expect(defaultDensity()).toBe('compact');
    expect(defaultDeckDensity(true)).toBe('compact');
    expect(defaultDeckDensity(false)).toBe('dense');
    expect(parseDensity('dense', 'cozy')).toBe('dense');
    expect(parseDensity('enormous', 'cozy')).toBe('cozy');
    expect(nextDensity('dense')).toBe('cozy');
    expect(isWorkMode('cozy')).toBe(false);
    expect(isWorkMode('compact')).toBe(true);
  });

  it('a saved view may carry one; old views without it still read', () => {
    expect(parseViewDefinition({ filters: {}, density: 'dense' }).density).toBe('dense');
    expect(parseViewDefinition({ filters: {}, density: 'nope' })).not.toHaveProperty('density');
    expect(parseViewDefinition({ filters: { types: ['link'] }, layout: 'list' })).toMatchObject({ layout: 'list' });
    expect(serializeViewDefinition(parseViewDefinition({ filters: {}, density: 'compact' }))).toMatchObject({ density: 'compact' });
  });
});

/* ---------- Through the change log ---------- */

beforeEach(() => void vi.useFakeTimers({ now: new Date(at) }));
afterEach(() => void vi.useRealTimers());
const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

const logWith = (base: Partial<Record<ChangeTable, Record<string, unknown>[]>> = {}) => {
  let n = 0;
  const rows: Partial<Record<ChangeTable, Record<string, unknown>[]>> = { ...base };
  const sent: Change[] = [];
  const log = createChangeLog({
    send: async (change) => void sent.push(change),
    newId: () => `c${(n += 1)}`,
    onConfirmed: (change) => (Object.keys(rows) as ChangeTable[]).forEach((t) => (rows[t] = applyChanges(t, rows[t]!, [change]))),
  });
  log.setOwner('u');
  return { log, sent, shown: (t: ChangeTable) => applyChanges(t, rows[t] ?? [], log.view(t)), what: () => sent.map((c) => `${c.kind} ${c.table} ${c.key}`) };
};

describe('deck changes', () => {
  it('a deck goes before its links, and a new space before a deck that lives in it', async () => {
    const t = logWith({ links: [{ id: 'l' }], decks: [], deckLinks: [] });
    t.log.create('spaces', 's', { id: 's', name: 'S' });
    t.log.create('decks', 'd', { id: 'd', name: 'D', space_id: 's' });
    t.log.create('deckLinks', filingKey('d', 'l'), { id: 'x', deck_id: 'd', link_id: 'l', position: 1 });
    expect(t.shown('deckLinks')).toMatchObject([{ deck_id: 'd', link_id: 'l', save_state: 'saving' }]);
    await settle();
    expect(t.what()).toEqual(['create spaces s', 'create decks d', 'create deckLinks d l']);
  });

  it('deleting a deck takes its links off screen; deleting one never sent sends nothing', async () => {
    const t = logWith({ decks: [{ id: 'd' }], deckLinks: [{ deck_id: 'd', link_id: 'l', position: 1 }, { deck_id: 'e', link_id: 'l', position: 1 }] });
    t.log.remove('decks', 'd');
    expect(t.shown('deckLinks')).toEqual([{ deck_id: 'e', link_id: 'l', position: 1 }]);
    t.log.create('decks', 'new', { id: 'new', name: 'N' });
    t.log.create('deckLinks', filingKey('new', 'l'), { deck_id: 'new', link_id: 'l', position: 1 });
    t.log.remove('decks', 'new');
    await settle();
    expect(t.what()).toEqual(['delete decks d']);
  });

  it('reordering quickly sends only where rows ended up', async () => {
    const t = logWith({ deckLinks: [{ deck_id: 'd', link_id: 'a', position: 1 }, { deck_id: 'd', link_id: 'b', position: 2 }] });
    t.log.update('deckLinks', filingKey('d', 'a'), { position: 2 }, { quiet: true });
    t.log.update('deckLinks', filingKey('d', 'b'), { position: 1 }, { quiet: true });
    t.log.update('deckLinks', filingKey('d', 'a'), { position: 1 }, { quiet: true });
    t.log.update('deckLinks', filingKey('d', 'b'), { position: 2 }, { quiet: true });
    await settle();
    expect(t.sent.map((c) => [c.key, c.fields.position])).toEqual([['d a', 1], ['d b', 2]]);
  });

  it('opening a deck is quiet: it doesn’t count as an edit', () => {
    const t = logWith({ decks: [{ id: 'd', updated_at: '2026-01-01' }] });
    t.log.update('decks', 'd', { last_opened_at: at }, { quiet: true });
    expect(t.shown('decks')).toEqual([{ id: 'd', updated_at: '2026-01-01', last_opened_at: at }]);
  });

  it('lands on the server once however often it’s sent', async () => {
    const data = JSON.parse(JSON.stringify({ user: { id: 'u', user_metadata: {} }, links: [{ id: 'l', url: 'https://a.test', created_at: at }, { id: 'm', url: 'https://b.test', created_at: at }], notes: [], tasks: [], jots: [], spaces: [], tags: [], linkTags: [], noteTags: [], taskTags: [], spaceLinks: [], spaceNotes: [], spaceTasks: [], views: [] })) as MemoryData;
    const repo = createMemoryRepository(data);
    const send = createChangeSender(repo);
    const change = (over: Partial<Change>): Change => ({ id: 'c', table: 'decks', key: 'd', kind: 'create', fields: {}, owner: 'u', at, attempts: 0, status: 'waiting', nextAttemptAt: 0, lastError: null, ...over });
    const all = [
      change({ fields: { name: 'Deck', position: 1, layout: { density: 'dense' } } }),
      change({ table: 'deckLinks', key: 'd l', fields: { id: 'r1', position: 1 } }),
      change({ table: 'deckLinks', key: 'd m', fields: { id: 'r2', position: 2 } }),
      change({ table: 'deckLinks', key: 'd l', kind: 'update', fields: { position: 3 } }),
      change({ kind: 'update', fields: { last_opened_at: '2026-12-11T11:00:00.000Z' } }),
    ];
    for (const c of [...all, ...all]) await send(c);
    const [made] = await repo.decks.getAll();
    expect(made).toMatchObject({ id: 'd', name: 'Deck', position: 1, layout: { density: 'dense' }, last_opened_at: '2026-12-11T11:00:00.000Z', updated_at: at });
    expect((await repo.deckLinks.getAll()).map((r) => [r.link_id, r.position])).toEqual([['l', 3], ['m', 2]]);
    await send(change({ table: 'deckLinks', key: 'd m', kind: 'delete' }));
    await send(change({ table: 'deckLinks', key: 'd m', kind: 'delete' }));
    expect(await repo.deckLinks.getAll()).toHaveLength(1);
    await send(change({ kind: 'delete' }));
    expect(await repo.decks.getAll()).toEqual([]);
    expect(await repo.deckLinks.getAll()).toEqual([]);
  });
});
