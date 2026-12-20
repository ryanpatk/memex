/*
 * A link's dates from a capture (docs/extension-sync.md → Dates):
 *
 *   postedAt         when the post, video, pin or article was published
 *   platformSavedAt  when the person saved it on its platform, only when the
 *                    platform gives a real time (a Pinterest save); never
 *                    for an X bookmark, which has none
 *   savedAt          legacy, from clients before the three dates: what a
 *                    new link is filed under. Read as platformSavedAt for
 *                    every platform but X, where it was decoded from X's
 *                    sortIndex (an ordering key, not a time) and is ignored.
 *
 * A new link from a resync is filed under platformSavedAt ?? postedAt ?? the
 * run's own time (`resyncCreatedAt`); a live capture under platformSavedAt
 * ?? now. An existing link never changes. When it entered HyperGarden is the
 * database's own time (links.hg_saved_at), never a client's.
 */
import { xPostedAt } from '../sync/snowflake';
import type { SourceKey } from '../sources';

/** Nothing anyone saved can be older than this (before X, Pinterest and YouTube's lists). */
export const SAVED_AT_MIN = Date.UTC(2005, 0, 1);
/** Nothing published on the web is older than this. */
export const POSTED_AT_MIN = Date.UTC(1991, 0, 1);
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

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * A client's date-time → a canonical ISO string, null when absent, or an
 * error (naming `field`) for a value that isn't a real ISO date-time with a
 * zone, is in the future beyond the skew allowance, or is before `min`.
 */
export function parseCaptureTime(value: unknown, field: string, min: number, now: number = Date.now()): SavedAtResult {
  if (value == null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string' || value.length > 40 || !ISO_RE.test(value.trim())) {
    return { ok: false, error: `${field} must be an ISO 8601 date-time with a time zone` };
  }
  const ms = Date.parse(value.trim());
  if (!Number.isFinite(ms) || !realCalendarDate(value.trim())) return { ok: false, error: `${field} is not a real date` };
  if (ms > now + SAVED_AT_SKEW_MS) return { ok: false, error: `${field} is in the future` };
  if (ms < min) return { ok: false, error: `${field} is before ${isoDay(min)}` };
  return { ok: true, value: new Date(ms).toISOString() };
}

/** `savedAt` (legacy) and `platformSavedAt`: no earlier than 2005-01-01. */
export const parseSavedAt = (value: unknown, now: number = Date.now(), field = 'savedAt'): SavedAtResult =>
  parseCaptureTime(value, field, SAVED_AT_MIN, now);

/** `postedAt`: no earlier than 1991-01-01. */
export const parsePostedAt = (value: unknown, now: number = Date.now()): SavedAtResult => parseCaptureTime(value, 'postedAt', POSTED_AT_MIN, now);

export interface CaptureDates {
  postedAt: string | null;
  platformSavedAt: string | null;
}

export type CaptureDatesResult = { ok: true; value: CaptureDates } | { ok: false; error: string };

/**
 * The dates a capture body says, checked and resolved for its platform:
 * an X post's postedAt is read from its id whenever the id is a Snowflake
 * (the client's postedAt only for an older post), and X never has a
 * platformSavedAt. A body with neither new field but a legacy `savedAt`
 * (an older extension) has it read as platformSavedAt, except on X.
 */
export function parseCaptureDates(
  body: { postedAt?: unknown; platformSavedAt?: unknown; savedAt?: unknown },
  item: { source: SourceKey; sourceId: string | null },
  now: number = Date.now(),
): CaptureDatesResult {
  const posted = parsePostedAt(body.postedAt, now);
  if (!posted.ok) return posted;
  const platform = parseSavedAt(body.platformSavedAt, now, 'platformSavedAt');
  if (!platform.ok) return platform;
  const legacy = parseSavedAt(body.savedAt, now);
  if (!legacy.ok) return legacy;
  const newFields = body.postedAt != null || body.platformSavedAt != null;

  if (item.source === 'x') {
    return { ok: true, value: { postedAt: xPostedAt(item.sourceId, now) ?? posted.value, platformSavedAt: null } };
  }
  return { ok: true, value: { postedAt: posted.value, platformSavedAt: platform.value ?? (newFields ? null : legacy.value) } };
}

/**
 * What a new link from a resync is filed under (created_at): when it was
 * saved on its platform, else when it was published, else the run's own
 * time (`fallback`, the run's start less its place in the walk, so undated
 * items keep the platform's order).
 */
export const resyncCreatedAt = (dates: CaptureDates, fallback: string): string => dates.platformSavedAt ?? dates.postedAt ?? fallback;
