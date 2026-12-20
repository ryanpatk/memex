import { describe, expect, it } from 'vitest';
import { snowflakeMs, X_SNOWFLAKE_MIN_ID, xCreatedAt, xPostedAt } from './snowflake';

// Invented ids, built from known instants: (ms − X epoch) << 22, plus worker and sequence bits.
const POST_ID = '1675112010347446272'; // 2023-07-01T12:00:00.000Z
const LATER_ID = '1768570382714949639'; // 2024-03-15T09:30:12.345Z
const NOW = Date.UTC(2026, 11, 18);

describe('X Snowflake dates', () => {
  it('decodes an id to the exact millisecond, the formula (id >> 22) + 1288834974657', () => {
    expect(snowflakeMs(LATER_ID)).toBe(Date.UTC(2024, 2, 15, 9, 30, 12, 345));
    expect(snowflakeMs(LATER_ID)).toBe(Number((BigInt(LATER_ID) >> 22n) + 1288834974657n));
  });

  it('reads a post’s own id as when it was posted', () => {
    expect(xPostedAt(POST_ID, NOW)).toBe('2023-07-01T12:00:00.000Z');
    expect(xPostedAt(BigInt(POST_ID), NOW)).toBe('2023-07-01T12:00:00.000Z');
  });

  it('gives no date for an id from before Snowflakes, or one that isn’t an id', () => {
    expect(xPostedAt('20', NOW)).toBeNull(); // 2006: a plain counter
    expect(xPostedAt('29700000000', NOW)).toBeNull(); // the last counter ids, late 2010
    expect(xPostedAt((X_SNOWFLAKE_MIN_ID - 1n).toString(), NOW)).toBeNull();
    expect(xPostedAt(X_SNOWFLAKE_MIN_ID.toString(), NOW)).not.toBeNull();
    expect(xPostedAt(undefined, NOW)).toBeNull();
    expect(xPostedAt('', NOW)).toBeNull();
    expect(xPostedAt('cursor-bottom-123', NOW)).toBeNull();
    expect(xPostedAt('99999999999999999999', NOW)).toBeNull(); // past 64 bits
  });

  it('gives no date in the future', () => {
    expect(xPostedAt(LATER_ID, Date.UTC(2020, 0, 1))).toBeNull();
  });
});

describe('legacy.created_at', () => {
  it('reads X’s own format, in any offset', () => {
    expect(xCreatedAt('Wed Oct 10 20:19:24 +0000 2018', NOW)).toBe('2018-10-10T20:19:24.000Z');
    expect(xCreatedAt('Tue Mar 21 20:50:14 +0000 2006', NOW)).toBe('2006-03-21T20:50:14.000Z');
    expect(xCreatedAt('Sat Jul 01 07:00:00 -0500 2023', NOW)).toBe('2023-07-01T12:00:00.000Z');
  });

  it('refuses anything else', () => {
    for (const bad of [undefined, 12, '', '2018-10-10T20:19:24Z', 'Wed Oct 32 20:19:24 +0000 2018', 'Wed Feb 30 20:19:24 +0000 2018',
      'Wed Oct 10 24:00:00 +0000 2018', 'Wed Foo 10 20:19:24 +0000 2018', 'Mon Jan 02 00:00:00 +0000 2006']) {
      expect(xCreatedAt(bad, NOW)).toBeNull();
    }
    expect(xCreatedAt('Wed Oct 10 20:19:24 +0000 2030', NOW)).toBeNull(); // the future
  });
});
