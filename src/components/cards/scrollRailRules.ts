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
 * - `levelStarts` (O(periods)) runs when the cards move or the rail resizes.
 * - `placeTicks` (O(periods), plain arithmetic) and `indexAt` (a binary
 *   search, for the date under the thumb) run on a scroll frame.
 *
 * On a long list the rail is a fisheye (`linearToVisual`): around where you
 * are it is stretched, so days and weeks have room and a drag there moves
 * gently, and it tightens towards both ends, which stay the list's own ends.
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
/** Room a finer period (a month on a rail of years, then its weeks, its days) needs before its bare tick shows. */
export const FINE_TICK_GAP = 6;
/** A press on the bare rail this near a tick, in px, lands on the tick exactly. */
export const TICK_SNAP = 3;
/** A label nearer the thumb than this, in px, would sit half under the date pill: it gives way. */
export const PILL_CLEAR = 21;

/*
 * The fisheye's strength `d` (the rail is stretched `d + 1` times right where
 * you are) by how many screens tall the list is: none up to
 * LENS_FROM_SCREENS, then rising smoothly (by ratio: twice as tall counts the
 * same at any length) to LENS_MAX at LENS_FULL_SCREENS. Tune it here.
 */
export const LENS_FROM_SCREENS = 8;
export const LENS_FULL_SCREENS = 240;
export const LENS_MAX = 6;
/** From this strength on the pill says the day even on a rail of years: a drag is fine enough to choose one. */
export const LENS_DAYS_FROM = 1;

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
  /** Its words on the rail, or null for a bare hairline (a position on a rail with no dates). */
  label: string | null;
  /** A year boundary: drawn a little stronger, and kept first when labels crowd. */
  major: boolean;
}

export interface RailTimeline {
  granularity: RailGranularity;
  /**
   * The rail's own periods, then each finer one (years, months, weeks, days):
   * the finer ones show only where they have the room (`placeTicks`).
   */
  levels: RailBucket[][];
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
  const levels: RailBucket[][] = [];
  for (let unit = ORDER.indexOf(granularity); unit >= 0; unit -= 1) {
    const buckets = railBuckets(count, dateAt, ORDER[unit], format);
    // Days under weeks stay bare: “Dec 14” the week and “Dec 14” the day would read as one
    levels.push(ORDER[unit] === 'day' && granularity !== 'day' ? buckets.map((bucket) => ({ ...bucket, label: null })) : buckets);
  }
  return { granularity, levels, steps: levels[granularity === 'year' ? 1 : 0] };
};

/**
 * The marks for an order that isn't by date: bare hairlines at round card
 * numbers (every 1,000, then 100, then 10), never a word. They only show the
 * fisheye's stretch, so a rail without one has none.
 */
export const positionLevels = (count: number): RailBucket[][] => {
  const levels: RailBucket[][] = [];
  let step = 10;
  while (count / (step * 10) >= 5) step *= 10;
  for (; step >= 10; step /= 10) {
    const buckets: RailBucket[] = [];
    for (let at = step; at <= count; at += step) buckets.push({ index: at - 1, start: NaN, label: null, major: false });
    levels.push(buckets);
  }
  return levels;
};

/** What the pill by the thumb says for a card dated `ms`: the month and year on a rail of years or months, the day otherwise. */
export const railPillDate = (ms: number, granularity: RailGranularity, format: RailFormat): string =>
  Number.isNaN(ms) ? '' : granularity === 'year' || granularity === 'month' ? format.monthYear(ms) : format.dayYear(ms);

const clamp = (value: number, low: number, high: number) => (value < low ? low : value > high ? high : value);

/* ---------- The fisheye ---------- */

/** Where the rail is stretched (`anchor`, 0 to 1 down the scroll) and how much (`strength`: 0 is a plain, even rail). */
export interface RailLens {
  anchor: number;
  strength: number;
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
 * sides. `visualToLinear` is its exact inverse.
 */
export const linearToVisual = (t: number, a: number, d: number): number => {
  const at = clamp(t, 0, 1);
  const anchor = clamp(a, 0, 1);
  if (!(d > 0) || at === anchor || at === 0 || at === 1) return at;
  const side = at > anchor ? 1 - anchor : -anchor;
  const u = (at - anchor) / side;
  return clamp(anchor + (side * ((d + 1) * u)) / (d * u + 1), 0, 1);
};

/** Where on the scroll (0 to 1) a place on the rail (0 to 1) stands for: the inverse of `linearToVisual`. */
export const visualToLinear = (y: number, a: number, d: number): number => {
  const at = clamp(y, 0, 1);
  const anchor = clamp(a, 0, 1);
  if (!(d > 0) || at === anchor || at === 0 || at === 1) return at;
  const side = at > anchor ? 1 - anchor : -anchor;
  const v = (at - anchor) / side;
  return clamp(anchor + (side * v) / (d + 1 - d * v), 0, 1);
};

/** How stretched the rail is at scroll fraction `t`: `d + 1` at the anchor, `1 / (d + 1)` at the ends, 1 on an even rail. */
export const magnification = (t: number, a: number, d: number): number => {
  const at = clamp(t, 0, 1);
  const anchor = clamp(a, 0, 1);
  if (!(d > 0)) return 1;
  const side = at > anchor ? 1 - anchor : anchor;
  const u = side > 0 ? Math.abs(at - anchor) / side : 0;
  return (d + 1) / (d * u + 1) ** 2;
};

/* ---------- Ticks ---------- */

export interface RailTick {
  /** The period it marks. */
  bucket: RailBucket;
  /** The scroll fraction that brings the period's first card to the top of the screen. */
  t: number;
  /** Px down the rail (where the thumb's middle is then). */
  y: number;
  label: string | null;
  major: boolean;
  /** 0 for the rail's own periods, 1, 2… for the finer ones the stretch makes room for. */
  depth: number;
  /** In the stretched part of the rail, the tightened part, or neither (an even rail has neither). */
  zone: 'near' | 'far' | null;
}

/** One kind of period, and the scroll fraction each one starts at (never decreasing). */
export interface RailLevel {
  buckets: readonly RailBucket[];
  starts: Float64Array;
}

/** Each level's starts, for periods whose first card `index` is reached at `fractionOfCard(index)`. */
export const levelStarts = (levels: readonly (readonly RailBucket[])[], fractionOfCard: (index: number) => number): RailLevel[] =>
  levels.map((buckets) => {
    const starts = new Float64Array(buckets.length);
    let furthest = 0;
    for (let i = 0; i < buckets.length; i += 1) {
      furthest = Math.max(furthest, clamp(fractionOfCard(buckets[i].index), 0, 1));
      starts[i] = furthest;
    }
    return { buckets, starts };
  });

/**
 * Adds to `kept` (sorted by y) the candidates (sorted by y) that stand at
 * least `gap` px from every tick kept and from each other, top first.
 */
const fit = (candidates: readonly RailTick[], kept: readonly RailTick[], gap: number): RailTick[] => {
  if (candidates.length === 0) return kept as RailTick[];
  const out: RailTick[] = [];
  let next = 0;
  let last = -Infinity;
  for (const tick of candidates) {
    while (next < kept.length && kept[next].y <= tick.y) {
      last = Math.max(last, kept[next].y);
      out.push(kept[next]);
      next += 1;
    }
    const below = next < kept.length ? kept[next].y : Infinity;
    if (tick.y - last >= gap && below - tick.y >= gap) {
      out.push(tick);
      last = tick.y;
    }
  }
  while (next < kept.length) out.push(kept[next++]);
  return out;
};

const NONE_SHOWN: ReadonlyMap<RailBucket, RailTick> = new Map();

/**
 * The ticks and labels on a rail `height` px tall with a `thumb` px thumb,
 * seen through `lens`; no two labels closer than `LABEL_GAP`, no two ticks
 * than `TICK_GAP`, wherever the lens is.
 *
 * Labels first, years before the rail's other periods before finer ones. A
 * period with the room for its own label gets it; the rail's own periods
 * without (the years tightened together at the far ends) then take what is
 * left, those already labelled (`shown`, the ticks on screen) before others,
 * so a label doesn't blink as the lens passes. A finer period is only ever
 * shown where the stretch gives it the room. O(periods).
 */
export const placeTicks = (
  levels: readonly RailLevel[],
  lens: RailLens,
  height: number,
  thumb: number,
  shown: ReadonlyMap<RailBucket, RailTick> = NONE_SHOWN,
): RailTick[] => {
  const { anchor, strength } = lens;
  const end = railY(1, height, thumb);
  const tickAt = (bucket: RailBucket, t: number, y: number, depth: number): RailTick => {
    const stretch = magnification(t, anchor, strength);
    return { bucket, t, y, label: bucket.label, major: bucket.major && depth === 0, depth, zone: strength > 0 ? (stretch >= 2 ? 'near' : stretch < 1 ? 'far' : null) : null };
  };
  const roomy: RailTick[][] = [];
  const crowded: RailTick[] = [];
  const bare: RailTick[][] = [];
  levels.forEach(({ buckets, starts }, depth) => {
    const roomyHere: RailTick[] = [];
    const bareHere: RailTick[] = [];
    const least = depth === 0 ? 0 : FINE_TICK_GAP;
    let y = buckets.length ? railY(linearToVisual(starts[0], anchor, strength), height, thumb) : 0;
    for (let i = 0; i < buckets.length; i += 1) {
      const nextY = i + 1 < buckets.length ? railY(linearToVisual(starts[i + 1], anchor, strength), height, thumb) : end;
      const room = nextY - y;
      if (room >= least) {
        const tick = tickAt(buckets[i], starts[i], y, depth);
        bareHere.push(tick);
        if (tick.label && room >= LABEL_GAP) roomyHere.push(tick);
        else if (tick.label && depth === 0) crowded.push(tick);
      }
      y = nextY;
    }
    roomy.push(roomyHere);
    bare.push(bareHere);
  });

  let labels: RailTick[] = [];
  const own = roomy[0] ?? [];
  labels = fit(own.filter((tick) => tick.major), labels, LABEL_GAP);
  const already = (tick: RailTick) => Boolean(shown.get(tick.bucket)?.label);
  const lateYears = crowded.filter((tick) => tick.major);
  labels = fit(lateYears.filter(already), labels, LABEL_GAP);
  labels = fit(lateYears, labels, LABEL_GAP);
  const late = crowded.filter((tick) => !tick.major);
  labels = fit(own.filter((tick) => !tick.major), labels, LABEL_GAP);
  labels = fit(late.filter(already), labels, LABEL_GAP);
  labels = fit(late, labels, LABEL_GAP);
  for (let depth = 1; depth < roomy.length; depth += 1) labels = fit(roomy[depth], labels, LABEL_GAP);

  const named = new Set(labels);
  let ticks = labels;
  bare.forEach((here, depth) => {
    const rest = here.filter((tick) => !named.has(tick)).map((tick) => ({ ...tick, label: null }));
    const gap = depth === 0 ? TICK_GAP : FINE_TICK_GAP;
    ticks = fit(rest.filter((tick) => shown.has(tick.bucket)), ticks, gap);
    ticks = fit(rest.filter((tick) => !shown.has(tick.bucket)), ticks, gap);
  });
  return ticks;
};

/** The tick a press `y` px down the rail is on (the nearest within `TICK_SNAP`), or null for the bare rail. */
export const tickNear = (ticks: readonly RailTick[], y: number): RailTick | null => {
  let found: RailTick | null = null;
  for (const tick of ticks) {
    if (Math.abs(tick.y - y) <= Math.min(TICK_SNAP, found ? Math.abs(found.y - y) : TICK_SNAP)) found = tick;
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
export const railGrab = (hold: RailHold, into: number, thumb: number): number => {
  if (hold === 'pill') return into;
  if (hold === 'thumb' && into >= 0 && into <= thumb) return into;
  return thumb / 2;
};
