/*
 * When the person saved something on the platform it came from (an X
 * bookmark's time, a Pinterest save's time), sent by a client as `savedAt`.
 * A new link takes it as `created_at`; an existing link never changes
 * (docs/extension-sync.md → Original saved dates).
 */

/** Nothing anyone saved can be older than this (before X, Pinterest and YouTube's lists). */
export const SAVED_AT_MIN = Date.UTC(2005, 0, 1);
/** A client's clock may run this far ahead of ours. */
export const SAVED_AT_SKEW_MS = 5 * 60_000;

/** Full ISO 8601 date-time with a zone (Z or ±hh:mm), as `Date#toISOString` writes it and more. */
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/** 2024-02-30 parses (it rolls over); refuse it. Also hours ≤ 23, minutes and seconds ≤ 59. */
const realCalendarDate = (value: string) => {
  const [, y, m, d, hh, mm, ss] = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/) ?? [];
  const day = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return (
    day.getUTCFullYear() === Number(y) &&
    day.getUTCMonth() === Number(m) - 1 &&
    day.getUTCDate() === Number(d) &&
    Number(hh) <= 23 &&
    Number(mm) <= 59 &&
    Number(ss ?? 0) <= 59
  );
};

export type SavedAtResult = { ok: true; value: string | null } | { ok: false; error: string };

/**
 * `savedAt` → a canonical ISO string, null when absent, or an error for a
 * value that isn't a real ISO date-time, is in the future beyond the skew
 * allowance, or is before 2005-01-01.
 */
export function parseSavedAt(value: unknown, now: number = Date.now()): SavedAtResult {
  if (value == null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string' || value.length > 40 || !ISO_RE.test(value.trim())) {
    return { ok: false, error: 'savedAt must be an ISO 8601 date-time with a time zone' };
  }
  const ms = Date.parse(value.trim());
  if (!Number.isFinite(ms) || !realCalendarDate(value.trim())) return { ok: false, error: 'savedAt is not a real date' };
  if (ms > now + SAVED_AT_SKEW_MS) return { ok: false, error: 'savedAt is in the future' };
  if (ms < SAVED_AT_MIN) return { ok: false, error: 'savedAt is before 2005-01-01' };
  return { ok: true, value: new Date(ms).toISOString() };
}
