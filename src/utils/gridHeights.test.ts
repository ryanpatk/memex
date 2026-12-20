import { describe, expect, it } from 'vitest';
import { heightBucket, heightsIn, setHeight, tokenHash } from './gridHeights';

describe('measured grid heights', () => {
  it('keeps a set per density and pixel width', () => {
    expect(heightBucket('compact', 287.6)).toBe('compact|288');
    expect(heightBucket('cozy', 287.6)).not.toBe(heightBucket('compact', 287.6));
    setHeight(heightBucket('compact', 288), 'link:a', { height: 210, width: 287.6, token: tokenHash('t1') });
    expect(heightsIn('compact|288').get('link:a')?.height).toBe(210);
    expect(heightsIn('cozy|288').get('link:a')).toBeUndefined();
  });

  it('hashes a size token to a stable number', () => {
    expect(tokenHash('c|mc|p|2026-12-01|0.525|x+0|done120')).toBe(tokenHash('c|mc|p|2026-12-01|0.525|x+0|done120'));
    expect(tokenHash('c|mc|p|2026-12-01|0.525|x+0|done120')).not.toBe(tokenHash('c|mc|p|2026-12-01|1|x+0|done120'));
    expect(Number.isInteger(tokenHash(''))).toBe(true);
  });

  it('works without IndexedDB (memory only)', () => {
    setHeight('cozy|340', 'note:n', { height: 300, width: 340, token: 1 });
    setHeight('cozy|340', 'note:n', { height: 320, width: 340, token: 2 });
    expect(heightsIn('cozy|340').get('note:n')).toEqual({ height: 320, width: 340, token: 2 });
  });
});
