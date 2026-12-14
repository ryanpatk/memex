import {
  CANVAS_COLOR_STORAGE_KEY,
  DEFAULT_CANVAS_COLOR_ID,
  MC_COLORS_DARK,
  MC_COLORS_LIGHT,
  buildCanvasGradient,
  buildThemeSurfaceColors,
  getCanvasColorOption,
  getCanvasGradientStops,
  isCanvasColorId,
  oklchToHex,
  type CanvasColorId,
  type ThemeSurfaceColors,
} from '@memex/core';
import { updateThemeColorMeta, updateThemedFavicon } from './favicon';

/* Applies the canvas swatch to the page; the colour maths lives in @memex/core (tokens/color.ts). */

export function isDarkTheme(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

export function getStoredCanvasColorId(): CanvasColorId {
  const saved = localStorage.getItem(CANVAS_COLOR_STORAGE_KEY);
  if (saved && isCanvasColorId(saved)) {
    return saved;
  }
  return DEFAULT_CANVAS_COLOR_ID;
}

/**
 * The swatch drives Pastel Sky's accent roles: color-1 (primary fill), its
 * label color, and a text-safe ink for accent text on neutral surfaces.
 * Neutrals, surfaces, and everything else stay on the theme's values.
 */
function applyThemeSurfaceColors(surfaces: ThemeSurfaceColors): void {
  const root = document.documentElement.style;

  root.setProperty('--color-1', surfaces.activeBg);
  root.setProperty('--cte-accent-text', surfaces.activeFg);
  root.setProperty('--color-1-ink', surfaces.prominentText);
}

/**
 * Round 4 canvas background hex for a chosen hue, calibrated to the same
 * lightness as default periwinkle (#e8effd light / #10182b dark) so every
 * ink and control pairing stays above WCAG AA contrast floors in both themes.
 */
export function resolvePocketCanvasHex(colorId: CanvasColorId, dark: boolean): string {
  if (colorId === DEFAULT_CANVAS_COLOR_ID) {
    return dark ? MC_COLORS_DARK.bg : MC_COLORS_LIGHT.bg;
  }
  const option = getCanvasColorOption(colorId);
  const spec = dark
    ? `oklch(0.205 0.034 ${option.shadowHue})`
    : `oklch(0.948 0.032 ${option.shadowHue})`;
  return oklchToHex(spec) ?? (dark ? MC_COLORS_DARK.bg : MC_COLORS_LIGHT.bg);
}

export function applyCanvasColor(colorId: CanvasColorId): void {
  const option = getCanvasColorOption(colorId);
  const dark = isDarkTheme();
  const baseColor = dark ? option.dark : option.light;
  const surfaces = buildThemeSurfaceColors(baseColor, dark, option.source);
  const root = document.documentElement.style;
  const pocketBg = resolvePocketCanvasHex(colorId, dark);

  root.setProperty('--bookmark-experiment-bg', buildCanvasGradient(baseColor, dark));
  root.setProperty('--bookmark-canvas-base', baseColor);
  if (colorId === DEFAULT_CANVAS_COLOR_ID) {
    root.removeProperty('--mc-canvas-tint');
  } else {
    root.setProperty('--mc-canvas-tint', pocketBg);
  }
  applyThemeSurfaceColors(surfaces);

  const stops = getCanvasGradientStops(baseColor, dark);
  updateThemedFavicon(stops.top, stops.base, dark);
  updateThemeColorMeta(pocketBg);
}

let themeObserver: MutationObserver | null = null;

export function initCanvasColor(): void {
  applyCanvasColor(getStoredCanvasColorId());

  // Neutrals and fills differ per theme; re-derive whenever data-theme flips
  if (typeof MutationObserver !== 'undefined' && !themeObserver) {
    themeObserver = new MutationObserver(() => {
      applyCanvasColor(getStoredCanvasColorId());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }
}

export function persistCanvasColor(colorId: CanvasColorId): void {
  localStorage.setItem(CANVAS_COLOR_STORAGE_KEY, colorId);
}
