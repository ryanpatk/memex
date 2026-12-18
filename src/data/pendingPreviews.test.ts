import { describe, expect, it } from 'vitest';
import {
  PENDING_PREVIEW_MAX_AGE_MS,
  PENDING_PREVIEW_MIN_AGE_MS,
  PENDING_PREVIEW_POLL_MS,
  pendingPreviewInterval,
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
