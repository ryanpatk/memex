import { describe, expect, it, vi } from 'vitest';
import {
  FULL_SYNC_MAX_AGE_MS,
  MISMATCH_RESYNC_MIN_MS,
  SYNC_OVERLAP_MS,
  compareLinksNewestFirst,
  earlierOf,
  fullSyncReason,
  laterOf,
  mergeLinkDelta,
  newestUpdate,
  patchLinkRows,
  sortLinksNewestFirst,
  syncLinks,
  type LinkSyncPorts,
} from './linkSync';
import type { LinkDelta } from './repository';
import type { LinkWithTag } from './types';

const T0 = Date.parse('2026-12-19T12:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

const link = (id: string, createdMs: number, updatedMs = createdMs, extra: Partial<LinkWithTag> = {}): LinkWithTag => ({
  id,
  project_id: 'p',
  user_id: 'u',
  url: `https://example.test/${id}`,
  title: `[test] ${id}`,
  created_at: iso(createdMs),
  updated_at: iso(updatedMs),
  order_index: 0,
  ...extra,
});

/** Ten links, newest first: l0 created last. */
const base = () => Array.from({ length: 10 }, (_, i) => link(`l${i}`, T0 - (i + 1) * 60_000));

/** A clock that moves forward by `step` each time it's read. */
const ticking = (start: number, step = 100) => {
  let now = start;
  return () => {
    const at = now;
    now += step;
    return at;
  };
};

const ports = (overrides: Partial<LinkSyncPorts> & { all?: LinkWithTag[]; delta?: LinkDelta; count?: number | Error }): LinkSyncPorts & {
  getAll: ReturnType<typeof vi.fn>;
  getDelta: ReturnType<typeof vi.fn>;
} => {
  const getAll = vi.fn(async (options?: { onProgress?: (p: { loaded: number; total: number | null }) => void }) => {
    const rows = overrides.all ?? [];
    options?.onProgress?.({ loaded: rows.length, total: rows.length });
    return rows;
  });
  const getDelta = vi.fn(async () => overrides.delta ?? { supported: true as const, upserts: [], deletedIds: [], watermark: null });
  const count = overrides.count;
  return {
    links: { getAll, getDelta },
    countLinks:
      count === undefined
        ? undefined
        : async () => {
            if (count instanceof Error) throw count;
            return count;
          },
    now: overrides.now ?? ticking(T0),
    onProgress: overrides.onProgress,
    force: overrides.force,
    getAll,
    getDelta,
  };
};

describe('when a full read is needed', () => {
  const fresh = { rows: base(), watermark: iso(T0 - 1000), lastFullSyncAt: T0 - 3_600_000 };
  it('says why: forced, cold, no watermark, stale, or none', () => {
    expect(fullSyncReason(fresh, T0, true)).toBe('forced');
    expect(fullSyncReason({}, T0)).toBe('cold');
    expect(fullSyncReason({ ...fresh, rows: null }, T0)).toBe('cold');
    expect(fullSyncReason({ ...fresh, watermark: null }, T0)).toBe('no-watermark');
    expect(fullSyncReason({ ...fresh, watermark: 'not a time' }, T0)).toBe('no-watermark');
    expect(fullSyncReason({ ...fresh, lastFullSyncAt: null }, T0)).toBe('stale');
    expect(fullSyncReason({ ...fresh, lastFullSyncAt: T0 - FULL_SYNC_MAX_AGE_MS - 1 }, T0)).toBe('stale');
    // A full read "from the future" (a clock set back) can't be trusted either
    expect(fullSyncReason({ ...fresh, lastFullSyncAt: T0 + 3_600_000 }, T0)).toBe('stale');
    expect(fullSyncReason(fresh, T0)).toBeNull();
  });
});

describe('syncLinks: a full read', () => {
  it('reads everything on a cold start, with progress, and starts the next delta before the read began', async () => {
    const rows = [link('a', T0 - 5000, T0 - 2000), link('b', T0 - 9000, T0 - 1000)];
    const progress: unknown[] = [];
    const p = ports({ all: rows, onProgress: (x) => progress.push(x), now: ticking(T0, 500) });
    const result = await syncLinks({}, p);
    expect(result.mode).toBe('full');
    expect(result.reason).toBe('cold');
    expect(result.rows).toBe(rows);
    expect(p.getDelta).not.toHaveBeenCalled();
    expect(progress).toEqual([{ loaded: 2, total: 2, mode: 'full' }]);
    // newest updated_at (T0 - 1000) less the read's own length (500ms)
    expect(result.watermark).toBe(iso(T0 - 1000 - 500));
    expect(result.lastFullSyncAt).toBe(T0 + 1000);
  });

  it('never starts the next delta past when the read began, whatever updated_at says', async () => {
    // A capture's savedAt can date a row ahead of the server's clock (up to five minutes)
    const rows = [link('ahead', T0 - 5000, T0 + 5 * 60_000), link('b', T0 - 9000, T0 - 1000)];
    const result = await syncLinks({}, ports({ all: rows, now: ticking(T0, 500) }));
    // The read began at T0 + 500 and took 500ms
    expect(result.watermark).toBe(iso(T0));
  });

  it('has no watermark for an empty account', async () => {
    const result = await syncLinks({}, ports({ all: [] }));
    expect(result.watermark).toBeNull();
    expect(result.rows).toEqual([]);
  });
});

describe('syncLinks: a delta', () => {
  const state = () => ({ rows: base(), watermark: iso(T0 - 30_000), lastFullSyncAt: T0 - 3_600_000 });

  it('asks for what changed since the watermark less the overlap, and lays it over the cache', async () => {
    const s = state();
    const changed = { ...s.rows[3], title: '[test] renamed', updated_at: iso(T0 - 5000) };
    const added = link('new', T0 - 1000, T0 - 1000);
    const p = ports({
      delta: { supported: true, upserts: [changed, added], deletedIds: ['l5', 'not-here'], watermark: iso(T0 - 1000) },
      count: 10,
      now: ticking(T0, 200),
    });
    const result = await syncLinks(s, p);
    expect(p.getAll).not.toHaveBeenCalled();
    expect(p.getDelta).toHaveBeenCalledWith(iso(T0 - 30_000 - SYNC_OVERLAP_MS), expect.anything());
    expect(result.mode).toBe('delta');
    expect(result.rows.map((row) => row.id)).toEqual(['new', 'l0', 'l1', 'l2', 'l3', 'l4', 'l6', 'l7', 'l8', 'l9']);
    expect(result.rows[4]).toBe(changed);
    // Untouched rows keep their identity (nothing re-renders, nothing is written again)
    expect(result.rows[1]).toBe(s.rows[0]);
    expect(result.rows[9]).toBe(s.rows[9]);
    expect(result.changed).toBe(2);
    expect(result.removed).toBe(1);
    expect(result.lastFullSyncAt).toBe(s.lastFullSyncAt);
    // The newest server time seen, less how long the delta took (getDelta ran between two clock reads)
    expect(Date.parse(result.watermark as string)).toBeLessThanOrEqual(T0 - 1000);
    expect(Date.parse(result.watermark as string)).toBeGreaterThan(T0 - 30_000);
  });

  it('keeps the same rows array when nothing changed, and the old watermark', async () => {
    const s = state();
    const result = await syncLinks(s, ports({ count: 10 }));
    expect(result.rows).toBe(s.rows);
    expect(result.watermark).toBe(s.watermark);
    expect(result.mode).toBe('delta');
  });

  it('never moves the watermark back', async () => {
    const s = state();
    const result = await syncLinks(s, ports({ delta: { supported: true, upserts: [], deletedIds: ['l1'], watermark: iso(T0 - 10 * 60_000) } }));
    expect(result.watermark).toBe(s.watermark);
  });

  it('reads everything when the database has no tombstones yet', async () => {
    const all = base();
    const p = ports({ all, delta: { supported: false, reason: 'no-tombstones' } });
    const result = await syncLinks(state(), p);
    expect(result.mode).toBe('full');
    expect(result.reason).toBe('no-tombstones');
    expect(result.rows).toBe(all);
  });

  it('heals itself when the merged count disagrees with the server', async () => {
    const all = [...base(), link('missed', T0 - 20 * 60_000)];
    const p = ports({ all, count: 11 });
    const result = await syncLinks(state(), p);
    expect(result.mode).toBe('full');
    expect(result.reason).toBe('count-mismatch');
    expect(result.rows).toHaveLength(11);
  });

  it('doesn’t loop on a count that won’t settle: not again within ten minutes of a full read', async () => {
    const recent = { ...state(), lastFullSyncAt: T0 - MISMATCH_RESYNC_MIN_MS / 2 };
    const p = ports({ count: 12 });
    const result = await syncLinks(recent, p);
    expect(result.mode).toBe('delta');
    expect(p.getAll).not.toHaveBeenCalled();
  });

  it('goes on without the check when the count fails', async () => {
    const result = await syncLinks(state(), ports({ count: new Error('offline') }));
    expect(result.mode).toBe('delta');
  });

  it('reads everything when asked to', async () => {
    const all = base();
    const result = await syncLinks(state(), ports({ all, force: true }));
    expect(result.reason).toBe('forced');
  });
});

describe('mergeLinkDelta', () => {
  it('returns the base itself when there is nothing to do', () => {
    const rows = base();
    expect(mergeLinkDelta(rows, { upserts: [], deletedIds: [] })).toBe(rows);
    expect(mergeLinkDelta(rows, { upserts: [rows[2]], deletedIds: ['absent'] })).toBe(rows);
  });

  it('keeps the newer of a row seen twice, and lets a delete win', () => {
    const rows = base();
    const older = { ...rows[1], title: '[test] older', updated_at: iso(T0 - 9000) };
    const newer = { ...rows[1], title: '[test] newer', updated_at: iso(T0 - 1000) };
    const merged = mergeLinkDelta(rows, { upserts: [newer, older, { ...rows[2], title: '[test] x' }], deletedIds: [rows[2].id] });
    expect(merged.find((row) => row.id === 'l1')?.title).toBe('[test] newer');
    expect(merged.some((row) => row.id === 'l2')).toBe(false);
    expect(merged).toHaveLength(9);
  });

  it('puts new rows and rows whose creation time changed in order', () => {
    const rows = base();
    const moved = { ...rows[0], created_at: iso(T0 - 5.5 * 60_000) };
    const between = link('between', T0 - 2.5 * 60_000);
    const oldest = link('oldest', T0 - 99 * 60_000);
    const merged = mergeLinkDelta(rows, { upserts: [oldest, moved, between], deletedIds: [] });
    expect(merged.map((row) => row.id)).toEqual(['l1', 'between', 'l2', 'l3', 'l4', 'l0', 'l5', 'l6', 'l7', 'l8', 'l9', 'oldest']);
    expect(merged).toEqual(sortLinksNewestFirst(merged));
  });

  it('dedupes against the base: a row already there is replaced, not added', () => {
    const rows = base();
    const merged = mergeLinkDelta(rows, { upserts: [{ ...rows[4], title: '[test] new title' }], deletedIds: [] });
    expect(merged).toHaveLength(10);
    expect(new Set(merged.map((row) => row.id)).size).toBe(10);
  });
});

describe('patchLinkRows', () => {
  it('puts re-read rows in place, adds nothing, and keeps the base when nothing changed', () => {
    const rows = base();
    const fresh = { ...rows[3], preview_image_url: 'https://img.example.test/3.png' };
    const patched = patchLinkRows(rows, [fresh, link('elsewhere', T0)]);
    expect(patched).toHaveLength(10);
    expect(patched[3]).toBe(fresh);
    expect(patched[2]).toBe(rows[2]);
    expect(patchLinkRows(rows, [])).toBe(rows);
    expect(patchLinkRows(rows, [rows[1]])).toBe(rows);
  });
});

describe('order and times', () => {
  it('sorts newest first, ties by id, the way the server pages', () => {
    const same = iso(T0);
    const rows = [link('b', T0), link('c', T0 - 1), link('a', T0), { ...link('z', 0), created_at: same.replace('.000Z', 'Z') }];
    const sorted = sortLinksNewestFirst(rows).map((row) => row.id);
    expect(sorted.slice(0, 3)).toEqual(['a', 'b', 'z']);
    expect(sorted[3]).toBe('c');
    expect([...rows].sort(compareLinksNewestFirst).map((row) => row.id)).toEqual(sorted);
  });

  it('finds the newest update and the later of two times', () => {
    expect(newestUpdate([link('a', 0, T0 - 5), link('b', 0, T0 - 1), { ...link('c', 0), updated_at: undefined as unknown as string }])).toBe(iso(T0 - 1));
    expect(newestUpdate([])).toBeNull();
    expect(laterOf(iso(T0), iso(T0 + 1))).toBe(iso(T0 + 1));
    expect(laterOf(null, iso(T0))).toBe(iso(T0));
    expect(laterOf(iso(T0), null)).toBe(iso(T0));
    expect(laterOf(null, undefined)).toBeNull();
    expect(earlierOf(iso(T0), iso(T0 + 1))).toBe(iso(T0));
    expect(earlierOf(null, iso(T0))).toBe(iso(T0));
    expect(earlierOf(iso(T0), 'not a time')).toBe(iso(T0));
    expect(earlierOf(null, undefined)).toBeNull();
  });
});
