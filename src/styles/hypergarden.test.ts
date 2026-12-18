import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolvePath(process.cwd(), 'src/styles/cards/hypergarden.css'), 'utf8');

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const clean = hex.trim();
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(clean.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('\n}', start));
};

const vars = (text: string) =>
  Object.fromEntries([...text.matchAll(/--hg-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const resolve = (map: Record<string, string>, key: string): string => {
  let value = map[key] ?? '';
  let guard = 0;
  while (value.startsWith('var(--hg-') && guard < 6) {
    const next = value.slice('var(--hg-'.length, -1);
    value = map[next] ?? value;
    guard += 1;
  }
  return value;
};

describe('Hypergarden visual tokens & E-Ink motion invariants', () => {
  const light = vars(block('html:root'));
  const dark = { ...light, ...vars(block("html:root[data-theme='dark']")) };

  it('maintains WCAG AA+ contrast in light mode', () => {
    const bg = resolve(light, 'bg');
    const surface = resolve(light, 'surface');
    const ink = resolve(light, 'ink');
    const ink2 = resolve(light, 'ink-2');
    const ink3 = resolve(light, 'ink-3');
    const blue = resolve(light, 'blue');
    const blueInk = resolve(light, 'blue-ink');
    const onBlue = resolve(light, 'on-blue');

    expect(contrast(ink, surface)).toBeGreaterThanOrEqual(7);
    expect(contrast(ink2, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink3, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(blueInk, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(onBlue, blue)).toBeGreaterThanOrEqual(4.5);
  });

  it('maintains WCAG AA+ contrast in dark mode without pure #000', () => {
    const bg = resolve(dark, 'bg');
    const surface = resolve(dark, 'surface');
    const ink = resolve(dark, 'ink');
    const ink2 = resolve(dark, 'ink-2');
    const ink3 = resolve(dark, 'ink-3');
    const blue = resolve(dark, 'blue');
    const blueInk = resolve(dark, 'blue-ink');
    const onBlue = resolve(dark, 'on-blue');

    expect(bg.toLowerCase()).not.toBe('#000000');
    expect(surface.toLowerCase()).not.toBe('#000000');
    expect(contrast(ink, surface)).toBeGreaterThanOrEqual(7);
    expect(contrast(ink2, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink3, bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(blueInk, surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(onBlue, blue)).toBeGreaterThanOrEqual(4.5);
  });

  it('enforces nested Terminal-Grade radii (4 -> 3 -> 2 -> 1) and shared card edge', () => {
    expect(light['r-out']).toBe('4px');
    expect(light['r-ctl']).toBe('3px');
    expect(light['r-in']).toBe('2px');
    expect(light['r-dot']).toBe('1px');
    expect(light['card-edge']).toContain('--hg-hair');
  });

  it('strictly honors prefers-reduced-motion for E-Ink refresh animations', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('animation: none !important');
    expect(css).toContain('filter: none !important');
  });
});
