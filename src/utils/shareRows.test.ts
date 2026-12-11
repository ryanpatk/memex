import { describe, expect, it } from 'vitest';
import { shareRows } from './shareRows';

const share = shareRows<{ id: string; title?: string }>((row) => row.id);

describe('shareRows', () => {
  const before = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];

  it('keeps every row it already had when one is added at the top', () => {
    const after = [{ id: 'new' }, { id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
    const out = share(before, after) as typeof before;
    expect(out).toEqual(after);
    expect(out[1]).toBe(before[0]);
    expect(out[2]).toBe(before[1]);
  });

  it('gives back the same list when nothing changed, and a new row when one did', () => {
    expect(share(before, JSON.parse(JSON.stringify(before)))).toBe(before);
    const out = share(before, [{ id: 'a', title: 'A' }, { id: 'b', title: 'Better' }]) as typeof before;
    expect(out).not.toBe(before);
    expect(out[0]).toBe(before[0]);
    expect(out[1]).toEqual({ id: 'b', title: 'Better' });
    expect(share(before, [before[1], before[0]])).toEqual([before[1], before[0]]);
    expect(share(before, [before[0]])).toEqual([before[0]]);
  });

  it('starts from nothing', () => {
    expect(share(undefined, before)).toBe(before);
  });
});
