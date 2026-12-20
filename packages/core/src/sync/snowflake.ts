/*
 * X ids are Snowflakes: the top bits are milliseconds since X's epoch
 * (2010-11-04T01:42:54.657Z). A post's own id therefore decodes to when the
 * post was written: its posted_at (docs/extension-sync.md → Dates).
 *
 * A bookmark entry's `sortIndex` in X's Bookmarks timeline is NOT a time.
 * It looks like a Snowflake, but it is an opaque, monotonic ordering key
 * that lags behind real time (decoded, a bookmark made in 2026 reads as
 * 2024), so it is used only for the order of the list, never as a date.
 * X exposes no bookmark time at all; a synced bookmark has no
 * platform_saved_at.
 */

export const X_EPOCH_MS = 1288834974657n;

/**
 * The smallest id read as a Snowflake. Before 2010-11-04 X numbered posts
 * with a plain counter that never reached 30 billion; anything below this
 * (which decodes to X's epoch plus a few seconds) is one of those, and its
 * date can't be read from the id.
 */
export const X_SNOWFLAKE_MIN_ID = 100_000_000_000n;

/** Snowflake → epoch ms, or null when it isn't one. */
export function snowflakeMs(id: unknown): number | null {
  if (typeof id !== 'string' && typeof id !== 'number' && typeof id !== 'bigint') return null;
  const text = String(id);
  if (!/^\d{1,20}$/.test(text)) return null;
  const big = BigInt(text);
  if (big > 0xffffffffffffffffn) return null;
  return Number((big >> 22n) + X_EPOCH_MS);
}

/**
 * When an X post was written, from its id, as an ISO string; null when the
 * id isn't a Snowflake (a pre-2010 post, or not an id at all) or decodes to
 * more than 5 minutes in the future.
 */
export function xPostedAt(postId: unknown, now: number = Date.now()): string | null {
  const ms = snowflakeMs(postId);
  if (ms == null || BigInt(String(postId)) < X_SNOWFLAKE_MIN_ID) return null;
  if (ms > now + 5 * 60_000) return null;
  return new Date(ms).toISOString();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A post's `legacy.created_at` as X writes it (`Wed Oct 10 20:19:24 +0000
 * 2018`) → ISO, or null for anything else, a date that doesn't exist, one
 * before X (2006-03-21) or more than 5 minutes in the future.
 */
export function xCreatedAt(value: unknown, now: number = Date.now()): string | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const m = value.trim().match(/^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2}) (\d{4})$/);
  if (!m) return null;
  const [, mon, dd, hh, mi, ss, sign, oh, om, yyyy] = m;
  const month = MONTHS.indexOf(mon!);
  if (month < 0) return null;
  const [y, d, h, min, s] = [Number(yyyy), Number(dd), Number(hh), Number(mi), Number(ss)];
  const day = new Date(Date.UTC(y, month, d));
  if (day.getUTCMonth() !== month || day.getUTCDate() !== d || h > 23 || min > 59 || s > 59) return null;
  const offset = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om)) * 60_000;
  const ms = Date.UTC(y, month, d, h, min, s) - offset;
  if (ms < Date.UTC(2006, 2, 21) || ms > now + 5 * 60_000) return null;
  return new Date(ms).toISOString();
}
