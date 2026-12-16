import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

const luminance = (hex: string) => {
  const channel = (index: number) => {
    const v = parseInt(hex.slice(index, index + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};

// Test the actual palette, with the dark overrides layered on light. Glass
// composites, gradients and inherited states still need a rendered check.
describe.each(['light', 'dark'])('Glass and Light · %s', (mode) => {
  const source = mode === 'light' ? css.split("[data-theme='dark']")[0] : css;
  const values = Object.fromEntries([...source.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]));
  const color = (key: string): string => {
    const ref = /^var\(--([\w-]+)\)$/.exec(values[key]);
    return ref ? color(ref[1]) : values[key];
  };
  const check = (ink: string, surface: string, minimum = 4.5) => {
    const [a, b] = [ink, surface].map((key) => luminance(color(key)));
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${ink} on ${surface}`).toBeGreaterThanOrEqual(minimum);
  };

  it('keeps text readable through press and selection', () => {
    for (const fill of ['mc-pri', 'mc-pri-hover', 'mc-pri-press', 'mc-err']) check('g-on', fill);
    check('mc-pri-ink', 'mc-sel-bg');
    check('mc-on-toast', 'mc-toast');
    check('mc-toast-action', 'mc-toast');
  });

  it('keeps captions, links, feedback and focus distinct from resting surfaces', () => {
    for (const surface of ['mc-paper', 'mc-bg', 'mc-notep', 'mc-well']) {
      for (const ink of ['mc-ink', 'mc-mut', 'mc-faint', 'mc-link', 'mc-ok', 'mc-warn', 'mc-err']) check(ink, surface);
      check('mc-ring', surface, 3);
    }
  });
});
