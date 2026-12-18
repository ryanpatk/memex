import { describe, expect, it } from 'vitest';
import { parseSavedAt } from './savedAt';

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
