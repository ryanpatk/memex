import { describe, expect, it } from 'vitest';
import {
  CANVAS_COLOR_OPTIONS,
  DEFAULT_CANVAS_COLOR_ID,
  MC_COLORS_DARK,
  MC_COLORS_LIGHT,
} from '@memex/core';
import { resolvePocketCanvasHex } from './canvasColor';

const luminance = (hex: string) => {
  const ch = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('resolvePocketCanvasHex', () => {
  it('returns default Round 4 periwinkle for the default canvas colour id', () => {
    expect(resolvePocketCanvasHex(DEFAULT_CANVAS_COLOR_ID, false)).toBe('#e8effd');
    expect(resolvePocketCanvasHex(DEFAULT_CANVAS_COLOR_ID, true)).toBe('#10182b');
  });

  it('produces distinct tinted backgrounds for every hue and meets WCAG contrast in both themes', () => {
    const lightHexes = new Set<string>();
    const darkHexes = new Set<string>();
    for (const option of CANVAS_COLOR_OPTIONS) {
      const light = resolvePocketCanvasHex(option.id, false);
      const dark = resolvePocketCanvasHex(option.id, true);
      expect(light).toMatch(/^#[0-9a-f]{6}$/);
      expect(dark).toMatch(/^#[0-9a-f]{6}$/);
      lightHexes.add(light);
      darkHexes.add(dark);

      expect(contrast(MC_COLORS_LIGHT.ink, light), `${option.id} light ink`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_LIGHT.muted, light), `${option.id} light muted`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_LIGHT.faint, light), `${option.id} light faint`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_LIGHT.primaryInk, light), `${option.id} light primaryInk`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_LIGHT.accent, light), `${option.id} light accent`).toBeGreaterThanOrEqual(3);
      expect(contrast(MC_COLORS_LIGHT.lineStrong, light), `${option.id} light lineStrong`).toBeGreaterThanOrEqual(3);

      expect(contrast(MC_COLORS_DARK.ink, dark), `${option.id} dark ink`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_DARK.muted, dark), `${option.id} dark muted`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_DARK.faint, dark), `${option.id} dark faint`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_DARK.primaryInk, dark), `${option.id} dark primaryInk`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(MC_COLORS_DARK.accent, dark), `${option.id} dark accent`).toBeGreaterThanOrEqual(3);
      expect(contrast(MC_COLORS_DARK.lineStrong, dark), `${option.id} dark lineStrong`).toBeGreaterThanOrEqual(3);
    }
    expect(lightHexes.size).toBe(CANVAS_COLOR_OPTIONS.length);
    expect(darkHexes.size).toBe(CANVAS_COLOR_OPTIONS.length);
  });
});
