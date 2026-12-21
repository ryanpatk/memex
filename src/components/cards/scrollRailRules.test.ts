import { describe, expect, it } from 'vitest';
import {
  FINE_TICK_GAP,
  LABEL_GAP,
  LENS_FROM_SCREENS,
  LENS_FULL_SCREENS,
  LENS_MAX,
  TICK_GAP,
  TICK_SNAP,
  fractionAt,
  fractionOf,
  indexAt,
  isChronological,
  lensStrength,
  levelStarts,
  linearToVisual,
  magnification,
  monotoneTops,
  periodStart,
  placeTicks,
  positionLevels,
  railBuckets,
  railDating,
  railFormat,
  railGranularity,
  railGrab,
  railPillDate,
  railShown,
  railSpan,
  railTimeline,
  railY,
  scrollAt,
  scrollFor,
  tickNear,
  visualToLinear,
  type RailBucket,
  type RailLens,
  type RailTick,
} from './scrollRailRules';

const en = railFormat('en-US');
const DAY = 86_400_000;
/** Local time, so the tests read the same in any time zone. */
const at = (year: number, month: number, day = 1, hour = 12) => new Date(year, month - 1, day, hour).getTime();
const of = (dates: readonly number[]) => (index: number) => dates[index];

describe('when the rail shows', () => {
  it('shows past three screens of content, so a short list stays clean', () => {
    expect(railShown(2_400, 800)).toBe(false);
    expect(railShown(2_401, 800)).toBe(true);
    expect(railShown(60_000, 800)).toBe(true);
    expect(railShown(1_000, 0)).toBe(false);
  });

  it('labels dates only for an order by date: saved or updated, either way', () => {
    expect(railDating({ field: 'saved' })).toBe('saved');
    expect(railDating({ field: 'updated' })).toBe('updated');
    for (const field of ['title', 'type', 'source', 'space'] as const) expect(railDating({ field })).toBeNull();
  });

  it('labels a list it didn’t sort only when its dates run one way', () => {
    const down = [at(2026, 5), at(2026, 4), at(2026, 4), at(2025, 1)];
    expect(isChronological(down.length, of(down))).toBe(true);
    expect(isChronological(down.length, of([...down].reverse()))).toBe(true);
    // A deck's hand-placed card leading its newest-first matches
    const mixed = [at(2024, 1), at(2026, 5), at(2026, 4)];
    expect(isChronological(mixed.length, of(mixed))).toBe(false);
    // Missing dates don't count either way; one date isn't an order
    expect(isChronological(4, of([at(2026, 5), NaN, at(2026, 3), NaN]))).toBe(true);
    expect(isChronological(2, of([at(2026, 5), NaN]))).toBe(false);
    expect(isChronological(0, of([]))).toBe(false);
  });
});

describe('the granularity', () => {
  it('counts years over about 18 months, months from about 60 days, weeks from two weeks, days under that', () => {
    expect(railGranularity(6 * 365 * DAY, 600)).toBe('year');
    expect(railGranularity(19 * 30.5 * DAY, 600)).toBe('year');
    expect(railGranularity(17 * 30.5 * DAY, 600)).toBe('month');
    expect(railGranularity(90 * DAY, 600)).toBe('month');
    expect(railGranularity(60 * DAY, 600)).toBe('month');
    expect(railGranularity(59 * DAY, 600)).toBe('week');
    expect(railGranularity(14 * DAY, 600)).toBe('week');
    expect(railGranularity(13 * DAY, 600)).toBe('day');
    expect(railGranularity(0, 600)).toBe('day');
  });

  it('goes coarser when the rail is too short for that many labels', () => {
    // 17 months: 18 labels want ~324px; a 120px rail (a phone on its side) counts years
    expect(railGranularity(17 * 30.5 * DAY, 120)).toBe('year');
    // 13 days on an 80px rail: weeks, not 14 days
    expect(railGranularity(13 * DAY, 80)).toBe('week');
    // Before the rail has a height, the span alone decides
    expect(railGranularity(13 * DAY, 0)).toBe('day');
  });

  it('starts periods in local time, weeks on a Monday', () => {
    expect(periodStart(at(2026, 12, 20, 23), 'day')).toBe(new Date(2026, 11, 20).getTime());
    // Sunday 20 December 2026 is in the week of Monday the 14th
    expect(periodStart(at(2026, 12, 20), 'week')).toBe(new Date(2026, 11, 14).getTime());
    expect(periodStart(at(2026, 12, 14), 'week')).toBe(new Date(2026, 11, 14).getTime());
    expect(periodStart(at(2026, 12, 20), 'month')).toBe(new Date(2026, 11, 1).getTime());
    expect(periodStart(at(2026, 12, 20), 'year')).toBe(new Date(2026, 0, 1).getTime());
  });
});

describe('the periods', () => {
  it('on a rail of years: each year named (newest first)', () => {
    const dates = [at(2026, 3, 9), at(2026, 3, 2), at(2026, 1, 5), at(2025, 11, 30), at(2025, 11, 2), at(2024, 6, 1)];
    const buckets = railBuckets(dates.length, of(dates), 'year', en);
    expect(buckets.map((b) => [b.index, b.label, b.major])).toEqual([
      [0, '2026', true],
      [3, '2025', true],
      [5, '2024', true],
    ]);
  });

  it('come with every finer period, for where the rail is stretched; the arrows step by month on a rail of years', () => {
    const dates = [at(2026, 3, 9), at(2026, 3, 2), at(2026, 1, 5), at(2025, 11, 30), at(2025, 11, 2), at(2024, 6, 1)];
    const years = railTimeline(dates.length, of(dates), 640, en);
    expect(years.levels.map((level) => level.map((b) => b.index))).toEqual([[0, 3, 5], [0, 2, 3, 5], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5]]);
    expect(years.steps).toBe(years.levels[1]);
    // A week and a day are both named by a date: only the weeks are, unless days are the rail's own
    expect(years.levels[2].every((b) => b.label)).toBe(true);
    expect(years.levels[3].some((b) => b.label)).toBe(false);
    expect(railTimeline(2, of(dates), 640, en).levels.map((level) => level.map((b) => b.label))).toEqual([['Mar 9', 'Mar 2']]);
    const months = railTimeline(4, of(dates), 640, en);
    expect(months.granularity).toBe('month');
    expect(months.levels).toHaveLength(3);
    expect(months.steps).toBe(months.levels[0]);
  });

  it('for an order with no dates: bare marks at round card numbers, coarse to fine', () => {
    const levels = positionLevels(20_046);
    expect(levels.map((level) => level.length)).toEqual([20, 200, 2004]);
    // The 1,000th card is at index 999, as the pill counts it
    expect(levels[0][0]).toEqual({ index: 999, start: NaN, label: null, major: false });
    expect(positionLevels(160).map((level) => level.length)).toEqual([16]);
    expect(positionLevels(0)).toEqual([[]]);
  });

  it('on a rail of months: each month named, the year where a new one starts', () => {
    const dates = [at(2026, 2, 3), at(2026, 1, 20), at(2026, 1, 2), at(2025, 12, 31), at(2025, 11, 4)];
    const buckets = railBuckets(dates.length, of(dates), 'month', en);
    expect(buckets.map((b) => [b.index, b.label, b.major])).toEqual([
      [0, 'Feb', false],
      [1, 'Jan', false],
      [3, '2025', true],
      [4, 'Nov', false],
    ]);
  });

  it('oldest first too', () => {
    const dates = [at(2025, 11, 4), at(2025, 12, 31), at(2026, 1, 2)];
    expect(railBuckets(dates.length, of(dates), 'month', en).map((b) => b.label)).toEqual(['Nov', 'Dec', '2026']);
  });

  it('on a rail of weeks or days: each named by its date', () => {
    const dates = [at(2026, 12, 19), at(2026, 12, 18), at(2026, 12, 13), at(2026, 12, 7)];
    expect(railBuckets(dates.length, of(dates), 'week', en).map((b) => [b.index, b.label])).toEqual([
      [0, 'Dec 14'],
      [2, 'Dec 7'],
    ]);
    expect(railBuckets(dates.length, of(dates), 'day', en).map((b) => b.label)).toEqual(['Dec 19', 'Dec 18', 'Dec 13', 'Dec 7']);
  });

  it('skips cards with no date', () => {
    const dates = [NaN, at(2026, 2, 3), NaN, at(2026, 1, 2)];
    expect(railBuckets(dates.length, of(dates), 'month', en).map((b) => b.index)).toEqual([1, 3]);
  });

  it('spans from the first dated card to the last', () => {
    expect(railSpan(4, of([NaN, at(2026, 1, 11), at(2026, 1, 1), NaN]))).toBe(10 * DAY);
    expect(railSpan(2, of([NaN, NaN]))).toBe(0);
  });

  it('works out 20,000 cards over six years in one pass', () => {
    const n = 20_000;
    const newest = at(2026, 12, 20);
    // Busy lately: half the cards in the last six months
    const dates = Array.from({ length: n }, (_, i) => (i < n / 2 ? newest - (i / (n / 2)) * 182 * DAY : newest - 182 * DAY - ((i - n / 2) / (n / 2)) * 5.5 * 365 * DAY));
    const started = performance.now();
    const timeline = railTimeline(n, of(dates), 640, en);
    const took = performance.now() - started;
    expect(timeline.granularity).toBe('year');
    // A step a month from December 2026 back to mid-2020
    expect(timeline.steps.length).toBeGreaterThan(70);
    expect(timeline.steps.length).toBeLessThan(82);
    expect(timeline.levels[0].map((b) => b.label)).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020']);
    expect(took).toBeLessThan(100);
  });
});

describe('the labels', () => {
  it('reads as a person would write the date', () => {
    const d = at(2026, 12, 14);
    expect(en.year(d)).toBe('2026');
    expect(en.month(d)).toBe('Dec');
    expect(en.day(d)).toBe('Dec 14');
    expect(en.count(20_046)).toBe('20,046');
  });

  it('the pill says the month and year on a rail of years or months, the day otherwise', () => {
    const d = at(2025, 11, 3);
    expect(railPillDate(d, 'year', en)).toBe('Nov 2025');
    expect(railPillDate(d, 'month', en)).toBe('Nov 2025');
    expect(railPillDate(d, 'week', en)).toBe('Nov 3, 2025');
    expect(railPillDate(d, 'day', en)).toBe('Nov 3, 2025');
    expect(railPillDate(NaN, 'day', en)).toBe('');
  });
});

describe('the fisheye', () => {
  const anchors = [0, 0.001, 0.2, 0.5, 0.87, 1];
  const strengths = [0, 0.4, 2, 5, LENS_MAX];
  const each = (test: (a: number, d: number) => void) => anchors.forEach((a) => strengths.forEach((d) => test(a, d)));

  it('keeps both ends and the anchor exactly where they are', () => {
    each((a, d) => {
      for (const map of [linearToVisual, visualToLinear]) {
        expect(map(0, a, d)).toBe(0);
        expect(map(a, a, d)).toBe(a);
        expect(map(1, a, d)).toBe(1);
      }
    });
  });

  it('only ever goes down the rail', () => {
    each((a, d) => {
      for (const map of [linearToVisual, visualToLinear]) {
        for (let i = 1; i <= 1000; i += 1) expect(map(i / 1000, a, d)).toBeGreaterThan(map((i - 1) / 1000, a, d));
      }
    });
  });

  it('comes back exactly: rail to scroll undoes scroll to rail', () => {
    each((a, d) => {
      for (let i = 0; i <= 200; i += 1) {
        expect(visualToLinear(linearToVisual(i / 200, a, d), a, d)).toBeCloseTo(i / 200, 12);
        expect(linearToVisual(visualToLinear(i / 200, a, d), a, d)).toBeCloseTo(i / 200, 12);
      }
    });
  });

  it('is stretched d + 1 times at the anchor, the same from both sides, and tightens to the ends', () => {
    const h = 1e-7;
    for (const a of [0.2, 0.5, 0.87]) {
      for (const d of [2, 5, 6]) {
        expect((linearToVisual(a + h, a, d) - a) / h).toBeCloseTo(d + 1, 3);
        expect((a - linearToVisual(a - h, a, d)) / h).toBeCloseTo(d + 1, 3);
        expect(magnification(a, a, d)).toBe(d + 1);
        expect((1 - linearToVisual(1 - h, a, d)) / h).toBeCloseTo(1 / (d + 1), 3);
        expect(magnification(1, a, d)).toBeCloseTo(1 / (d + 1), 12);
        // `magnification` is the slope everywhere between
        for (const t of [0.05, 0.33, 0.6, 0.95]) {
          expect(magnification(t, a, d)).toBeCloseTo((linearToVisual(t + h, a, d) - linearToVisual(t - h, a, d)) / (2 * h), 3);
        }
      }
    }
    // At an end there is only one side
    expect((linearToVisual(h, 0, 5) - 0) / h).toBeCloseTo(6, 3);
    expect((1 - linearToVisual(1 - h, 1, 5)) / h).toBeCloseTo(6, 3);
  });

  it('is the plain rail at no strength, and takes anything out of range to the nearest end', () => {
    for (const t of [0, 0.123, 0.5, 1]) {
      for (const d of [0, -3, NaN]) {
        expect(linearToVisual(t, 0.4, d)).toBe(t);
        expect(visualToLinear(t, 0.4, d)).toBe(t);
        expect(magnification(t, 0.4, d)).toBe(1);
      }
    }
    expect(linearToVisual(-1, 0.4, 5)).toBe(0);
    expect(linearToVisual(2, 0.4, 5)).toBe(1);
    expect(visualToLinear(-1, 0.4, 5)).toBe(0);
    expect(visualToLinear(2, 0.4, 5)).toBe(1);
    expect(linearToVisual(0.5, -2, 5)).toBe(linearToVisual(0.5, 0, 5));
    expect(linearToVisual(0.5, 3, 5)).toBe(linearToVisual(0.5, 1, 5));
  });

  it('is off for a short list, then grows smoothly with the list to its most', () => {
    const screens = (n: number) => lensStrength(n * 800, 800);
    for (const n of [0, 1, 3, LENS_FROM_SCREENS]) expect(screens(n)).toBe(0);
    expect(screens(LENS_FROM_SCREENS + 1)).toBeGreaterThan(0);
    // No step where it comes on
    expect(screens(LENS_FROM_SCREENS + 1)).toBeLessThan(0.1);
    for (let n = LENS_FROM_SCREENS; n < LENS_FULL_SCREENS; n += 1) {
      expect(screens(n + 1)).toBeGreaterThan(screens(n));
      expect(screens(n + 1) - screens(n)).toBeLessThan(0.2);
    }
    expect(screens(LENS_FULL_SCREENS)).toBeCloseTo(LENS_MAX, 10);
    expect(screens(5_000)).toBe(LENS_MAX);
    expect(lensStrength(10_000, 0)).toBe(0);
  });

  it('makes a drag fine where it starts and still reaches both ends', () => {
    const [height, thumb, a, d] = [640, 24, 0.3, 6];
    const from = railY(a, height, thumb);
    const dragged = (px: number) => visualToLinear(fractionAt(from + px, height, thumb), a, d);
    expect(dragged(0)).toBeCloseTo(a, 12);
    // Ten pixels: about a seventh of what they are on a plain rail
    expect((dragged(10) - a) / (10 / (height - thumb))).toBeLessThan(0.2);
    expect((a - dragged(-10)) / (10 / (height - thumb))).toBeLessThan(0.2);
    expect(dragged(-900)).toBe(0);
    expect(dragged(900)).toBe(1);
  });
});

describe('placing ticks', () => {
  const EVEN: RailLens = { anchor: 0, strength: 0 };
  const bucket = (index: number, label: string | null, major = false): RailBucket => ({ index, start: 0, label, major });
  /** On a rail 1,000px long (no thumb, so a fraction is thousandths), cards at `yAt(index)` px. */
  const place = (levels: RailBucket[][], yAt: (index: number) => number, lens = EVEN, shown?: Map<RailBucket, RailTick>) =>
    placeTicks(levelStarts(levels, (index) => yAt(index) / 1000), lens, 1000, 0, shown);
  const said = (ticks: RailTick[]) => ticks.map((t) => [Math.round(t.y), t.label]);
  const spaced = (ticks: RailTick[]) => {
    for (let i = 1; i < ticks.length; i += 1) expect(ticks[i].y - ticks[i - 1].y).toBeGreaterThanOrEqual(TICK_GAP);
    const labelled = ticks.filter((t) => t.label);
    for (let i = 1; i < labelled.length; i += 1) expect(labelled[i].y - labelled[i - 1].y).toBeGreaterThanOrEqual(LABEL_GAP);
    return labelled;
  };

  it('puts each period where its first card is, so busy months get room and quiet years don’t leave gaps', () => {
    const buckets = [bucket(0, 'Dec'), bucket(450, 'Nov'), bucket(900, '2025', true), bucket(950, '2024', true), bucket(980, '2023', true)];
    expect(said(place([buckets], (index) => index))).toEqual([
      [0, 'Dec'],
      [450, 'Nov'],
      [900, '2025'],
      [950, '2024'],
      [980, '2023'],
    ]);
  });

  it('keeps years first when labels crowd, then the other periods, then bare ticks', () => {
    const buckets = [bucket(0, 'Mar'), bucket(1, 'Feb'), bucket(2, 'Jan'), bucket(3, '2025', true), bucket(4, 'Nov'), bucket(5, 'Oct')];
    // 6px apart: the year first (and Oct, with the rest of the rail to itself,
    // too near it); then March, just 18px above it; Feb, Jan and Nov crowd it
    const ticks = place([buckets], (index) => index * 6);
    expect(ticks.filter((t) => t.label).map((t) => t.label)).toEqual(['Mar', '2025']);
    expect(ticks.map((t) => Math.round(t.y))).toEqual([0, 6, 12, 18, 24, 30]);
    // With 20px between them, all are named
    expect(place([buckets], (index) => index * 20).every((t) => t.label)).toBe(true);
  });

  it('a busy period keeps its label over the sliver before it', () => {
    // Two cards saved in January, then all of 2025
    const ticks = place([[bucket(0, '2026', true), bucket(5, '2025', true), bucket(400, '2024', true)]], (index) => index);
    expect(said(ticks)).toEqual([
      [0, null],
      [5, '2025'],
      [400, '2024'],
    ]);
  });

  it('never lets two ticks or labels overlap, however crowded', () => {
    const buckets = Array.from({ length: 300 }, (_, i) => bucket(i, i % 12 === 0 ? String(2026 - i / 12) : 'M', i % 12 === 0));
    const labelled = spaced(place([buckets], (index) => index * 1.7));
    // The years win the room: every one keeps its label (they are 20px apart)
    expect(labelled.filter((t) => t.major)).toHaveLength(25);
    expect(labelled.filter((t) => !t.major).length).toBeLessThanOrEqual(1);
  });

  it('lands periods past the end of the scroll on its last pixel, together', () => {
    const ticks = place([[bucket(0, 'Dec'), bucket(5, 'Nov'), bucket(9, 'Oct')]], (index) => Math.min(1000, index * 200));
    expect(said(ticks)).toEqual([
      [0, 'Dec'],
      [1000, 'Nov'],
    ]);
  });

  // Ten years, evenly saved: 3,650 cards, one a day, newest first
  const days = Array.from({ length: 3650 }, (_, i) => at(2026, 12, 20) - i * DAY);
  const decade = railTimeline(days.length, of(days), 640, en);
  const starts = levelStarts(decade.levels, (index) => index / days.length);
  const seen = (anchor: number, strength = LENS_MAX, shown?: Map<RailBucket, RailTick>) => placeTicks(starts, { anchor, strength }, 640, 24, shown);

  it('shows finer periods where the rail is stretched, and only there', () => {
    const even = seen(0.4, 0);
    // An even rail: years named, and nowhere the room to name a month
    expect(even.filter((t) => t.label).every((t) => t.major)).toBe(true);
    expect(even.every((t) => t.zone === null)).toBe(true);
    const ticks = seen(0.4);
    const months = ticks.filter((t) => t.depth === 1 && t.label);
    expect(months.length).toBeGreaterThanOrEqual(6);
    expect(months.every((t) => t.zone === 'near')).toBe(true);
    expect(months.every((t) => Math.abs(t.t - 0.4) < 0.15)).toBe(true);
    // Weeks as bare hairlines, only beside where you are
    const weeks = ticks.filter((t) => t.depth === 2);
    expect(weeks.length).toBeGreaterThan(4);
    expect(weeks.every((t) => t.label === null && t.zone === 'near' && Math.abs(t.t - 0.4) < 0.1)).toBe(true);
    // The far ends are quiet: years, and nothing finer than a month
    expect(ticks.filter((t) => t.zone === 'far').every((t) => t.depth <= 1)).toBe(true);
    expect(ticks.filter((t) => t.zone === 'far' && t.major).length).toBeGreaterThan(2);
  });

  it('never lets labels or ticks touch, wherever the stretch is', () => {
    let shown = new Map<RailBucket, RailTick>();
    for (let i = 0; i <= 400; i += 1) {
      const ticks = seen(i / 400, LENS_MAX, shown);
      spaced(ticks);
      ticks.forEach((t, n) => {
        expect(t.y).toBeGreaterThanOrEqual(12);
        expect(t.y).toBeLessThanOrEqual(628);
        if (n > 0 && t.depth > 0) expect(t.y - ticks[n - 1].y).toBeGreaterThanOrEqual(FINE_TICK_GAP);
      });
      shown = new Map(ticks.map((t) => [t.bucket, t]));
    }
  });

  it('a label on screen keeps its place while it fits: none blinks as the stretch passes', () => {
    let shown = new Map<RailBucket, RailTick>();
    const changes = new Map<RailBucket, number>();
    for (let i = 0; i <= 1000; i += 1) {
      const next = new Map(seen(i / 1000, LENS_MAX, shown).map((t) => [t.bucket, t]));
      if (i > 0) for (const b of decade.levels[0]) if (Boolean(next.get(b)?.label) !== Boolean(shown.get(b)?.label)) changes.set(b, (changes.get(b) ?? 0) + 1);
      shown = next;
    }
    // In, out: a year may come and go as the stretch passes, not flicker
    for (const [b, n] of changes) expect([b.label, n <= 4]).toEqual([b.label, true]);
  });

  it('is quick enough for every frame', () => {
    seen(0.5);
    const started = performance.now();
    for (let i = 0; i < 100; i += 1) seen(i / 100);
    expect((performance.now() - started) / 100).toBeLessThan(4);
  });

  it('a press on a tick, or a hair off it, is that tick: its own place in the scroll', () => {
    const ticks = seen(0.4);
    const far = ticks.filter((t) => t.major).pop()!;
    for (const off of [0, 1, -1]) expect(tickNear(ticks, far.y + off)).toBe(far);
    expect(tickNear([far], far.y + TICK_SNAP + 0.1)).toBeNull();
    expect(tickNear([], 10)).toBeNull();
    // Where it is drawn and where it goes agree, through the rail's own arithmetic
    for (const tick of ticks) expect(visualToLinear(fractionAt(tick.y, 640, 24), 0.4, LENS_MAX)).toBeCloseTo(tick.t, 9);
  });
});

describe('where you are', () => {
  it('finds the card at the top of the screen by binary search', () => {
    const tops = monotoneTops([0, 0, 0, 220, 220, 240, 480, 500]);
    expect(indexAt(tops.length, (i) => tops[i], -10)).toBe(0);
    expect(indexAt(tops.length, (i) => tops[i], 0)).toBe(2);
    expect(indexAt(tops.length, (i) => tops[i], 230)).toBe(4);
    expect(indexAt(tops.length, (i) => tops[i], 10_000)).toBe(7);
    expect(indexAt(0, () => 0, 50)).toBe(-1);
  });

  it('agrees with reading every card, at 20,000 cards', () => {
    let y = 0;
    const raw = Array.from({ length: 20_000 }, (_, i) => {
      if (i % 5 === 0) y += 180 + (i % 7) * 30;
      // A two-column card sits a little lower than the card after it
      return i % 997 === 0 ? y + 40 : y;
    });
    const tops = monotoneTops(raw);
    for (let i = 1; i < tops.length; i += 1) expect(tops[i]).toBeGreaterThanOrEqual(tops[i - 1]);
    let reads = 0;
    const topAt = (i: number) => {
      reads += 1;
      return tops[i];
    };
    for (const probe of [0, 12_345, 777_777, tops[tops.length - 1] + 1]) {
      reads = 0;
      let linear = 0;
      for (let i = 0; i < tops.length; i += 1) if (tops[i] <= probe) linear = i;
      expect(indexAt(tops.length, topAt, probe)).toBe(linear);
      expect(reads).toBeLessThanOrEqual(16);
    }
  });

  it('maps the scroll to the rail and back', () => {
    expect(fractionOf(0, 9_000)).toBe(0);
    expect(fractionOf(4_500, 9_000)).toBe(0.5);
    expect(fractionOf(9_999, 9_000)).toBe(1);
    expect(fractionOf(100, 0)).toBe(0);
    // The thumb stays inside the rail: its middle runs from 12 to 488 on a 500px rail
    expect(railY(0, 500, 24)).toBe(12);
    expect(railY(1, 500, 24)).toBe(488);
    for (const f of [0, 0.25, 0.5, 0.9, 1]) expect(fractionAt(railY(f, 500, 24), 500, 24)).toBeCloseTo(f);
    // Held 4px into the thumb, the thumb's top follows the pointer less those 4px
    expect(fractionAt(4, 500, 24, 4)).toBe(0);
    expect(fractionAt(-50, 500, 24)).toBe(0);
    expect(fractionAt(900, 500, 24)).toBe(1);
    // A card reaches the top of the screen under the sticky head
    expect(scrollFor(1_200, 140, 50_000)).toBe(1_060);
    expect(scrollFor(100, 140, 50_000)).toBe(0);
    expect(scrollFor(60_000, 140, 50_000)).toBe(50_000);
    // Never the last pixel before the place meant, never past the end
    expect(scrollAt(0.5, 9_001)).toBe(4_501);
    expect(scrollAt(1_234 / 870_001, 870_001)).toBe(1_234);
    expect(scrollAt(1, 9_000.5)).toBe(9_000.5);
    expect(scrollAt(0, 9_000)).toBe(0);
  });
});

describe('where a drag takes hold', () => {
  it('keeps the pill where it was taken: the page follows from there, no jump', () => {
    expect(railGrab('pill', -40, 24)).toBe(-40);
    expect(railGrab('pill', 60, 24)).toBe(60);
  });

  it('keeps the thumb where it was taken, on the thumb', () => {
    expect(railGrab('thumb', 5, 24)).toBe(5);
    expect(railGrab('thumb', 24, 24)).toBe(24);
  });

  it('takes the thumb by its middle from anywhere else (the track, or a hit area past the thumb)', () => {
    expect(railGrab('track', 300, 24)).toBe(12);
    expect(railGrab('thumb', -8, 24)).toBe(12);
    expect(railGrab('thumb', 30, 24)).toBe(12);
  });
});
