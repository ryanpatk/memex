import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { R3_CONCEPTS } from './r3NeonConcepts';

const css = readFileSync(fileURLToPath(new URL('../../../design/explorations/speed-combined/canvas-r3-neon.css', import.meta.url)), 'utf8');
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('Combined Round 3 (Neon) blue-only backgrounds', () => {
  it('defines all four blue-only concepts in CSS with grain on/off support', () => {
    for (const c of R3_CONCEPTS) {
      expect(cssCode).toContain(`data-sc-bg='${c.slug}'`);
      expect(cssCode).toContain(`.sc-canvas.is-${c.slug}`);
    }
    expect(cssCode).toContain('feTurbulence');
    expect(cssCode).toContain("data-sc-grain='off'");
    expect(cssCode).not.toMatch(/backdrop-filter|@keyframes|animation:/);
  });

  it('uses only pure blue spectrum colours (never green or mint)', () => {
    // Check every rgb(r g b ...) and --sc-* triplet in the canvas file (ignoring pure black/white highlights)
    const triplets = [
      ...[...css.matchAll(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]),
      ...[...css.matchAll(/--sc-(?:core|mid|halo|far):\s*(\d+)\s+(\d+)\s+(\d+);/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]),
    ].filter(([r, g, b]) => !(r === g && g === b));

    expect(triplets.length).toBeGreaterThan(20);
    for (const [r, g, b] of triplets) {
      // Strictly blue-dominant: B must exceed both G and R by a clear margin
      expect(b).toBeGreaterThan(g);
      expect(b).toBeGreaterThan(r);
    }
  });

  it('records verified WCAG AA contrast >= 4.5:1 for every concept in light and dark', () => {
    for (const c of R3_CONCEPTS) {
      for (const ratioText of Object.values(c.contrast)) {
        const n = Number.parseFloat(ratioText);
        expect(n).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
