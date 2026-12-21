import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, contrast } from '../styles/hypergarden/tokens';
import { DARK_PLATES, DITHER_LAYERS, LIGHT_PLATES, SCREEN, ditherLayers, ditherPixel, type Plate } from './dither';

const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
/** The colour of one inked pixel over the paper */
const inked = ({ ink, alpha }: Plate, paper: string) => hex(channels(paper).map((v, i) => v * (1 - alpha) + ink[i] * alpha));
const share = (layer: Uint8ClampedArray, width: number, x0: number, y0: number, size: number) => {
  let n = 0;
  for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) n += layer[(y * width + x) * 4 + 3] ? 1 : 0;
  return n / size ** 2;
};
const even = (a: number): Plate => ({ ink: [1, 2, 3], alpha: 0.2, rest: [{ x: 0.5, y: 0.5, rx: 1e6, ry: 1e6, a }], breaths: [] });

describe('the dither screen', () => {
  it('has every threshold once', () => {
    expect([...SCREEN].sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => (i + 0.5) / 64));
  });

  it('inks more pixels where the light is stronger, never more than half', () => {
    const shares = [0, 0.1, 0.2, 0.3, 0.4, 1].map((a) => share(ditherLayers(64, 64, [even(a)])[0], 64, 0, 0, 64));
    expect(shares[0]).toBe(0);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(new Set(shares).size).toBe(shares.length);
    expect(shares[shares.length - 1]).toBe(0.5);
  });

  it('prints one flat ink or nothing: no shade between', () => {
    for (const plates of [LIGHT_PLATES, DARK_PLATES]) {
      const colors = new Set(ditherLayers(320, 200, plates).flatMap((layer) => [...new Uint32Array(layer.buffer)]));
      expect(colors.size).toBe(plates.length + 1);
    }
  });

  it('puts a pixel on one layer only, so a breath never darkens one', () => {
    const layers = ditherLayers(320, 200, LIGHT_PLATES);
    expect(layers).toHaveLength(DITHER_LAYERS);
    for (let i = 3; i < layers[0].length; i += 4) expect(layers.filter((layer) => layer[i]).length).toBeLessThanOrEqual(1);
  });

  it('is strongest off the top right corner and leaves bare paper in every size of window', () => {
    for (const [width, height] of [[375, 812], [1440, 900], [2560, 1080]]) {
      const [rest] = ditherLayers(width, height, DARK_PLATES);
      expect(share(rest, width, width - 32, 0, 32)).toBeGreaterThan(0.4);
      expect(share(rest, width, Math.round(width * 0.4), Math.round(height * 0.55), 32)).toBeLessThan(0.05);
    }
  });

  it('keeps what is written on bare canvas at WCAG AA on a fully inked pixel', () => {
    for (const [theme, plates] of [[LIGHT, LIGHT_PLATES], [DARK, DARK_PLATES]] as const) {
      for (const plate of plates) for (const ink of [theme.ink, theme.ink2, theme.blueInk]) expect([theme.name, ink, contrast(ink, inked(plate, theme.bg)) >= 4.5]).toEqual([theme.name, ink, true]);
    }
  });

  it('is a whole number of screen pixels at any zoom, about one CSS pixel', () => {
    expect([1, 2, 3].map(ditherPixel)).toEqual([1, 1, 1]);
    for (const ratio of [0.5, 0.67, 1.25, 1.5, 2.2, 2.625]) {
      expect(ditherPixel(ratio) * ratio).toBeCloseTo(Math.max(1, Math.round(ratio)), 10);
      expect(ditherPixel(ratio)).toBeLessThanOrEqual(2);
    }
  });
});
