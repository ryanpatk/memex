import { describe, expect, it } from 'vitest';
import { snowflakeMs, xBookmarkTime } from './snowflake';

// Invented ids, built from known instants: (ms − X epoch) << 22, plus worker and sequence bits.
const BOOKMARK_SORT_INDEX = '1768570382714949639'; // 2024-03-15T09:30:12.345Z
const POST_ID = '1675112010347446272'; // 2023-07-01T12:00:00.000Z
const NOW = Date.UTC(2026, 11, 18);

describe('X Snowflake dates', () => {
  it('decodes a sortIndex to the exact millisecond, the formula (id >> 22) + 1288834974657', () => {
    expect(snowflakeMs(BOOKMARK_SORT_INDEX)).toBe(Date.UTC(2024, 2, 15, 9, 30, 12, 345));
    expect(snowflakeMs(BOOKMARK_SORT_INDEX)).toBe(Number((BigInt(BOOKMARK_SORT_INDEX) >> 22n) + 1288834974657n));
    expect(xBookmarkTime(BOOKMARK_SORT_INDEX, { postId: POST_ID, now: NOW })).toBe('2024-03-15T09:30:12.345Z');
  });

  it('is the bookmark’s time, never the post’s', () => {
    expect(xBookmarkTime(BOOKMARK_SORT_INDEX, { postId: POST_ID, now: NOW })).not.toBe(new Date(snowflakeMs(POST_ID)!).toISOString());
    // A sortIndex that is just the post id says nothing about the bookmark.
    expect(xBookmarkTime(POST_ID, { postId: POST_ID, now: NOW })).toBeNull();
    // A "bookmark" older than its post is not a bookmark time.
    expect(xBookmarkTime(POST_ID, { postId: BOOKMARK_SORT_INDEX, now: NOW })).toBeNull();
  });

  it('omits the date when sortIndex is missing or out of range', () => {
    expect(xBookmarkTime(undefined)).toBeNull();
    expect(xBookmarkTime('')).toBeNull();
    expect(xBookmarkTime('cursor-bottom-123')).toBeNull();
    expect(xBookmarkTime('12')).toBeNull(); // before X's epoch: not a Snowflake
    expect(xBookmarkTime('99999999999999999999')).toBeNull(); // past 64 bits
    expect(xBookmarkTime(BOOKMARK_SORT_INDEX, { now: Date.UTC(2020, 0, 1) })).toBeNull(); // in the future
  });
});
