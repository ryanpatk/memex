import { describe, expect, it } from 'vitest';
import { patchCounts } from './patchCounts';

describe('patchCounts', () => {
  const counts = { links: 1487, notes: 101, tasks: 3, openTasks: 2, jots: 426 };
  const rows = (n: number) => Array.from({ length: n }, () => ({}));

  it('follows the lists that are loaded, done tasks apart, and leaves the rest', () => {
    expect(patchCounts(counts, { links: rows(1488) })).toEqual({ ...counts, links: 1488 });
    expect(patchCounts(counts, { tasks: [{ is_done: true }, { is_done: false }] })).toEqual({ ...counts, tasks: 2, openTasks: 1 });
  });

  it('is the same object when nothing changed', () => {
    expect(patchCounts(counts, { links: rows(1487), jots: rows(426) })).toBe(counts);
    expect(patchCounts(counts, {})).toBe(counts);
  });
});
