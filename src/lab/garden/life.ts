import type { Flower } from './petals';

/*
 * How a link ages (src/lab/garden/README.md → Living blooms). Pure: ages in
 * hours in, stages and petals out, so the “let time pass” dial and the tests
 * run the same rules.
 */

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export type Stage = 'fresh' | 'open' | 'settling' | 'dormant';
export const FRESH_HOURS = 48;
export const OPEN_DAYS = 30;
export const SETTLING_DAYS = 120;

export const stageOf = (ms: number): Stage => {
  if (ms < FRESH_HOURS * HOUR) return 'fresh';
  if (ms < OPEN_DAYS * DAY) return 'open';
  return ms < SETTLING_DAYS * DAY ? 'settling' : 'dormant';
};

/** 1 just planted, 0 past the settling days: falls quickly at first, then slowly, as attention does. */
export const vitality = (ms: number): number => {
  if (ms <= FRESH_HOURS * HOUR) return 1;
  const along = Math.log(ms / (FRESH_HOURS * HOUR)) / Math.log((SETTLING_DAYS * DAY) / (FRESH_HOURS * HOUR));
  return Math.max(0, 1 - along);
};

/** How many of a flower's `n` petals are still open; one until it is dormant. */
export const petalsOpen = (ms: number, n: number): number => {
  const v = vitality(ms);
  return v <= 0 ? 0 : Math.max(1, Math.round(v * n));
};

/** Patina in four even steps, for CSS (0 none, 4 the most): the picture and paper settle, the words never do. */
export const patinaOf = (ms: number): 0 | 1 | 2 | 3 | 4 => Math.round((1 - vitality(ms)) * 4) as 0 | 1 | 2 | 3 | 4;

/* ---------- Seasons ---------- */

export type Season = 'Winter' | 'Spring' | 'Summer' | 'Autumn';
export interface SeasonKey {
  season: Season;
  /** The year it is named for: December belongs to the winter of the year it opens. */
  year: number;
  /** Sorts and groups: newer is larger. */
  key: number;
}
const SEASONS: readonly Season[] = ['Winter', 'Spring', 'Summer', 'Autumn'];

export const seasonOf = (ms: number): SeasonKey => {
  const d = new Date(ms);
  const month = d.getMonth();
  // January and February finish the winter that began in December
  const year = month < 2 ? d.getFullYear() - 1 : d.getFullYear();
  const index = month === 11 || month < 2 ? 3 : Math.floor((month - 2) / 3);
  // Spring 0, summer 1, autumn 2, winter 3 within a garden year
  return { season: SEASONS[(index + 1) % 4], year, key: year * 4 + index };
};

export const agoWords = (ms: number): string => {
  const hours = Math.max(0, Math.floor(ms / HOUR));
  if (hours < 1) return 'now';
  if (hours < 48) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 60) return `${days}d`;
  const months = Math.round(days / 30.44);
  if (months < 24) return `${months}mo`;
  return `${Math.floor(months / 12)}y`;
};
/** The same in full: “14 months ago”. */
export const agoLong = (ms: number): string => {
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const days = Math.floor(ms / DAY);
  if (days < 1) return format.format(-Math.floor(ms / HOUR), 'hour');
  if (days < 60) return format.format(-days, 'day');
  return format.format(-Math.round(days / 30.44), 'month');
};

/* ---------- Forgotten corners ---------- */

export interface Plant {
  id: string;
  planted: number;
  tended: number;
  bed: string | null;
  dead: boolean;
}

/** Whether a day of the year is within `slack` days of today's, in an earlier year. */
export const onThisDay = (planted: number, now: number, slack = 3): boolean => {
  const then = new Date(planted);
  const today = new Date(now);
  if (then.getFullYear() === today.getFullYear()) return false;
  // Each side of new year is still “this day”
  return [-1, 0, 1].some((shift) => {
    const same = new Date(then.getFullYear() + shift, today.getMonth(), today.getDate(), then.getHours(), then.getMinutes());
    return Math.abs(same.getTime() - planted) <= slack * DAY;
  }) && now - planted > 180 * DAY;
};

/** A small, steady random: the same seed always walks the same path. */
export const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * A walk: up to `most` links planted at least six months ago and not tended
 * since, one from this day in an earlier year first when there is one, never
 * two in a row from flowers alike. A new `seed` wanders somewhere else.
 */
export const pickWalk = <P extends Plant>(plants: readonly P[], now: number, seed: number, flowerOf: (plant: P) => Flower | null, most = 7): P[] => {
  const random = seeded(seed * 7919 + 17);
  const old = plants.filter((plant) => !plant.dead && now - plant.planted > 182 * DAY && now - plant.tended > 150 * DAY);
  const pool = old.map((plant) => ({ plant, at: random() })).sort((a, b) => a.at - b.at).map(({ plant }) => plant);
  const walk: P[] = [];
  const today = pool.find((plant) => onThisDay(plant.planted, now));
  if (today) walk.push(today);
  while (walk.length < most) {
    const last = walk.length ? flowerOf(walk[walk.length - 1]) : null;
    const next = pool.find((plant) => !walk.includes(plant) && flowerOf(plant) !== last) ?? pool.find((plant) => !walk.includes(plant));
    if (!next) break;
    walk.push(next);
  }
  return walk;
};

/* ---------- Growth rings ---------- */

export interface Ring {
  key: number;
  season: Season;
  year: number;
  count: number;
  /** Shares of the season by flower, largest first; null is what sits in no bed. */
  parts: { flower: Flower | null; count: number }[];
  /** The flower most of the season went to. */
  lead: Flower | null;
}

/** One ring a season, newest first, each made of the flowers planted in it. */
export const growthRings = (plants: readonly { planted: number; flower: Flower | null }[]): Ring[] => {
  const seasons = new Map<number, { at: SeasonKey; flowers: Map<Flower | null, number> }>();
  for (const { planted, flower } of plants) {
    const at = seasonOf(planted);
    const entry = seasons.get(at.key) ?? { at, flowers: new Map() };
    entry.flowers.set(flower, (entry.flowers.get(flower) ?? 0) + 1);
    seasons.set(at.key, entry);
  }
  return [...seasons.values()]
    .sort((a, b) => b.at.key - a.at.key)
    .map(({ at, flowers }) => {
      const parts = [...flowers].map(([flower, count]) => ({ flower, count })).sort((a, b) => b.count - a.count);
      return { ...at, count: parts.reduce((sum, part) => sum + part.count, 0), parts, lead: parts.find((part) => part.flower)?.flower ?? null };
    });
};
