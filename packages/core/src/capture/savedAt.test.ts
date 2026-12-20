import { describe, expect, it } from 'vitest';
import { parseCaptureDates, parsePostedAt, parseSavedAt, resyncCreatedAt } from './savedAt';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

describe('savedAt', () => {
  it('accepts ISO date-times with a zone and returns them in UTC', () => {
    expect(parseSavedAt('2024-03-15T09:30:12.345Z', NOW)).toEqual({ ok: true, value: '2024-03-15T09:30:12.345Z' });
    expect(parseSavedAt('2024-03-15T10:30:12+01:00', NOW)).toEqual({ ok: true, value: '2024-03-15T09:30:12.000Z' });
    expect(parseSavedAt(undefined, NOW)).toEqual({ ok: true, value: null });
    expect(parseSavedAt(null, NOW)).toEqual({ ok: true, value: null });
  });

  it('allows five minutes of clock skew and no more', () => {
    expect(parseSavedAt(new Date(NOW + 4 * 60_000).toISOString(), NOW).ok).toBe(true);
    expect(parseSavedAt(new Date(NOW + 6 * 60_000).toISOString(), NOW)).toEqual({ ok: false, error: 'savedAt is in the future' });
  });

  it('refuses dates before 2005-01-01', () => {
    expect(parseSavedAt('2005-01-01T00:00:00.000Z', NOW).ok).toBe(true);
    expect(parseSavedAt('2004-12-31T23:59:59.999Z', NOW)).toEqual({ ok: false, error: 'savedAt is before 2005-01-01' });
  });

  it('refuses anything that isn’t an ISO date-time with a zone', () => {
    for (const bad of ['yesterday', '2024-03-15', '2024-03-15T09:30:12', 1710495012345, '2024-02-30T00:00:00Z', 'Fri, 15 Mar 2024 09:30:12 GMT', {}]) {
      expect(parseSavedAt(bad, NOW).ok, String(bad)).toBe(false);
    }
  });
});

describe('postedAt', () => {
  it('goes back to the web’s first years, not further', () => {
    expect(parsePostedAt('1999-12-31T23:59:59Z', NOW)).toEqual({ ok: true, value: '1999-12-31T23:59:59.000Z' });
    expect(parsePostedAt('1990-12-31T23:59:59Z', NOW)).toEqual({ ok: false, error: 'postedAt is before 1991-01-01' });
    expect(parsePostedAt(new Date(NOW + 6 * 60_000).toISOString(), NOW)).toEqual({ ok: false, error: 'postedAt is in the future' });
  });
});

describe('a capture’s dates', () => {
  const X_POST = '1675112010347446272'; // 2023-07-01T12:00:00.000Z
  const x = { source: 'x' as const, sourceId: X_POST };
  const pin = { source: 'pinterest' as const, sourceId: '4400000000000001' };

  it('reads an X post’s time from its id and never gives X a platform save time', () => {
    expect(parseCaptureDates({ savedAt: '2024-03-15T09:30:12.345Z' }, x, NOW)).toEqual({ ok: true, value: { postedAt: '2023-07-01T12:00:00.000Z', platformSavedAt: null } });
    expect(parseCaptureDates({ platformSavedAt: '2024-03-15T09:30:12.345Z', postedAt: '2001-01-01T00:00:00Z' }, x, NOW)).toEqual({
      ok: true,
      value: { postedAt: '2023-07-01T12:00:00.000Z', platformSavedAt: null },
    });
    expect(parseCaptureDates({ postedAt: '2006-03-21T20:50:14Z' }, { source: 'x', sourceId: '20' }, NOW)).toEqual({ ok: true, value: { postedAt: '2006-03-21T20:50:14.000Z', platformSavedAt: null } });
  });

  it('reads an older client’s savedAt as the platform save time, except on X', () => {
    expect(parseCaptureDates({ savedAt: '2020-03-05T18:21:33Z' }, pin, NOW)).toEqual({ ok: true, value: { postedAt: null, platformSavedAt: '2020-03-05T18:21:33.000Z' } });
    // A client that sends the new fields means them: its savedAt is for older servers.
    expect(parseCaptureDates({ postedAt: '2015-01-01T00:00:00Z', savedAt: '2015-01-01T00:00:00Z' }, { source: 'youtube', sourceId: 'aaaaaaaaaa1' }, NOW)).toEqual({
      ok: true,
      value: { postedAt: '2015-01-01T00:00:00.000Z', platformSavedAt: null },
    });
    expect(parseCaptureDates({}, pin, NOW)).toEqual({ ok: true, value: { postedAt: null, platformSavedAt: null } });
    expect(parseCaptureDates({ savedAt: 'soon' }, pin, NOW).ok).toBe(false);
  });

  it('files a resync under the platform save, else the post, else the run’s time', () => {
    const run = '2026-12-18T11:59:59.990Z';
    expect(resyncCreatedAt({ platformSavedAt: '2020-01-01T00:00:00.000Z', postedAt: '2019-01-01T00:00:00.000Z' }, run)).toBe('2020-01-01T00:00:00.000Z');
    expect(resyncCreatedAt({ platformSavedAt: null, postedAt: '2019-01-01T00:00:00.000Z' }, run)).toBe('2019-01-01T00:00:00.000Z');
    expect(resyncCreatedAt({ platformSavedAt: null, postedAt: null }, run)).toBe(run);
  });
});
