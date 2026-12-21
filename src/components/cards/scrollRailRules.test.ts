import { describe, expect, it } from 'vitest';
import {
  ANCHOR_CLEAR,
  ANCHOR_SPACING,
  LENS_FROM_SCREENS,
  LENS_FULL_SCREENS,
  LENS_MAX,
  PILL_CLEAR,
  PILL_FADE,
  TICK_SNAP,
  bandReach,
  chooseAnchors,
  easeIn,
  easeOut,
  fractionAt,
  fractionOf,
  indexAt,
  isChronological,
  leastGap,
  lensStrength,
  lensY,
  linearToVisual,
  markNear,
  markOpacity,
  mix,
  monotoneTops,
  periodStart,
  railBuckets,
  railDating,
  railFormat,
  railGranularity,
  railGrab,
  railPillChars,
  railPillDate,
  railPosition,
  railShown,
  railSpan,
  railTimeline,
  railY,
  scrollAt,
  scrollFor,
  visualToLinear,
  type RailBucket,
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

  it('are one kind only; the arrows step by month on a rail of years', () => {
    const dates = [at(2026, 3, 9), at(2026, 3, 2), at(2026, 1, 5), at(2025, 11, 30), at(2025, 11, 2), at(2024, 6, 1)];
    const years = railTimeline(dates.length, of(dates), 640, en);
    expect(years.periods.map((b) => b.label)).toEqual(['2026', '2025', '2024']);
    expect(years.steps.map((b) => b.index)).toEqual([0, 2, 3, 5]);
    const months = railTimeline(4, of(dates), 640, en);
    expect(months.granularity).toBe('month');
    expect(months.steps).toBe(months.periods);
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
    expect(timeline.periods.map((b) => b.label)).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020']);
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

  it('the pill keeps room for the longest it will say, so its edge holds still', () => {
    expect(railPillChars('year', 20_046, en)).toBe('Nov 2025'.length);
    expect(railPillChars('week', 300, en)).toBe('Dec 14, 2026'.length);
    expect(railPosition(1_203, 20_046, en)).toBe('1,204 of 20,046');
    expect(railPillChars(null, 20_046, en)).toBe('20,046 of 20,046'.length);
    expect(railPillChars(null, 0, en)).toBeGreaterThan(0);
  });
});

describe('the fisheye', () => {
  const anchors = [0, 0.001, 0.2, 0.5, 0.87, 1];
  const strengths = [0, 0.4, 2, LENS_MAX, 6];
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
        expect((1 - linearToVisual(1 - h, a, d)) / h).toBeCloseTo(1 / (d + 1), 3);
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

  it('speeds up gently on the way out: ten pixels never go more than a third further than the ten before', () => {
    const [height, thumb] = [640, 24];
    const run = (a: number, px: number) => visualToLinear(fractionAt(railY(a, height, thumb) + px, height, thumb), a, LENS_MAX);
    for (const a of [0, 0.3, 0.5]) {
      for (let px = 20; railY(a, height, thumb) + px <= height - thumb / 2; px += 10) {
        expect(run(a, px) - run(a, px - 10)).toBeLessThan((run(a, px - 10) - run(a, px - 20)) * 1.34);
      }
    }
  });

  it('makes a drag fine where it starts and still reaches both ends', () => {
    const [height, thumb, a, d] = [640, 24, 0.3, LENS_MAX];
    const from = railY(a, height, thumb);
    const dragged = (px: number) => visualToLinear(fractionAt(from + px, height, thumb), a, d);
    expect(dragged(0)).toBeCloseTo(a, 12);
    // Ten pixels: about a fifth of what they are on an even rail
    expect((dragged(10) - a) / (10 / (height - thumb))).toBeLessThan(0.26);
    expect((a - dragged(-10)) / (10 / (height - thumb))).toBeLessThan(0.26);
    expect(dragged(-900)).toBe(0);
    expect(dragged(900)).toBe(1);
  });
});

describe('the zoom', () => {
  it('leaves the pill where it is taken, whatever the strength: the one place that never moves', () => {
    for (const a of [0, 0.13, 0.5, 0.92, 1]) for (let d = 0; d <= LENS_MAX; d += 0.25) expect(linearToVisual(a, a, d)).toBe(a);
  });

  it('taken again on its way back, stands where the pill is: still pinned, still whole, still reversible', () => {
    for (const [a, on] of [[0.3, 0.45], [0.6, 0.35], [0.02, 0.2]]) {
      for (const d of [0, 2, LENS_MAX]) {
        expect(linearToVisual(a, a, d, on)).toBe(on);
        expect(visualToLinear(on, a, d, on)).toBe(a);
        expect(linearToVisual(0, a, d, on)).toBe(0);
        expect(linearToVisual(1, a, d, on)).toBe(1);
        expect(visualToLinear(1, a, d, on)).toBe(1);
        for (let i = 1; i <= 200; i += 1) {
          expect(linearToVisual(i / 200, a, d, on)).toBeGreaterThan(linearToVisual((i - 1) / 200, a, d, on));
          expect(visualToLinear(linearToVisual(i / 200, a, d, on), a, d, on)).toBeCloseTo(i / 200, 10);
        }
      }
    }
  });

  it('moves every mark away from the pill and never through it or another, all the way in', () => {
    const marks = [0.05, 0.2, 0.33, 0.5, 0.7, 0.95];
    const a = 0.4;
    let before = marks;
    for (let i = 0; i <= 30; i += 1) {
      const k = easeIn(i / 30);
      const now = marks.map((t) => mix(t, linearToVisual(t, a, LENS_MAX), k));
      now.forEach((v, n) => {
        if (marks[n] < a) expect(v).toBeLessThanOrEqual(before[n]);
        else expect(v).toBeGreaterThanOrEqual(before[n]);
        if (n > 0) expect(v).toBeGreaterThan(now[n - 1]);
      });
      before = now;
    }
    // Plain to see: the ones beside the pill go a long way on a 640px rail
    expect((before[3] - marks[3]) * 616).toBeGreaterThan(100);
  });

  it('starts and ends exactly, and never overshoots', () => {
    for (const ease of [easeIn, easeOut]) {
      expect(ease(-1)).toBe(0);
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
      expect(ease(2)).toBe(1);
      for (let i = 1; i <= 100; i += 1) expect(ease(i / 100)).toBeGreaterThan(ease((i - 1) / 100));
    }
    // In is quick off the mark
    expect(easeIn(0.25)).toBeGreaterThan(0.5);
    expect(mix(0.1, 0.7, 1)).toBe(0.7);
    expect(mix(0.1, 0.7, 0)).toBe(0.1);
  });

  it('bands the stretch where a drag is fine, at least half as fine as at the pill', () => {
    expect(bandReach(0)).toBe(0);
    for (const d of [0.5, 2, LENS_MAX]) {
      const reach = bandReach(d);
      expect(reach).toBeGreaterThan(0.2);
      expect(reach).toBeLessThan(0.35);
      const [a, h] = [0.4, 1e-6];
      const edge = visualToLinear(a + reach * (1 - a), a, d);
      expect((linearToVisual(edge + h, a, d) - linearToVisual(edge - h, a, d)) / (2 * h)).toBeCloseTo(1 + d / 2, 3);
    }
  });
});

describe('the marks', () => {
  const bucket = (index: number, label: string, major = false): RailBucket => ({ index, start: index, label, major });
  const [HEIGHT, THUMB] = [640, 24];
  /** The labels chosen for periods starting at `starts` (scroll fractions). */
  const named = (periods: RailBucket[], starts: number[], strength = 0) => chooseAnchors(periods, starts, strength, HEIGHT, THUMB).map((i) => periods[i].label);
  // Thirteen years, evenly saved, newest first: a card a day
  const days = Array.from({ length: 13 * 365 }, (_, i) => at(2026, 12, 20) - i * DAY);
  const years = railTimeline(days.length, of(days), HEIGHT, en).periods;
  const starts = years.map((b) => b.index / days.length);
  const chosen = chooseAnchors(years, starts, LENS_MAX, HEIGHT, THUMB);

  it('are a handful of years on a long library, spread down the whole rail', () => {
    expect(years.length).toBeGreaterThanOrEqual(13);
    expect(chosen.length).toBeGreaterThanOrEqual(4);
    expect(chosen.length).toBeLessThanOrEqual(7);
    expect(starts[chosen[0]]).toBeLessThan(0.1);
    expect(starts[chosen[chosen.length - 1]]).toBeGreaterThan(0.7);
    for (let i = 1; i < chosen.length; i += 1) expect((starts[chosen[i]] - starts[chosen[i - 1]]) * (HEIGHT - THUMB)).toBeGreaterThanOrEqual(ANCHOR_SPACING);
  });

  it('never touch, wherever the fisheye is, so the same ones can stay', () => {
    for (const strength of [0, 1, LENS_MAX]) {
      const set = chooseAnchors(years, starts, strength, HEIGHT, THUMB);
      for (let a = 0; a <= 500; a += 1) {
        const ys = set.map((i) => lensY(starts[i], { anchor: a / 500, strength }, HEIGHT, THUMB));
        for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(ANCHOR_CLEAR - 1e-9);
      }
    }
  });

  it('are at their nearest with you at one end or the other', () => {
    for (const [from, to] of [[0, 0.1], [0.2, 0.35], [0.45, 0.55], [0.7, 0.9], [0.95, 1]]) {
      const least = leastGap(from, to, LENS_MAX, HEIGHT, THUMB);
      for (let a = 0; a <= 200; a += 1) {
        const lens = { anchor: a / 200, strength: LENS_MAX };
        expect(lensY(to, lens, HEIGHT, THUMB) - lensY(from, lens, HEIGHT, THUMB)).toBeGreaterThanOrEqual(least - 1e-9);
      }
    }
  });

  it('name a new year before the months around it, and skip a period with hardly a card', () => {
    const months = [bucket(0, 'Mar'), bucket(1, 'Feb'), bucket(2, 'Jan'), bucket(3, '2025', true), bucket(4, 'Nov'), bucket(5, 'Oct')];
    // 62px apart: the year first, then what stands clear of it, top down
    expect(named(months, [0, 0.1, 0.2, 0.3, 0.4, 0.5])).toEqual(['Mar', '2025', 'Oct']);
    expect(named(months, [0, 0.15, 0.3, 0.45, 0.6, 0.75])).toEqual(['Mar', 'Feb', 'Jan', '2025', 'Nov', 'Oct']);
    // Two cards saved in January, then all of 2025: the year most cards are in has the name
    expect(named([bucket(0, '2026', true), bucket(5, '2025', true), bucket(400, '2024', true)], [0, 0.005, 0.4])).toEqual(['2025', '2024']);
    expect(chooseAnchors([], [], 0, HEIGHT, THUMB)).toEqual([]);
    expect(chooseAnchors(years, starts, LENS_MAX, 0, THUMB)).toEqual([]);
  });

  it('give way to the pill smoothly: gone beside it, whole a little way off, no step between', () => {
    expect(markOpacity(0)).toBe(0);
    expect(markOpacity(PILL_CLEAR)).toBe(0);
    expect(markOpacity(-PILL_CLEAR)).toBe(0);
    expect(markOpacity(PILL_FADE)).toBe(1);
    expect(markOpacity(400)).toBe(1);
    for (let px = 1; px <= 120; px += 1) {
      const step = markOpacity(px) - markOpacity(px - 1);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.03);
    }
  });

  it('a press on one, or a hair off it, is that period: its own place in the scroll', () => {
    const lens = { anchor: 0.4, strength: LENS_MAX };
    const marks = chosen.map((i) => ({ t: starts[i], y: lensY(starts[i], lens, HEIGHT, THUMB) }));
    const last = marks[marks.length - 1];
    for (const off of [0, 1, -1, TICK_SNAP]) expect(markNear(marks, last.y + off)).toBe(last);
    expect(markNear(marks, last.y + TICK_SNAP + 0.1)).toBeNull();
    expect(markNear([], 10)).toBeNull();
    // Where it is drawn and where it goes agree, through the rail's own arithmetic
    for (const mark of marks) expect(visualToLinear(fractionAt(mark.y, HEIGHT, THUMB), 0.4, LENS_MAX)).toBeCloseTo(mark.t, 9);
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

  it('keeps the thumb where it was taken, a little past its ends too', () => {
    for (const into of [-8, 5, 24, 30]) expect(railGrab('thumb', into, 24)).toBe(into);
  });

  it('takes the thumb by its middle from the bare rail', () => {
    expect(railGrab('track', 300, 24)).toBe(12);
  });
});
