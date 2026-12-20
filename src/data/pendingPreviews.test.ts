import { describe, expect, it } from 'vitest';
import {
  PENDING_PREVIEW_BATCH,
  PENDING_PREVIEW_MAX_AGE_MS,
  PENDING_PREVIEW_MIN_AGE_MS,
  PENDING_PREVIEW_POLL_MS,
  pendingPreviewCandidates,
  pendingPreviewIds,
  pendingPreviewInterval,
  pollPendingPreviews,
  type PendingPreviewRow,
} from './pendingPreviews';

const NOW = Date.parse('2026-12-17T18:00:00.000Z');
const at = (ageMs: number) => new Date(NOW - ageMs).toISOString();
const row = (id: string, ageMs: number, status: PendingPreviewRow['content_status'] = 'pending'): PendingPreviewRow => ({
  id,
  content_status: status,
  created_at: at(ageMs),
});

describe('pending preview polling', () => {
  it('does not poll a list with nothing waiting, or a save this visit is filling', () => {
    expect(pendingPreviewInterval(undefined, NOW, () => false)).toBe(false);
    expect(pendingPreviewInterval([], NOW, () => false)).toBe(false);
    expect(pendingPreviewInterval([row('a', 10_000, 'done')], NOW, () => false)).toBe(false);
    expect(pendingPreviewInterval([row('a', 10_000)], NOW, (id) => id === 'a')).toBe(false);
  });

  it('polls an external pending row, and only inside the window', () => {
    const external = () => false;
    expect(pendingPreviewInterval([row('a', PENDING_PREVIEW_MIN_AGE_MS - 1)], NOW, external)).toBe(false);
    expect(pendingPreviewInterval([row('a', PENDING_PREVIEW_MIN_AGE_MS)], NOW, external)).toBe(PENDING_PREVIEW_POLL_MS);
    expect(pendingPreviewInterval([row('a', 30_000, 'failed')], NOW, external)).toBe(false);
    expect(pendingPreviewInterval([row('a', PENDING_PREVIEW_MAX_AGE_MS)], NOW, external)).toBe(false);
    expect(pendingPreviewInterval([row('old', PENDING_PREVIEW_MAX_AGE_MS), row('fresh', 8_000)], NOW, external)).toBe(PENDING_PREVIEW_POLL_MS);
  });

  it('ignores a pending row with no time', () => {
    expect(pendingPreviewInterval([{ id: 'a', content_status: 'pending', created_at: null }], NOW, () => false)).toBe(false);
  });
});

describe('targeted preview polling', () => {
  const external = () => false;
  /** A big list with a few previews still on their way. */
  const library = () => [
    row('fresh', 1_000),
    row('waiting-1', 5_000),
    row('local', 6_000),
    row('waiting-2', 60_000),
    row('done', 7_000, 'done'),
    row('too-old', PENDING_PREVIEW_MAX_AGE_MS + 1),
    ...Array.from({ length: 20_000 }, (_, i) => row(`settled-${i}`, 3_600_000 + i, 'done')),
  ];

  it('names only the rows waiting now, never a local save, at most a batch', () => {
    expect(pendingPreviewIds(library(), NOW, (id) => id === 'local')).toEqual(['waiting-1', 'waiting-2']);
    const many = Array.from({ length: 120 }, (_, i) => row(`p${i}`, 10_000));
    expect(pendingPreviewIds(many, NOW, external)).toHaveLength(PENDING_PREVIEW_BATCH);
  });

  it('keeps a too-young row as a candidate, so the poll waits for it', () => {
    expect(pendingPreviewCandidates(library(), NOW, (id) => id === 'local')).toEqual(['fresh', 'waiting-1', 'waiting-2']);
    expect(pendingPreviewCandidates(undefined, NOW, external)).toEqual([]);
  });

  it('re-reads just the waiting rows and patches them in, never the whole list', async () => {
    let rows = library();
    const asked: string[][] = [];
    const left = await pollPendingPreviews({
      rows: () => rows,
      isLocal: (id) => id === 'local',
      now: () => NOW,
      readRows: async (ids) => {
        asked.push(ids);
        // One preview landed, the other is still on its way
        return ids.map((id) => ({ ...row(id, 5_000), content_status: id === 'waiting-1' ? 'done' : 'pending' }));
      },
      patch: (fresh) => {
        const byId = new Map(fresh.map((r) => [r.id, r]));
        rows = rows.map((r) => byId.get(r.id) ?? r);
      },
    });
    expect(asked).toEqual([['waiting-1', 'waiting-2']]);
    expect(rows.find((r) => r.id === 'waiting-1')?.content_status).toBe('done');
    // still waiting: the young one and waiting-2
    expect(left).toBe(2);
  });

  it('reads nothing while every waiting row is too young, and says to stop when none is left', async () => {
    const readRows = async () => {
      throw new Error('should not read');
    };
    expect(await pollPendingPreviews({ rows: () => [row('fresh', 500)], isLocal: external, now: () => NOW, readRows, patch: () => {} })).toBe(1);
    expect(await pollPendingPreviews({ rows: () => [row('done', 5_000, 'done')], isLocal: external, now: () => NOW, readRows, patch: () => {} })).toBe(0);
  });

  it('patches nothing when the read comes back empty (the row was deleted meanwhile)', async () => {
    let patched = false;
    await pollPendingPreviews({
      rows: () => [row('gone', 5_000)],
      isLocal: external,
      now: () => NOW,
      readRows: async () => [],
      patch: () => {
        patched = true;
      },
    });
    expect(patched).toBe(false);
  });
});
