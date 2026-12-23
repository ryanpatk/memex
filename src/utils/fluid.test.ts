import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, contrast } from '../styles/hypergarden/tokens';
import { DARK_PALETTE, FRAGMENT, LIGHT_PALETTE, MOST_STEP, PARALLAX, POOLS, SHAPE, WARPS, calm, canvasScale, colorAt, fieldAt, mixInks, pulse, settled, step, takeScroll, type Motion, type Palette } from './fluid';

const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
/** What the eye sees: the light over the paper */
const over = (blue: number, second: number, p: Palette) => {
  const [r, g, b, a] = mixInks(blue, second, p);
  return hex(channels(p.paper).map((v, i) => [r, g, b][i] * 255 + v * (1 - a)));
};
const run = (m: Motion, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    each?.();
    step(m, 1 / 60);
  }
};
const grid = (fn: (u: number, v: number) => void, n = 24) => {
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) fn(i / n, j / n);
};

describe('the field', () => {
  it('is drawn at half the screen’s resolution, never more than a pixel per CSS pixel', () => {
    for (const ratio of [1, 1.25, 1.5, 2, 2.625, 3]) {
      expect(canvasScale(ratio)).toBeGreaterThanOrEqual(0.5);
      expect(canvasScale(ratio)).toBeLessThanOrEqual(1);
    }
    expect(canvasScale(2)).toBe(1);
    expect(canvasScale(1)).toBe(0.5);
  });

  it('stays between bare paper and full strength at any energy', () => {
    for (const energy of [0, 0.5, 1]) {
      const m = { ...calm(), time: 37, energy, velocity: 0.8, flow: 1.3, surge: 0.4, surgeAmp: 1, wakeX: 1.5, wakeY: -1 };
      grid((u, v) => {
        for (const ink of fieldAt(u, v, 1.6, m)) {
          expect(ink).toBeGreaterThanOrEqual(0);
          expect(ink).toBeLessThanOrEqual(1);
        }
      });
    }
  });

  it('leaves bare paper somewhere and gathers into strong light somewhere', () => {
    const blue: number[] = [];
    const second: number[] = [];
    grid((u, v) => {
      const [b, s] = fieldAt(u, v, 1.6, { ...calm(), time: 40 });
      blue.push(b);
      second.push(s);
    });
    expect(Math.min(...blue)).toBeLessThan(0.02);
    expect(Math.max(...blue)).toBeGreaterThan(0.6);
    expect(Math.max(...second)).toBeGreaterThan(0.5);
  });

  it('is smooth: no grain, no screen, neighbouring points nearly agree', () => {
    const m = { ...calm(), time: 40, energy: 1, velocity: 1 };
    let most = 0;
    grid((u, v) => {
      const a = fieldAt(u, v, 1.6, m);
      const b = fieldAt(u + 1 / 720, v, 1.6, m);
      const c = fieldAt(u, v + 1 / 450, 1.6, m);
      most = Math.max(most, Math.abs(a[0] - b[0]), Math.abs(a[0] - c[0]), Math.abs(a[1] - b[1]), Math.abs(a[1] - c[1]));
    }, 40);
    // Even fully stirred, a ramp from paper to full light takes twenty canvas pixels or more
    expect(most).toBeLessThan(0.05);
  });

  it('is alive at rest: a few seconds on, the light has moved, but never jumps between frames', () => {
    const m = calm();
    run(m, 30);
    const before: number[] = [];
    grid((u, v) => before.push(...fieldAt(u, v, 1.6, m)));
    const frame: number[] = [];
    step(m, 1 / 30);
    grid((u, v) => frame.push(...fieldAt(u, v, 1.6, m)));
    run(m, 3);
    const after: number[] = [];
    grid((u, v) => after.push(...fieldAt(u, v, 1.6, m)));
    const mean = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;
    const most = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
    expect(mean(before, after)).toBeGreaterThan(0.02);
    expect(most(before, frame)).toBeLessThan(0.03);
  });

  it('flows with the page: a scrolled field is not the same field', () => {
    const still = { ...calm(), time: 40 };
    let differ = 0;
    grid((u, v) => (differ += Math.abs(fieldAt(u, v, 1.6, still)[0] - fieldAt(u, v, 1.6, { ...still, flow: 0.3 })[0])), 10);
    expect(differ).toBeGreaterThan(3);
  });

  it('repeats every screen down the page, warp and all, so it can flow for ever with no seam', () => {
    grid((u, v) => {
      const a = fieldAt(u, v, 1.6, { ...calm(), time: 12, flow: 0.37 });
      const b = fieldAt(u, v, 1.6, { ...calm(), time: 12, flow: 7.37 });
      expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBeLessThan(1e-6);
    }, 8);
    const seam = Math.abs(fieldAt(0.7, 0.4, 1.6, { ...calm(), time: 12, flow: 0.9999 })[0] - fieldAt(0.7, 0.4, 1.6, { ...calm(), time: 12, flow: 1.0001 })[0]);
    expect(seam).toBeLessThan(0.01);
  });

  it('the shader carries every pool and current, and no screen', () => {
    for (const pool of POOLS) expect(FRAGMENT).toContain(`${pool.x}`);
    for (const warp of WARPS) expect(FRAGMENT).toContain(`${warp[0]}`);
    expect(FRAGMENT).not.toMatch(/bayer|floor\(/i);
    expect(FRAGMENT).toContain('/ 255.0');
  });

  it('the still frame is the shader’s colour: none on bare paper, at most each ink’s strength', () => {
    for (const p of [LIGHT_PALETTE, DARK_PALETTE]) {
      expect(mixInks(0, 0, p)[3]).toBe(0);
      grid((u, v) => {
        const [, , , a] = colorAt(u, v, 1.6, { ...calm(), time: 40 }, p);
        expect(a).toBeLessThanOrEqual(p.blue.alpha + p.second.alpha + 1e-9);
      }, 10);
    }
  });
});

describe('the colours', () => {
  const hueOf = ([r, g, b]: readonly number[]) => {
    const [x, y, z] = [r / 255, g / 255, b / 255];
    const max = Math.max(x, y, z);
    const d = max - Math.min(x, y, z);
    if (!d) return null;
    const h = (max === x ? ((y - z) / d) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4) * 60;
    return h < 0 ? h + 360 : h;
  };
  it('light is white and blue only: nothing warm', () => {
    for (const ink of [LIGHT_PALETTE.blue, LIGHT_PALETTE.second]) {
      for (const rgb of [ink.from, ink.to]) {
        const h = hueOf(rgb);
        expect(h === null || (h >= 200 && h <= 240)).toBe(true);
      }
    }
  });
  it('dark is purple: no blue', () => {
    for (const ink of [DARK_PALETTE.blue, DARK_PALETTE.second]) for (const rgb of [ink.from, ink.to]) expect(hueOf(rgb)).toBeGreaterThanOrEqual(265);
  });
});

describe('contrast where the light is strongest', () => {
  it('keeps what is written on bare canvas at WCAG AA over any mix of the two inks, light and dark', () => {
    for (const [theme, p] of [[LIGHT, LIGHT_PALETTE], [DARK, DARK_PALETTE]] as const) {
      expect(p.paper).toBe(theme.bg);
      for (let b = 0; b <= 1; b += 0.1) {
        for (let s = 0; s <= 1; s += 0.1) {
          // The second ink gives way under the blue, as fieldAt does
          const ground = over(b, s * (1 - SHAPE.giveWay * b), p);
          for (const text of [theme.ink, theme.ink2, theme.blueInk]) expect([theme.name, text, ground, contrast(text, ground) >= 4.5]).toEqual([theme.name, text, ground, true]);
        }
      }
    }
  });
});

describe('the motion', () => {
  it('follows a scroll on a spring that settles without overshoot', () => {
    const m = calm();
    takeScroll(m, 900, 900);
    let most = 0;
    run(m, 10, () => (most = Math.max(most, m.flow)));
    expect(m.flow).toBeCloseTo(m.target, 3);
    expect(most).toBeLessThanOrEqual(m.target + 1e-6);
    expect(settled(m)).toBe(true);
  });

  it('stirs while scrolling, turns faster, coasts back to calm, and a leap never flings it', () => {
    const m = calm();
    let peak = 0;
    const clock = m.time;
    run(m, 0.5, () => {
      takeScroll(m, 40, 900);
      peak = Math.max(peak, m.energy);
    });
    expect(peak).toBeGreaterThan(0.5);
    expect(m.time - clock).toBeGreaterThan(0.6); // half a second of real time, so the clock ran faster
    run(m, 8);
    expect(m.energy).toBeLessThan(0.02);
    const leap = calm();
    takeScroll(leap, 200000, 900);
    expect(leap.target).toBeLessThanOrEqual(MOST_STEP * PARALLAX);
  });

  it('a pulse stirs it and sends a wave down the page, then lets go; never past full', () => {
    const m = calm();
    pulse(m, 0.8);
    pulse(m, 0.8);
    let peak = 0;
    const fronts: number[] = [];
    run(m, 0.6, () => {
      peak = Math.max(peak, m.energy);
      fronts.push(m.surge);
    });
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(1);
    expect(fronts).toEqual([...fronts].sort((a, b) => a - b));
    run(m, 8);
    expect(m.energy).toBeLessThan(0.02);
    expect(settled(m)).toBe(true);
  });

  it('leans toward the pointer slowly, and its movement leaves a wake that fades', () => {
    const m = calm();
    m.pointerX = 1;
    run(m, 0.5);
    expect(m.px).toBeLessThan(0.65);
    expect(m.wakeX).toBeGreaterThan(0.1);
    run(m, 12);
    expect(m.px).toBeGreaterThan(0.95);
    expect(Math.abs(m.wakeX)).toBeLessThan(0.01);
  });
});
