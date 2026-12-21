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
 * - `chooseAnchors` (O(periods)) picks the few periods the rail names; it runs
 *   with the timeline, never while scrolling, so the same handful stays put.
 * - `linearToVisual` for that handful, and `indexAt` (a binary search, for
 *   the date under the thumb), run on a scroll frame.
 *
 * The rail is even until it is taken by its pill: then, on a long list, it
 * zooms in to a fisheye (`linearToVisual`), stretched around where it was
 * taken, so a drag there moves gently, and tightened towards both ends, which
 * stay the list's own ends. Let go, it zooms out again.
 */

export type RailGranularity = 'year' | 'month' | 'week' | 'day';

const DAY = 86_400_000;
/** Over about 18 months the rail counts years; from about 60 days, months; from two weeks, weeks; under that, days. */
export const YEARS_OVER_DAYS = 548;
export const MONTHS_FROM_DAYS = 60;
export const WEEKS_FROM_DAYS = 14;

/** A rail shows once the content is taller than this many screens: a short list stays clean. */
export const RAIL_MIN_SCREENS = 3;
/** Room a label needs on the rail, in px (an 11px mono line and air). */
export const LABEL_GAP = 18;
/**
 * The rail names only a handful of its periods: this far apart, in px, on an
 * even rail, and never nearer than ANCHOR_CLEAR wherever the fisheye is.
 */
export const ANCHOR_SPACING = 80;
export const ANCHOR_CLEAR = 26;
/** Around the date pill nothing else shows: a mark is gone this near it, in px, and back in full PILL_FADE away. */
export const PILL_CLEAR = 28;
export const PILL_FADE = 84;
/** A press on the bare rail this near a mark, in px, lands on it exactly. */
export const TICK_SNAP = 3;
/*
 * The fisheye's strength `d` (the rail is stretched `d + 1` times right where
 * it was taken) by how many screens tall the list is: none up to
 * LENS_FROM_SCREENS, then rising smoothly (by ratio: twice as tall counts the
 * same at any length) to LENS_MAX at LENS_FULL_SCREENS. At 4 a drag near where
 * it starts is five times finer than on an even rail, and speeds up gently
 * enough on the way out to stay predictable (at 6 it raced off). Tune it here.
 */
export const LENS_FROM_SCREENS = 8;
export const LENS_FULL_SCREENS = 240;
export const LENS_MAX = 4;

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
  /** Its words on the rail. */
  label: string;
  /** A year boundary: drawn a little stronger, and kept first when labels crowd. */
  major: boolean;
}

export interface RailTimeline {
  granularity: RailGranularity;
  /** The rail's own periods: the ones it may name (`chooseAnchors`). */
  periods: RailBucket[];
  /** The periods the arrow keys step by: months on a rail of years, else the rail's own. */
  steps: RailBucket[];
}

/**
 * Where each period starts in an order already sorted by date (newest or
 * oldest first), in one pass: a card in the same period as the one before it
 * costs two comparisons, so 20,000 cards take well under a millisecond.
 *
 * - years: a tick and label per year;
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
  const unit = granularity;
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
    if (granularity === 'year') buckets.push({ index, start: from, label: format.year(from), major: true });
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
  const periods = railBuckets(count, dateAt, granularity, format);
  return { granularity, periods, steps: granularity === 'year' ? railBuckets(count, dateAt, 'month', format) : periods };
};

/** What the pill by the thumb says for a card dated `ms`: the month and year on a rail of years or months, the day otherwise. */
export const railPillDate = (ms: number, granularity: RailGranularity, format: RailFormat): string =>
  Number.isNaN(ms) ? '' : granularity === 'year' || granularity === 'month' ? format.monthYear(ms) : format.dayYear(ms);

/** The pill's words on a rail with no dates: “1,204 of 20,046”. */
export const railPosition = (index: number, count: number, format: RailFormat): string => `${format.count(index + 1)} of ${format.count(count)}`;

/**
 * The most characters the pill will say on a rail (`granularity` null: no
 * dates). It is set in a mono face, so keeping it that wide keeps its edge
 * still while the words change.
 */
export const railPillChars = (granularity: RailGranularity | null, count: number, format: RailFormat): number => {
  if (!granularity) return railPosition(Math.max(0, count - 1), count, format).length;
  let most = 0;
  for (let month = 0; month < 12; month += 1) most = Math.max(most, railPillDate(new Date(2026, month, 28).getTime(), granularity, format).length);
  return most;
};

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value);

/* ---------- The fisheye ---------- */

/** Where the rail is stretched (`anchor`, 0 to 1 down the scroll) and how much (`strength`: 0 is a plain, even rail). */
export interface RailLens {
  anchor: number;
  strength: number;
  /**
   * Where the anchor stands on the rail (0 to 1), when that isn't its own
   * place: the pill taken again while still on its way there.
   */
  at?: number;
}

/** The strength for content `contentHeight` tall in a scroll area `viewport` tall. */
export const lensStrength = (contentHeight: number, viewport: number): number => {
  if (!(viewport > 0) || !(contentHeight > viewport * LENS_FROM_SCREENS)) return 0;
  const along = clamp(Math.log(contentHeight / viewport / LENS_FROM_SCREENS) / Math.log(LENS_FULL_SCREENS / LENS_FROM_SCREENS), 0, 1);
  return LENS_MAX * along * along * (3 - 2 * along);
};

/**
 * Furnas's fisheye, a hyperbola each side of the anchor: a scroll fraction
 * `t` to where it is drawn on the rail (also 0 to 1). The ends and the anchor
 * stay where they are, it only ever goes down the rail, and right at the
 * anchor it runs `d + 1` times as fast as the scroll, the same from both
 * sides. With `on`, the anchor stands there on the rail instead, each side
 * stretched to fit. `visualToLinear` is its exact inverse.
 */
export const linearToVisual = (t: number, a: number, d: number, on = a): number => {
  const from = clamp(t, 0, 1);
  const anchor = clamp(a, 0, 1);
  const stand = clamp(on, 0, 1);
  const strength = d > 0 ? d : 0;
  if (from === anchor) return stand;
  if (from === 0 || from === 1 || (strength === 0 && stand === anchor)) return from;
  const below = from > anchor;
  const u = (from - anchor) / (below ? 1 - anchor : -anchor);
  return clamp(stand + ((below ? 1 - stand : -stand) * ((strength + 1) * u)) / (strength * u + 1), 0, 1);
};

/** Where on the scroll (0 to 1) a place on the rail (0 to 1) stands for: the inverse of `linearToVisual`. */
export const visualToLinear = (y: number, a: number, d: number, on = a): number => {
  const from = clamp(y, 0, 1);
  const anchor = clamp(a, 0, 1);
  const stand = clamp(on, 0, 1);
  const strength = d > 0 ? d : 0;
  if (from === stand) return anchor;
  if (from === 0 || from === 1 || (strength === 0 && stand === anchor)) return from;
  const below = from > stand;
  const v = (from - stand) / (below ? 1 - stand : -stand);
  return clamp(anchor + ((below ? 1 - anchor : -anchor) * v) / (strength + 1 - strength * v), 0, 1);
};

/**
 * How much of the rail each side of the anchor is well stretched (at least
 * half as much as at the anchor itself), as a share of that side: the band
 * the zoom draws, where a drag is fine.
 */
export const bandReach = (d: number): number => {
  if (!(d > 0)) return 0;
  const u = (Math.sqrt((d + 1) / (1 + d / 2)) - 1) / d;
  return ((d + 1) * u) / (d * u + 1);
};

/** From `from` to `to`, `k` of the way (0 to 1). */
export const mix = (from: number, to: number, k: number): number => (k >= 1 ? to : from + (to - from) * k);

/** The zoom in: quick off the mark, soft to land. */
export const easeIn = (along: number): number => 1 - (1 - clamp(along, 0, 1)) ** 3;
/** The zoom out: soft both ways, since the pill travels with it. */
export const easeOut = (along: number): number => {
  const at = clamp(along, 0, 1);
  return at * at * (3 - 2 * at);
};

/* ---------- The marks ---------- */

/** Px down a rail `height` px tall for scroll fraction `t`, seen through `lens`. */
export const lensY = (t: number, lens: RailLens, height: number, thumb: number): number =>
  railY(linearToVisual(t, lens.anchor, lens.strength, lens.at), height, thumb);

/**
 * The nearest two scroll fractions ever get on the rail, in px, wherever the
 * fisheye is: it is tightest at the far end of the rail, so with you at the
 * top or at the bottom.
 */
export const leastGap = (from: number, to: number, strength: number, height: number, thumb: number): number => {
  const gap = (anchor: number) => Math.abs(lensY(to, { anchor, strength }, height, thumb) - lensY(from, { anchor, strength }, height, thumb));
  return Math.min(gap(0), gap(1));
};

/**
 * The few periods the rail names (their indexes in `starts`, each period's
 * scroll fraction, in list order): new years first, then others, top down,
 * `ANCHOR_SPACING` apart and never closer than `ANCHOR_CLEAR` through the
 * fisheye. A period with hardly a card in it isn't worth a name. Chosen once
 * for a list, so nothing comes or goes while it scrolls.
 */
export const chooseAnchors = (
  periods: readonly RailBucket[],
  starts: ArrayLike<number>,
  strength: number,
  height: number,
  thumb: number,
): number[] => {
  const run = Math.max(0, height - thumb);
  const room = (index: number) => ((index + 1 < periods.length ? starts[index + 1] : 1) - starts[index]) * run;
  const apart = (a: number, b: number) =>
    Math.abs(starts[a] - starts[b]) * run >= ANCHOR_SPACING && leastGap(starts[a], starts[b], strength, height, thumb) >= ANCHOR_CLEAR;
  const chosen: number[] = [];
  for (const major of [true, false]) {
    for (let index = 0; index < periods.length; index += 1) {
      if (periods[index].major !== major || room(index) < LABEL_GAP) continue;
      if (chosen.every((other) => apart(other, index))) chosen.push(index);
    }
  }
  return chosen.sort((a, b) => a - b);
};

/** How clearly a mark shows `distance` px from the thumb: not at all by the pill, in full a little way off, smoothly between. */
export const markOpacity = (distance: number): number => {
  const along = clamp((Math.abs(distance) - PILL_CLEAR) / (PILL_FADE - PILL_CLEAR), 0, 1);
  return along * along * (3 - 2 * along);
};

/** The mark a press `y` px down the rail is on (the nearest within `TICK_SNAP`), or null for the bare rail. */
export const markNear = <Mark extends { y: number }>(marks: readonly Mark[], y: number): Mark | null => {
  let found: Mark | null = null;
  for (const mark of marks) {
    if (Math.abs(mark.y - y) <= (found ? Math.abs(found.y - y) : TICK_SNAP)) found = mark;
  }
  return found;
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

/** How far down the scroll is, 0 to 1. */
export const fractionOf = (scrollTop: number, maxScroll: number): number => (maxScroll > 0 ? clamp(scrollTop / maxScroll, 0, 1) : 0);

/** The scroll offset that brings content `y` px down to the top of the screen, under a sticky head `lead` px tall. */
export const scrollFor = (y: number, lead: number, maxScroll: number): number => clamp(y - lead, 0, Math.max(0, maxScroll));

/** Px down a rail `height` tall where the thumb's middle sits at `fraction` (a thumb `thumb` px tall stays inside the rail). */
export const railY = (fraction: number, height: number, thumb: number): number => thumb / 2 + clamp(fraction, 0, 1) * Math.max(0, height - thumb);

/** The fraction for a pointer `y` px down the rail, holding the thumb `grab` px below its top (its middle when the rail was pressed off the thumb). */
export const fractionAt = (y: number, height: number, thumb: number, grab = thumb / 2): number =>
  height > thumb ? clamp((y - grab) / (height - thumb), 0, 1) : 0;

/**
 * The scroll offset for `fraction`: the first whole pixel at or past it, so
 * going to a period's tick shows that period, never the last pixel of the one
 * before.
 */
export const scrollAt = (fraction: number, maxScroll: number): number => Math.min(maxScroll, Math.max(0, Math.ceil(fraction * maxScroll - 0.01)));

/** What a press on the rail took hold of: its thumb, the date pill beside it, or the bare rail. */
export type RailHold = 'thumb' | 'pill' | 'track';

/**
 * How far below the thumb's top the pointer holds it, for a press `into` px
 * below the thumb's top. The thumb and the pill are held exactly where they
 * were taken (so a press, and the drag after it, never jumps); a press on
 * the bare rail brings the thumb's middle to the pointer.
 */
export const railGrab = (hold: RailHold, into: number, thumb: number): number => (hold === 'track' ? thumb / 2 : into);
