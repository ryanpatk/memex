/*
 * X ids are Snowflakes: the top bits are milliseconds since X's epoch
 * (2010-11-04T01:42:54.657Z). A bookmark entry's `sortIndex` in X's
 * Bookmarks timeline is such an id minted when you bookmarked the post, so
 * it decodes to the bookmark's time, which is not the post's own time
 * (docs/extension-sync.md → X).
 */

export const X_EPOCH_MS = 1288834974657n;

/** Snowflake → epoch ms, or null when it isn't one. */
export function snowflakeMs(id: unknown): number | null {
  if (typeof id !== 'string' && typeof id !== 'number' && typeof id !== 'bigint') return null;
  const text = String(id);
  if (!/^\d{1,20}$/.test(text)) return null;
  const big = BigInt(text);
  if (big > 0xffffffffffffffffn) return null;
  return Number((big >> 22n) + X_EPOCH_MS);
}

export interface BookmarkTimeOptions {
  /** The post's own id: a bookmark can't be older than the post it marks. */
  postId?: string | null;
  now?: number;
}

/**
 * When a post was bookmarked, from its timeline entry's `sortIndex`, as an
 * ISO string; null when sortIndex is missing, isn't a Snowflake, is the
 * post's own id, is older than the post, is before 2010-11-04, or is more
 * than 5 minutes in the future. Never falls back to the post's time.
 */
export function xBookmarkTime(sortIndex: unknown, { postId, now = Date.now() }: BookmarkTimeOptions = {}): string | null {
  const ms = snowflakeMs(sortIndex);
  if (ms == null) return null;
  if (ms <= Number(X_EPOCH_MS) || ms > now + 5 * 60_000) return null;
  if (postId != null) {
    if (String(sortIndex) === String(postId)) return null;
    const postMs = snowflakeMs(postId);
    if (postMs != null && ms < postMs) return null;
  }
  return new Date(ms).toISOString();
}
