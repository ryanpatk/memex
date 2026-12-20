import { describe, expect, it } from 'vitest';
import {
  LABEL_GAP,
  TICK_GAP,
  fractionAt,
  fractionOf,
  indexAt,
  isChronological,
  monotoneTops,
  periodStart,
  placeTicks,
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
  scrollFor,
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
  it('on a rail of years: a tick a month, named at each new year (newest first)', () => {
    const dates = [at(2026, 3, 9), at(2026, 3, 2), at(2026, 1, 5), at(2025, 11, 30), at(2025, 11, 2), at(2024, 6, 1)];
    const buckets = railBuckets(dates.length, of(dates), 'year', en);
    expect(buckets.map((b) => [b.index, b.label, b.major])).toEqual([
      [0, '2026', true],
      [2, null, false],
      [3, '2025', true],
      [5, '2024', true],
    ]);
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
    // A tick a month from December 2026 back to mid-2020
    expect(timeline.buckets.length).toBeGreaterThan(70);
    expect(timeline.buckets.length).toBeLessThan(82);
    expect(timeline.buckets.filter((b) => b.major).map((b) => b.label)).toEqual(['2026', '2025', '2024', '2023', '2022', '2021', '2020']);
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

describe('placing ticks', () => {
  const bucket = (index: number, label: string | null, major = false): RailBucket => ({ index, start: 0, label, major });

  it('puts each period where its first card is, so busy months get room and quiet years don’t leave gaps', () => {
    // 1,000 cards: the first 900 in two recent months, the last 100 over three years
    const buckets = [bucket(0, 'Dec'), bucket(450, 'Nov'), bucket(900, '2025', true), bucket(950, '2024', true), bucket(990, '2023', true)];
    const ticks = placeTicks(buckets, (index) => (index / 1000) * 500);
    expect(ticks.map((t) => [t.y, t.label])).toEqual([
      [0, 'Dec'],
      [225, 'Nov'],
      [450, '2025'],
      [475, '2024'],
      [495, '2023'],
    ]);
  });

  it('keeps years first when labels crowd, then the other periods, then bare ticks', () => {
    const buckets = [bucket(0, 'Mar'), bucket(1, 'Feb'), bucket(2, 'Jan'), bucket(3, '2025', true), bucket(4, 'Nov'), bucket(5, 'Oct')];
    // 6px apart: room for a label every 18px, a hairline every 4px. The year
    // first; then March, just 18px above it; Feb, Jan, Nov and Oct crowd it
    const ticks = placeTicks(buckets, (index) => index * 6);
    expect(ticks.filter((t) => t.label).map((t) => t.label)).toEqual(['Mar', '2025']);
    // Every label kept stands LABEL_GAP from the next; every tick TICK_GAP
    expect(ticks.map((t) => t.y)).toEqual([0, 6, 12, 18, 24, 30]);
    // With 20px between them, all are named
    expect(placeTicks(buckets, (index) => index * 20).every((t) => t.label)).toBe(true);
  });

  it('drops a label that would collide and keeps its hairline where there is room', () => {
    const ticks = placeTicks([bucket(0, 'Dec'), bucket(1, 'Nov'), bucket(2, 'Oct')], (index) => [0, 10, 40][index]);
    expect(ticks).toEqual([
      { y: 0, label: 'Dec', major: false },
      { y: 10, label: null, major: false },
      { y: 40, label: 'Oct', major: false },
    ]);
  });

  it('never lets two ticks or labels overlap, however crowded', () => {
    const buckets = Array.from({ length: 300 }, (_, i) => bucket(i, i % 12 === 0 ? String(2026 - i / 12) : 'M', i % 12 === 0));
    const ticks = placeTicks(buckets, (index) => index * 1.7);
    for (let i = 1; i < ticks.length; i += 1) expect(ticks[i].y - ticks[i - 1].y).toBeGreaterThanOrEqual(TICK_GAP);
    const labelled = ticks.filter((t) => t.label);
    for (let i = 1; i < labelled.length; i += 1) expect(labelled[i].y - labelled[i - 1].y).toBeGreaterThanOrEqual(LABEL_GAP);
    // The years win the room: every one keeps its label (they are 20px apart)
    expect(labelled.filter((t) => t.major)).toHaveLength(25);
    expect(labelled.filter((t) => !t.major).length).toBeLessThanOrEqual(1);
  });

  it('lands periods past the end of the scroll on its last pixel, together', () => {
    const ticks = placeTicks([bucket(0, 'Dec'), bucket(5, 'Nov'), bucket(9, 'Oct')], (index) => Math.min(100, index * 20));
    expect(ticks.map((t) => [t.y, t.label])).toEqual([
      [0, 'Dec'],
      [100, 'Nov'],
    ]);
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
