import type { LibrarySort } from '@memex/core';

/**
 * The scroll rail (`ScrollRail.tsx`): what a long list's right-edge rail says
 * and where, as plain functions with no DOM, so they are tested here and stay
 * cheap at 20,000 cards.
 *
 * The rail is the scroll area, top to bottom. A period's tick sits where the
 * thumb is when that period's first card reaches the top of the screen, so
 * the ticks follow the cards themselves, not the calendar: a busy month takes
 * the room its cards take, and years with a handful of saves take almost none
 * (no dead stretches). Work is split by how often it is needed:
 *
 * - `railTimeline` (the periods: one pass over the dates) runs when the order
 *   changes: a new search, sort or set of cards.
 * - `placeTicks` (O(periods)) runs when the cards move or the rail resizes.
 * - `indexAt` (a binary search) runs on a scroll frame, for the date under the
 *   thumb.
 */

export type RailGranularity = 'year' | 'month' | 'week' | 'day';

const DAY = 86_400_000;
/** Over about 18 months the rail counts years; from about 60 days, months; from two weeks, weeks; under that, days. */
export const YEARS_OVER_DAYS = 548;
export const MONTHS_FROM_DAYS = 60;
export const WEEKS_FROM_DAYS = 14;

/** A rail shows once the content is taller than this many screens: a short list stays clean. */
export const RAIL_MIN_SCREENS = 3;
/** Room a label needs on the rail, in px (an 11px mono line and air), and a bare hairline tick. */
export const LABEL_GAP = 18;
export const TICK_GAP = 4;

/** Whether the rail shows for content `contentHeight` tall in a scroll area `viewport` tall. */
export const railShown = (contentHeight: number, viewport: number): boolean =>
  viewport > 0 && contentHeight > viewport * RAIL_MIN_SCREENS;

/**
 * The date an order goes by, for the rail's labels: the saved date under the
 * saved sorts, the updated date under the updated ones (the same dates the
 * cards say, core `shownDate`). Any other order (title, type, source) has no
 * date to show, so its rail shows only where you are.
 */
export const railDating = (sort: Pick<LibrarySort, 'field'>): 'saved' | 'updated' | null =>
  sort.field === 'saved' || sort.field === 'updated' ? sort.field : null;

/**
 * Whether dates in list order run one way (newest first or oldest first),
 * ignoring missing ones (NaN): only then can the rail label them. A deck's
 * hand-placed cards, or To-Read's two lists, aren't.
 */
export const isChronological = (count: number, dateAt: (index: number) => number): boolean => {
  let direction = 0;
  let previous = NaN;
  let dated = 0;
  for (let index = 0; index < count; index += 1) {
    const at = dateAt(index);
    if (Number.isNaN(at)) continue;
    dated += 1;
    if (!Number.isNaN(previous) && at !== previous) {
      const step = at > previous ? 1 : -1;
      if (direction !== 0 && step !== direction) return false;
      direction = step;
    }
    previous = at;
  }
  return dated >= 2;
};

const ORDER: readonly RailGranularity[] = ['day', 'week', 'month', 'year'];
const PERIOD_DAYS: Record<RailGranularity, number> = { day: 1, week: 7, month: 30.44, year: 365.25 };

/**
 * The period the rail counts in for dates `spanMs` apart, on a rail `height`
 * px tall: by the span first (years over ~18 months, months from ~60 days,
 * weeks from two weeks, else days), then coarser while that many labels
 * couldn't fit even after thinning (more than half of them would go).
 */
export const railGranularity = (spanMs: number, height: number): RailGranularity => {
  const days = Math.max(0, Number.isFinite(spanMs) ? spanMs : 0) / DAY;
  let level = days > YEARS_OVER_DAYS ? 3 : days >= MONTHS_FROM_DAYS ? 2 : days >= WEEKS_FROM_DAYS ? 1 : 0;
  if (height > 0) {
    while (level < 3 && (days / PERIOD_DAYS[ORDER[level]] + 1) * LABEL_GAP > height * 2) level += 1;
  }
  return ORDER[level];
};

/** The local start of the day, week (from Monday), month or year `ms` falls in. */
export const periodStart = (ms: number, unit: RailGranularity): number => {
  const d = new Date(ms);
  if (unit === 'year') return new Date(d.getFullYear(), 0, 1).getTime();
  if (unit === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const back = unit === 'week' ? (d.getDay() + 6) % 7 : 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};

/** The local start of the next period after the one starting at `start`. */
const periodEnd = (start: number, unit: RailGranularity): number => {
  const d = new Date(start);
  if (unit === 'year') return new Date(d.getFullYear() + 1, 0, 1).getTime();
  if (unit === 'month') return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (unit === 'week' ? 7 : 1)).getTime();
};

export interface RailFormat {
  year: (ms: number) => string;
  month: (ms: number) => string;
  day: (ms: number) => string;
  monthYear: (ms: number) => string;
  dayYear: (ms: number) => string;
  count: (n: number) => string;
}

/** Labels in the reader's language (`locale` for tests): “2025”, “Nov”, “Dec 14”, “Nov 2025”, “Dec 14, 2026”. */
export const railFormat = (locale?: string): RailFormat => {
  const make = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, options);
    return (ms: number) => format.format(ms);
  };
  const number = new Intl.NumberFormat(locale);
  return {
    year: make({ year: 'numeric' }),
    month: make({ month: 'short' }),
    day: make({ month: 'short', day: 'numeric' }),
    monthYear: make({ month: 'short', year: 'numeric' }),
    dayYear: make({ month: 'short', day: 'numeric', year: 'numeric' }),
    count: (n) => number.format(n),
  };
};

export interface RailBucket {
  /** The period's first card, in list order. */
  index: number;
  /** When the period starts (local time). */
  start: number;
  /** Its words on the rail, or null for a bare hairline (a month on a rail of years). */
  label: string | null;
  /** A year boundary: drawn a little stronger, and kept first when labels crowd. */
  major: boolean;
}

export interface RailTimeline {
  granularity: RailGranularity;
  buckets: RailBucket[];
}

/**
 * Where each period starts in an order already sorted by date (newest or
 * oldest first), in one pass: a card in the same period as the one before it
 * costs two comparisons, so 20,000 cards take well under a millisecond.
 *
 * - years: a tick per month, labelled at each new year;
 * - months: a tick and label per month, the year in place of the month where
 *   a new year starts;
 * - weeks or days: a tick and label per week (its Monday) or day.
 */
export const railBuckets = (
  count: number,
  dateAt: (index: number) => number,
  granularity: RailGranularity,
  format: RailFormat,
): RailBucket[] => {
  const unit: RailGranularity = granularity === 'year' ? 'month' : granularity;
  const buckets: RailBucket[] = [];
  let from = Infinity;
  let to = -Infinity;
  let previousYear = NaN;
  for (let index = 0; index < count; index += 1) {
    const at = dateAt(index);
    if (Number.isNaN(at) || (at >= from && at < to)) continue;
    from = periodStart(at, unit);
    to = periodEnd(from, unit);
    const year = new Date(from).getFullYear();
    const newYear = year !== previousYear;
    const first = buckets.length === 0;
    previousYear = year;
    if (granularity === 'year') buckets.push({ index, start: from, label: newYear ? format.year(from) : null, major: newYear });
    else if (granularity === 'month') {
      const major = newYear && !first;
      buckets.push({ index, start: from, label: major ? format.year(from) : format.month(from), major });
    } else buckets.push({ index, start: from, label: format.day(from), major: newYear && !first });
  }
  return buckets;
};

/** The first and last dated cards' dates, apart: the span an order covers (it is sorted, so its ends are its extremes). */
export const railSpan = (count: number, dateAt: (index: number) => number): number => {
  let first = NaN;
  let last = NaN;
  for (let index = 0; index < count && Number.isNaN(first); index += 1) first = dateAt(index);
  for (let index = count - 1; index >= 0 && Number.isNaN(last); index -= 1) last = dateAt(index);
  return Number.isNaN(first) || Number.isNaN(last) ? 0 : Math.abs(last - first);
};

/** The periods for an order sorted by date, on a rail `height` px tall. */
export const railTimeline = (count: number, dateAt: (index: number) => number, height: number, format: RailFormat): RailTimeline => {
  const granularity = railGranularity(railSpan(count, dateAt), height);
  return { granularity, buckets: railBuckets(count, dateAt, granularity, format) };
};

/** What the pill by the thumb says for a card dated `ms`: the month and year on a rail of years or months, the day otherwise. */
export const railPillDate = (ms: number, granularity: RailGranularity, format: RailFormat): string =>
  Number.isNaN(ms) ? '' : granularity === 'year' || granularity === 'month' ? format.monthYear(ms) : format.dayYear(ms);

export interface RailTick {
  /** Px down the rail (where the thumb's middle is when the period is at the top of the screen). */
  y: number;
  label: string | null;
  major: boolean;
}

/**
 * Keeps the candidates (sorted by y) that stand at least `gap` px from every
 * tick already kept (sorted by y) and from each other, top first.
 */
const thin = (candidates: readonly RailTick[], kept: readonly RailTick[], gap: number): RailTick[] => {
  const out: RailTick[] = [];
  let next = 0;
  let last = -Infinity;
  for (const tick of candidates) {
    while (next < kept.length && kept[next].y <= tick.y) {
      last = Math.max(last, kept[next].y);
      next += 1;
    }
    const below = next < kept.length ? kept[next].y : Infinity;
    if (tick.y - last >= gap && below - tick.y >= gap) {
      out.push(tick);
      last = tick.y;
    }
  }
  return out;
};

const byY = (a: RailTick, b: RailTick) => a.y - b.y;

/**
 * Puts each period on the rail (`yOf(index)`: px down the rail for the
 * period's first card) and drops what would collide: years first, then the
 * other labelled periods, `LABEL_GAP` apart; a label that doesn't fit may
 * still leave its hairline, and bare ticks need only `TICK_GAP`. O(periods).
 */
export const placeTicks = (
  buckets: readonly RailBucket[],
  yOf: (index: number) => number,
  labelGap = LABEL_GAP,
  tickGap = TICK_GAP,
): RailTick[] => {
  const all = buckets.map((bucket) => ({ y: Math.round(yOf(bucket.index)), label: bucket.label, major: bucket.major }));
  // A period whose cards all sit past the end of the scroll lands on the last
  // pixel with the one before it; positions only ever go down the list
  for (let i = 1; i < all.length; i += 1) if (all[i].y < all[i - 1].y) all[i].y = all[i - 1].y;
  const majors = thin(
    all.filter((tick) => tick.major && tick.label),
    [],
    labelGap,
  );
  const labelled = majors.concat(thin(all.filter((tick) => !tick.major && tick.label), majors, labelGap)).sort(byY);
  const kept = new Set(labelled);
  const bare = thin(
    all.filter((tick) => !kept.has(tick)).map((tick) => ({ ...tick, label: null })),
    labelled,
    tickGap,
  );
  return labelled.concat(bare).sort(byY);
};

/** Tops made to only go down (a two-column card can sit lower than the card after it), for a binary search. O(n), once per layout. */
export const monotoneTops = (tops: ArrayLike<number>): Float64Array => {
  const out = new Float64Array(tops.length);
  let highest = -Infinity;
  for (let index = 0; index < tops.length; index += 1) {
    if (tops[index] > highest) highest = tops[index];
    out[index] = highest;
  }
  return out;
};

/**
 * The last of `count` cards whose top (`topAt`, never decreasing) is at or
 * above `y`: the card at the top of the screen. O(log n); -1 for no cards.
 */
export const indexAt = (count: number, topAt: (index: number) => number, y: number): number => {
  if (count <= 0) return -1;
  let low = 0;
  let high = count - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (topAt(mid) <= y) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
};

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value);

/** How far down the scroll is, 0 to 1. */
export const fractionOf = (scrollTop: number, maxScroll: number): number => (maxScroll > 0 ? clamp(scrollTop / maxScroll, 0, 1) : 0);

/** The scroll offset that brings content `y` px down to the top of the screen, under a sticky head `lead` px tall. */
export const scrollFor = (y: number, lead: number, maxScroll: number): number => clamp(y - lead, 0, Math.max(0, maxScroll));

/** Px down a rail `height` tall where the thumb's middle sits at `fraction` (a thumb `thumb` px tall stays inside the rail). */
export const railY = (fraction: number, height: number, thumb: number): number => thumb / 2 + clamp(fraction, 0, 1) * Math.max(0, height - thumb);

/** The fraction for a pointer `y` px down the rail, holding the thumb `grab` px below its top (its middle when the rail was pressed off the thumb). */
export const fractionAt = (y: number, height: number, thumb: number, grab = thumb / 2): number =>
  height > thumb ? clamp((y - grab) / (height - thumb), 0, 1) : 0;

/** What a press on the rail took hold of: its thumb, the date pill beside it, or the bare rail. */
export type RailHold = 'thumb' | 'pill' | 'track';

/**
 * How far below the thumb's top the pointer holds it, for a press `into` px
 * below the thumb's top. The thumb and the pill are held exactly where they
 * were taken (so a press, and the drag after it, never jumps); a press on
 * the bare rail brings the thumb's middle to the pointer.
 */
export const railGrab = (hold: RailHold, into: number, thumb: number): number => {
  if (hold === 'pill') return into;
  if (hold === 'thumb' && into >= 0 && into <= thumb) return into;
  return thumb / 2;
};
