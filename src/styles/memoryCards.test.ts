import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MC_COLORS_DARK,
  MC_COLORS_LIGHT,
  MC_MOTION,
  MC_RADIUS,
  MC_SIZE,
  MC_SPACE,
  MC_SPACE_COLORS,
  MC_TYPE,
  type MemoryCardsColors,
} from '@memex/core';
import css from './cards/tokens.css?raw';

const round4Css = readFileSync(resolve(process.cwd(), 'design/explorations/round-4/tokens.css'), 'utf8');

/*
 * @memex/core's Memory Cards constants are a copy of cards/tokens.css for
 * clients that can't read CSS variables (the Expo app). Change a token in the
 * CSS and this fails until tokens/memoryCards.ts matches.
 */

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('\n}', start));
};
const vars = (text: string) =>
  Object.fromEntries([...text.matchAll(/--mc-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

const light = vars(block('html:root'));
const dark = { ...light, ...vars(block("html:root[data-theme='dark']")) };
const px = (v: string) => Number(v.replace(/px$/, ''));

const COLOR_VARS: Record<keyof Omit<MemoryCardsColors, 'noteTint'>, string> = {
  ink: 'ink',
  muted: 'mut',
  faint: 'faint',
  line: 'line',
  lineStrong: 'line-strong',
  bg: 'bg-base',
  paper: 'paper',
  well: 'well',
  notePaper: 'notep',
  primary: 'pri',
  primaryHover: 'pri-hover',
  primaryPress: 'pri-press',
  primaryInk: 'pri-ink',
  accent: 'accent',
  accentHover: 'accent-hover',
  accentPress: 'accent-press',
  gold: 'gold',
  goldHover: 'gold-hover',
  goldPress: 'gold-press',
  onGold: 'on-gold',
  goldSoft: 'gold-soft',
  onGoldSoft: 'on-gold-soft',
  link: 'link',
  linkVisited: 'link-visited',
  ring: 'ring',
  selBg: 'sel-bg',
  ok: 'ok',
  warn: 'warn',
  error: 'err',
  errorBg: 'err-bg',
  toast: 'toast',
  onToast: 'on-toast',
  toastAction: 'toast-action',
  toastWarn: 'toast-warn',
  agent: 'agent',
  agentBg: 'agent-bg',
  onColor: 'on-c',
};

describe('Memory Cards tokens match cards/tokens.css', () => {
  it.each(['light', 'dark'] as const)('%s colours', (mode) => {
    const source = mode === 'light' ? light : dark;
    const colors = mode === 'light' ? MC_COLORS_LIGHT : MC_COLORS_DARK;
    for (const [key, name] of Object.entries(COLOR_VARS)) {
      expect(source[name]?.toLowerCase(), `${mode} ${key}`).toBe(colors[key as keyof typeof COLOR_VARS].toLowerCase());
    }
    expect(source.tint).toBe(`${colors.noteTint}%`);
  });

  it('type scale', () => {
    expect(px(light['t-hero'])).toBe(MC_TYPE.hero);
    expect(px(light['t-hero-m'])).toBe(MC_TYPE.heroPhone);
    expect(px(light['t-h1'])).toBe(MC_TYPE.h1);
    expect(px(light['t-h2'])).toBe(MC_TYPE.h2);
    expect(px(light['t-h3'])).toBe(MC_TYPE.h3);
    expect(px(light['t-body'])).toBe(MC_TYPE.body);
    expect(px(light['t-lab'])).toBe(MC_TYPE.label);
  });

  it('spacing, radii, sizes and motion', () => {
    MC_SPACE.forEach((value, index) => expect(px(light[`s${index + 1}`])).toBe(value));
    expect(px(light['r-chip'])).toBe(MC_RADIUS.chip);
    expect(px(light['r-pic'])).toBe(MC_RADIUS.picture);
    expect(px(light['r-card'])).toBe(MC_RADIUS.card);
    expect(px(light['r-sheet'])).toBe(MC_RADIUS.sheet);
    expect(px(light.hit)).toBe(MC_SIZE.hit);
    expect(px(light.ctl)).toBe(MC_SIZE.control);
    expect(px(light['ctl-sm'])).toBe(MC_SIZE.controlSmall);
    expect(px(light['label-h'])).toBe(MC_SIZE.label);
    expect(light['m-press']).toBe(`${MC_MOTION.press}ms`);
    expect(light['m-base']).toBe(`${MC_MOTION.base}ms`);
    expect(light['m-write']).toBe(`${MC_MOTION.write}ms`);
  });

  it('space colours', () => {
    const names = ['coral', 'cyan', 'gold', 'blue', 'vio', 'green', 'orange', 'pink'];
    MC_SPACE_COLORS.forEach((color, index) => expect(light[names[index]]).toBe(color.value));
  });

  it('nothing smaller than the label size', () => {
    expect(Math.min(...Object.values(MC_TYPE))).toBe(MC_TYPE.label);
  });

  it('stays in sync with Round 4 exploration tokens', () => {
    const xVars = (selector: string) => {
      const start = round4Css.indexOf(`${selector} {`);
      expect(start, selector).toBeGreaterThan(-1);
      const body = round4Css.slice(start, round4Css.indexOf('\n}', start));
      return Object.fromEntries([...body.matchAll(/--x-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().toLowerCase()]));
    };
    const r4Light = xVars("html[data-lab='round-4']");
    const r4Dark = { ...r4Light, ...xVars("html[data-lab='round-4'][data-theme='dark']") };
    const pairs: [keyof MemoryCardsColors, string][] = [
      ['bg', 'bg'],
      ['paper', 'paper'],
      ['well', 'well'],
      ['notePaper', 'note'],
      ['ink', 'ink'],
      ['muted', 'ink-2'],
      ['faint', 'ink-3'],
      ['line', 'line'],
      ['lineStrong', 'line-strong'],
      ['primary', 'pri'],
      ['accent', 'accent'],
      ['gold', 'gold'],
      ['onGold', 'on-gold'],
      ['link', 'link'],
      ['linkVisited', 'link-visited'],
      ['onColor', 'strip-ink'],
    ];
    for (const [mcKey, xKey] of pairs) {
      expect(MC_COLORS_LIGHT[mcKey].toString().toLowerCase(), `light ${mcKey}`).toBe(r4Light[xKey]);
      expect(MC_COLORS_DARK[mcKey].toString().toLowerCase(), `dark ${mcKey}`).toBe(r4Dark[xKey]);
    }
  });
});
