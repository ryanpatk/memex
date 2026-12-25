import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOTAL, createGarden, flowerOf } from './data';
import { DAY, HOUR, growthRings, onThisDay, patinaOf, petalsOpen, pickWalk, seasonOf, stageOf } from './life';
import { DARK_PETALS, LIGHT_PETALS, type PetalPalette } from './petalFluid';
import { BEDS, FLOWERS, HUES } from './petals';

const css = readFileSync(new URL('./garden.css', import.meta.url), 'utf8');
const tokens = readFileSync(new URL('../../styles/hypergarden/tokens.css', import.meta.url), 'utf8');

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((c, i) => c + (b[i] - c) * t) as unknown as Rgb;

/** Each value a custom property is given in a sheet: light first, then dark. */
const values = (sheet: string, name: string) => [...sheet.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'g'))].map((m) => m[1]);

/** The canvas under any three washes, each from bare to its thickest: the shader's own sum (petalFluid.ts). */
const washed = ({ paper, inks, lay, cap }: PetalPalette): Rgb[] => {
  const amounts = [0, 0.35, 0.7, 1.1];
  const out: Rgb[] = [];
  inks.forEach((_, i) => inks.forEach((__, j) => inks.forEach((___, k) => {
    for (const a of amounts) for (const b of amounts) for (const c of amounts) {
      const laid = [[i, a * lay[i]], [j, b * lay[j]], [k, c * lay[k]]] as const;
      const sum = laid.reduce((all, [, s]) => all + s, 0);
      if (!sum) continue;
      const pigment = [0, 1, 2].map((channel) => laid.reduce((all, [ink, s]) => all + rgb(inks[ink])[channel] * s, 0) / sum) as unknown as Rgb;
      out.push(mix(rgb(paper), pigment, cap * (1 - Math.exp(-1.25 * sum))));
    }
  })));
  return out;
};

const THEMES = [
  { theme: 'light', at: 0, canvas: values(css, '--sc-bg')[0], card: values(css, '--sc-surface')[0], petals: LIGHT_PETALS },
  { theme: 'dark', at: 1, canvas: values(css, '--sc-bg')[1], card: values(css, '--sc-surface')[1], petals: DARK_PETALS },
] as const;

describe('petal palette', () => {
  it('is the same in garden.css and petals.ts', () => {
    for (const flower of FLOWERS) {
      expect(values(css, `--gd-${flower}`)).toEqual([HUES[flower].light, HUES[flower].dark]);
      expect(values(css, `--gd-${flower}-ink`)).toEqual([HUES[flower].lightInk, HUES[flower].darkInk]);
    }
  });

  it.each(THEMES)('keeps words in a hue at AA, on canvas, card and chip ($theme)', ({ theme, canvas, card }) => {
    const share = theme === 'light' ? 0.12 : 0.16;
    for (const flower of FLOWERS) {
      const ink = rgb(theme === 'light' ? HUES[flower].lightInk : HUES[flower].darkInk);
      const fill = rgb(theme === 'light' ? HUES[flower].light : HUES[flower].dark);
      for (const ground of [rgb(canvas), rgb(card), mix(rgb(card), fill, share)]) expect(contrast(ink, ground), flower).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(THEMES)('keeps every word on bare canvas at AA, over any mix of washes ($theme)', ({ at, canvas, petals }) => {
    expect(petals.paper).toBe(canvas);
    // The quietest two inks and the signal; the main ink is stronger than all three
    const inks = ['--sc-ink-2', '--sc-ink-3', '--sc-blue-ink'].map((name) => [name, (values(css, name)[at] ?? values(tokens, name)[at])] as const);
    for (const [name, ink] of inks) {
      expect(ink, name).toBeTruthy();
      for (const ground of washed(petals)) expect(contrast(rgb(ink), ground), `${name} on rgb(${ground.map(Math.round).join()})`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('never sets two neighbouring beds in the same flower', () => {
    expect(BEDS).toHaveLength(19);
    BEDS.slice(1).forEach((bed, i) => expect(bed.flower, bed.name).not.toBe(BEDS[i].flower));
  });
});

const now = new Date(2026, 5, 15, 12).getTime();

describe('how a link ages', () => {
  it('is fresh for 48 hours, then settles', () => {
    expect([1 * HOUR, 47.9 * HOUR, 48 * HOUR, 40 * DAY, 200 * DAY].map(stageOf)).toEqual(['fresh', 'fresh', 'open', 'settling', 'dormant']);
    expect(petalsOpen(HOUR, 8)).toBe(8);
    expect(petalsOpen(119 * DAY, 8)).toBe(1);
    expect(petalsOpen(121 * DAY, 8)).toBe(0);
    expect([patinaOf(HOUR), patinaOf(300 * DAY)]).toEqual([0, 4]);
  });

  it('names a winter for the December it opens in', () => {
    expect(seasonOf(new Date(2026, 11, 25).getTime())).toMatchObject({ season: 'Winter', year: 2026 });
    expect(seasonOf(new Date(2026, 1, 3).getTime())).toMatchObject({ season: 'Winter', year: 2025 });
    expect(seasonOf(new Date(2026, 2, 1).getTime())).toMatchObject({ season: 'Spring', year: 2026 });
  });
});

describe('forgotten corners', () => {
  const garden = createGarden(now);

  it('picks seven, all over six months old, this day first', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      const walk = pickWalk(garden, now, seed, flowerOf);
      expect(walk).toHaveLength(7);
      expect(new Set(walk.map((one) => one.id)).size).toBe(7);
      expect(walk.every((one) => !one.dead && now - one.planted > 182 * DAY)).toBe(true);
      expect(onThisDay(walk[0].planted, now)).toBe(true);
    }
  });

  it('wanders somewhere else on a new seed, and back on the old one', () => {
    const ids = (seed: number) => pickWalk(garden, now, seed, flowerOf).map((one) => one.id);
    expect(ids(1)).not.toEqual(ids(2));
    expect(ids(1)).toEqual(ids(1));
  });
});

describe('the made-up garden', () => {
  const garden = createGarden(now);

  it('is whole, newest first, and links nowhere real', () => {
    expect(garden).toHaveLength(TOTAL);
    expect(garden.every((one, i) => i === 0 || garden[i - 1].planted >= one.planted)).toBe(true);
    expect(garden.every((one) => new URL(one.url).hostname.endsWith('.example'))).toBe(true);
  });

  it('puts every link in one growth ring, and more than sage leads a season', () => {
    const rings = growthRings(garden.map((one) => ({ planted: one.planted, flower: flowerOf(one) })));
    expect(rings.reduce((sum, ring) => sum + ring.count, 0)).toBe(TOTAL);
    expect(new Set(rings.map((ring) => ring.lead)).size).toBeGreaterThan(2);
  });
});
