import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LOGO_MARKS } from './index';

const dir = fileURLToPath(new URL('.', import.meta.url));

describe('logo-grok marks', () => {
  it('ships three hand-authored SVGs, one per concept', () => {
    const svgs = readdirSync(dir).filter((name) => name.endsWith('.svg')).sort();
    expect(svgs).toEqual(['hum.svg', 'mix.svg', 'stride.svg']);
    expect(LOGO_MARKS.map((mark) => mark.id)).toEqual(['stride', 'hum', 'mix']);
    expect(LOGO_MARKS.map((mark) => mark.weight)).toEqual(['18%', '17%', '14%']);
    expect(LOGO_MARKS.map((mark) => mark.terminals)).toEqual(['flat cut', 'rounded', 'flat cut']);
  });

  it('keeps each mark a single-colour thick-line drawing on a 64 grid', () => {
    const stroke = { 'stride.svg': '9', 'hum.svg': '9', 'mix.svg': '8' } as const;
    for (const [name, width] of Object.entries(stroke)) {
      const svg = readFileSync(new URL(name, import.meta.url), 'utf8');
      expect(svg, name).toContain('viewBox="0 0 64 64"');
      expect(svg, name).toContain('stroke="currentColor"');
      expect(svg, name).toContain(`stroke-width="${width}"`);
      expect(svg, name).not.toMatch(/gradient|url\(|<image|fill="#[0-9a-fA-F]/);
      const catalog = LOGO_MARKS.find((mark) => mark.svg === svg);
      expect(catalog?.svg).toBe(svg);
    }
  });
});
