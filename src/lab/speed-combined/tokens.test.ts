import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DARK, LIGHT, NEUTRALS, contrast, type Theme } from './tokens';

const css = readFileSync(fileURLToPath(new URL('../../../design/explorations/speed-combined/tokens.css', import.meta.url)), 'utf8');
const split = css.indexOf("[data-theme='dark'] {");
const blocks = { Light: css.slice(0, split), Dark: css.slice(split) };

/** A token's hex in one theme, following `var(--sc-…)`; what dark doesn't restate, it takes from light. */
const value = (theme: Theme['name'], name: string): string => {
  const find = (block: string) => new RegExp(`${name}: ([^;]+);`).exec(block)?.[1].trim();
  const raw = (theme === 'Dark' ? find(blocks.Dark) : undefined) ?? find(blocks.Light);
  if (!raw) throw new Error(`no ${name}`);
  const alias = /^var\((--[a-z0-9-]+)\)$/.exec(raw)?.[1];
  return alias ? value(theme, alias) : raw;
};

const NAMES: Record<Exclude<keyof Theme, 'name'>, string> = {
  bg: '--sc-bg',
  surface: '--sc-surface',
  ink: '--sc-ink',
  ink2: '--sc-ink-2',
  ink3: '--sc-ink-3',
  blue: '--sc-blue',
  blueHover: '--sc-blue-hover',
  bluePress: '--sc-blue-press',
  blueInk: '--sc-blue-ink',
  blueTint: '--sc-blue-tint',
  blueLine: '--sc-blue-line',
  ambient: '--sc-ambient',
  ok: '--mc-ok',
  warn: '--mc-warn',
  err: '--mc-err',
};

describe('Combined tokens', () => {
  it('matches tokens.css', () => {
    for (const [step, hex] of NEUTRALS) expect([step, value('Light', `--sc-n-${step}`)]).toEqual([step, hex]);
    for (const theme of [LIGHT, DARK]) {
      for (const [key, name] of Object.entries(NAMES)) expect([theme.name, name, value(theme.name, name)]).toEqual([theme.name, name, theme[key as keyof typeof NAMES]]);
    }
  });

  it('keeps every text pair at WCAG AA, and edges that carry meaning at 3:1', () => {
    for (const t of [LIGHT, DARK]) {
      for (const ground of [t.bg, t.surface, t.ambient]) {
        for (const ink of [t.ink, t.ink2, t.ink3, t.blueInk, t.ok, t.warn, t.err]) expect([t.name, ink, ground, contrast(ink, ground) >= 4.5]).toEqual([t.name, ink, ground, true]);
        expect(contrast(t.blueLine, ground)).toBeGreaterThanOrEqual(3);
      }
      for (const ink of [t.ink3, t.blueInk]) expect(contrast(ink, value(t.name, '--sc-well'))).toBeGreaterThanOrEqual(4.5);
      for (const ink of [t.ink, t.ink3, t.blueInk]) expect(contrast(ink, t.blueTint)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(value(t.name, '--mc-toast-action'), value(t.name, '--mc-toast'))).toBeGreaterThanOrEqual(4.5);
      for (const fill of [t.blue, t.blueHover, t.bluePress]) expect(contrast('#ffffff', fill)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('has four corners, and the save key takes the widest', () => {
    const corners = [...css.matchAll(/--sc-r-([a-z]+): (\d+)px;/g)].map(([, name, px]) => [name, Number(px)]);
    expect(Object.fromEntries(corners)).toEqual({ out: 4, ctl: 3, in: 2, dot: 1 });
    const skin = readFileSync(fileURLToPath(new URL('./skin.css', import.meta.url)), 'utf8');
    expect(skin).toMatch(/& \.mc-plus,\s+& \.mc-ev-field \.mc-plus \{\s+border-radius: var\(--sc-r-out\);/);
    // No corner is written by hand: a token, or square
    const loose = [...skin.matchAll(/(?:radius|-r): ([^;]+);/g)].map(([, v]) => v).filter((v) => !/^(0|inherit|var\(--(sc-r|mc-r)-[a-z]+\))$/.test(v));
    expect(loose).toEqual([]);
  });
});
