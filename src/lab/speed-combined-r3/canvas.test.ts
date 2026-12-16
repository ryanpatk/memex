import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../../../design/explorations/speed-combined-r3-grok/canvas.css', import.meta.url)), 'utf8');

describe('round-3 blue canvases', () => {
  it('defines four blue-only concepts and a grain switch', () => {
    for (const slug of ['ramp', 'points', 'horizon', 'beam']) {
      expect(css).toContain(`[data-r3-bg='${slug}']`);
      expect(css).toContain(`[data-theme='dark'][data-r3-bg='${slug}']`);
    }
    expect(css).toContain('feTurbulence');
    expect(css).toContain("[data-r3-grain='off']");
  });

  it('has no green in it', () => {
    const greens = ['09d08b', '56f99a', '2fbf71', '0b6b43', '#0f0', 'rgb(9 208 139)', 'rgb(86 249 154)'];
    for (const green of greens) expect(css.toLowerCase()).not.toContain(green);
  });
});
