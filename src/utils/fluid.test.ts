import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, contrast } from '../styles/hypergarden/tokens';
import { DARK_PALETTE, FRAGMENT, LIGHT_PALETTE, MOST_STEP, POOLS, SHAPE, TONES, bayer8, calm, cellAt, cellDevicePixels, fieldAt, pulse, settled, step, takeScroll, tone, type Ink } from './fluid';

const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
/** A fully inked cell over the paper */
const inked = ({ rgb, alpha }: Ink, paper: string) => hex(channels(paper).map((v, i) => v * (1 - alpha) + rgb[i] * alpha));
const run = (m: ReturnType<typeof calm>, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    each?.();
    step(m, 1 / 60);
  }
};

describe('the dither screen', () => {
  it('has each of the 64 thresholds once in every 8×8 block', () => {
    for (const [x0, y0] of [[0, 0], [8, 16], [123, 77]]) {
      const cells = Array.from({ length: 64 }, (_, i) => bayer8(x0 + (i % 8), y0 + Math.floor(i / 8)));
      expect(cells.map((v) => Math.round(v * 64)).sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => i));
    }
  });

  it('prints more tones where the field is stronger, from none to full', () => {
    const share = (value: number) => Array.from({ length: 64 }, (_, i) => tone(value, bayer8(i % 8, i >> 3))).reduce((a, b) => a + b, 0) / (64 * TONES);
    const shares = [0, 0.2, 0.4, 0.6, 0.8, 1].map(share);
    expect(shares[0]).toBe(0);
    expect(shares[shares.length - 1]).toBe(1);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
  });

  it('is a whole number of screen pixels, about two CSS pixels', () => {
    for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
      expect(Number.isInteger(cellDevicePixels(ratio))).toBe(true);
      expect(cellDevicePixels(ratio) / ratio).toBeGreaterThanOrEqual(1.6);
      expect(cellDevicePixels(ratio) / ratio).toBeLessThanOrEqual(2.4);
    }
  });
});

describe('the field', () => {
  it('stays between bare paper and the cap, never a flat fill, at any energy', () => {
    for (const energy of [0, 0.5, 1]) {
      const m = { ...calm(), time: 37, energy, velocity: 0.4, flow: 1.3 };
      for (let v = 0; v <= 1; v += 0.05) {
        for (let u = 0; u <= 1; u += 0.05) {
          for (const ink of fieldAt(u, v, 1.6, m)) {
            expect(ink).toBeGreaterThanOrEqual(0);
            expect(ink).toBeLessThanOrEqual(SHAPE.cap);
          }
        }
      }
    }
  });

  it('leaves bare paper somewhere and has light somewhere, light and dark', () => {
    const m = { ...calm(), time: 40 };
    const blue: number[] = [];
    for (let v = 0; v <= 1; v += 0.04) for (let u = 0; u <= 1; u += 0.04) blue.push(fieldAt(u, v, 1.6, m)[0]);
    expect(Math.min(...blue)).toBe(0);
    expect(Math.max(...blue)).toBeGreaterThan(0.5);
  });

  it('flows: a scrolled field is not the same field', () => {
    const still = { ...calm(), time: 40 };
    const moved = { ...still, flow: 0.3 };
    let differ = 0;
    for (let v = 0; v <= 1; v += 0.1) for (let u = 0; u <= 1; u += 0.1) differ += Math.abs(fieldAt(u, v, 1.6, still)[0] - fieldAt(u, v, 1.6, moved)[0]);
    expect(differ).toBeGreaterThan(1);
  });

  it('repeats down the page every screen with no seam, so it can flow for ever', () => {
    const at = (flow: number) => fieldAt(0.7, 0.4, 1.6, { ...calm(), time: 12, flow });
    // The pools repeat; the noise that warps them doesn't, so compare the pools alone: no warp at the same place a screen apart
    const near = Math.abs(at(0.999)[0] - at(1.001)[0]);
    expect(near).toBeLessThan(0.05);
  });

  it('the shader carries every pool and the same shape', () => {
    for (const pool of POOLS) expect(FRAGMENT).toContain(`${pool.x}`);
    expect(FRAGMENT).toContain(`${SHAPE.cap}`);
    expect(FRAGMENT).toContain('bayer8(cell)');
  });

  it('draws a cell as the shader does: no ink, or one ink at a half or full tone', () => {
    for (const palette of [LIGHT_PALETTE, DARK_PALETTE]) {
      const alphas = new Set<number>();
      for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) alphas.add(Math.round(cellAt(x, y, 64, 40, { ...calm(), time: 40 }, palette)[3]));
      const allowed = [0, palette.blue.alpha / 2, palette.blue.alpha, palette.second.alpha / 2, palette.second.alpha].map((a) => Math.round(a * 255));
      for (const a of alphas) expect(allowed).toContain(a);
    }
  });
});

describe('contrast at the worst cell', () => {
  it('keeps what is written on bare canvas at WCAG AA on a fully inked cell, light and dark', () => {
    for (const [theme, palette] of [[LIGHT, LIGHT_PALETTE], [DARK, DARK_PALETTE]] as const) {
      expect(palette.paper).toBe(theme.bg);
      for (const ink of [palette.blue, palette.second]) {
        for (const text of [theme.ink, theme.ink2, theme.blueInk]) expect([theme.name, text, contrast(text, inked(ink, theme.bg)) >= 4.5]).toEqual([theme.name, text, true]);
      }
    }
  });
});

describe('the motion', () => {
  it('follows a scroll on a spring that settles without overshoot', () => {
    const m = calm();
    takeScroll(m, 900, 900);
    let most = 0;
    run(m, 8, () => (most = Math.max(most, m.flow)));
    expect(m.flow).toBeCloseTo(m.target, 3);
    expect(most).toBeLessThanOrEqual(m.target + 1e-6);
    expect(settled(m)).toBe(true);
  });

  it('swells while scrolling and calms after, and a leap never flings it', () => {
    const m = calm();
    let peak = 0;
    run(m, 0.5, () => {
      takeScroll(m, 40, 900);
      peak = Math.max(peak, m.energy);
    });
    expect(peak).toBeGreaterThan(0.4);
    run(m, 6);
    expect(m.energy).toBeLessThan(0.02);
    const leap = calm();
    takeScroll(leap, 200000, 900);
    expect(leap.target).toBeLessThanOrEqual(MOST_STEP * 0.25);
  });

  it('a pulse swells it and lets go; it never goes past full', () => {
    const m = calm();
    pulse(m, 0.8);
    pulse(m, 0.8);
    let peak = 0;
    run(m, 0.5, () => (peak = Math.max(peak, m.energy)));
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(1);
    run(m, 6);
    expect(m.energy).toBeLessThan(0.02);
  });

  it('feels the pointer slowly', () => {
    const m = calm();
    m.pointerX = 1;
    run(m, 0.5);
    expect(m.px).toBeLessThan(0.65);
    run(m, 10);
    expect(m.px).toBeGreaterThan(0.95);
  });
});
