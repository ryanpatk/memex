// WCAG 2 contrast ratios for the explorations' colour tokens.
//
//   node design/explorations/contrast.mjs          # prints every pair, exits 1 if one is under its floor
//
// Reads design/explorations/<direction>/tokens.css (light, then the dark block),
// resolves var() references, and checks each pairing the skins really use:
// text 4.5:1, large text and the edge or glyph of a control 3:1. The figures in
// the token files' comments and in each RATIONALE.md come from here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DIRECTIONS = ['swiss', 'index', 'signal', 'round-2', 'round-3', 'round-4'];
/** The ink the skins put on a label strip filled with a deck's colour (src/lab/skins/base.css). */
const STRIP_INK = '#15181d';
const DECKS = ['coral', 'cyan', 'gold', 'blue', 'violet', 'green', 'orange', 'pink'];

const blocks = (css, direction) => {
  const read = (selector) => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) return {};
    const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
    const out = {};
    for (const match of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--x-[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[match[1]] = match[2].trim();
    return out;
  };
  const light = read(`html[data-lab='${direction}']`);
  const dark = { ...light, ...read(`html[data-lab='${direction}'][data-theme='dark']`) };
  if (direction !== 'round-3') return { light, dark };
  const calm = read("html[data-lab='round-3'][data-dial='calm']");
  return {
    'Lively light': light, 'Lively dark': dark,
    'Calm light': { ...light, ...calm },
    'Calm dark': { ...dark, ...calm, ...read("html[data-lab='round-3'][data-theme='dark'][data-dial='calm']") },
  };
};

const resolve = (tokens, name, depth = 0) => {
  const value = tokens[name];
  if (!value || depth > 8) return null;
  const ref = /^var\((--x-[a-z0-9-]+)\)$/.exec(value);
  if (ref) return resolve(tokens, ref[1], depth + 1);
  return /^#[0-9a-f]{6}$/i.test(value) ? value : null;
};

const luminance = (hex) => {
  const channel = (i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};
/** A see-through colour (#rrggbbaa) laid over a solid one: what the eye gets. Round 4's neutral controls are tints of the ink. */
const over = (top, bottom) => {
  const alpha = parseInt(top.slice(7, 9), 16) / 255;
  const mix = (i) => Math.round(parseInt(top.slice(i, i + 2), 16) * alpha + parseInt(bottom.slice(i, i + 2), 16) * (1 - alpha));
  return '#' + [1, 3, 5].map((i) => mix(i).toString(16).padStart(2, '0')).join('');
};

export const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** [what, foreground token or hex, background token or hex, floor] */
const PAIRS = [
  ['ink on paper', '--x-ink', '--x-paper', 4.5],
  ['ink on page', '--x-ink', '--x-bg', 4.5],
  ['ink on well', '--x-ink', '--x-well', 4.5],
  ['secondary text on paper', '--x-ink-2', '--x-paper', 4.5],
  ['secondary text on page', '--x-ink-2', '--x-bg', 4.5],
  ['secondary text on well', '--x-ink-2', '--x-well', 4.5],
  ['faintest text on paper', '--x-ink-3', '--x-paper', 4.5],
  ['faintest text on page', '--x-ink-3', '--x-bg', 4.5],
  ['control edge on paper', '--x-line-strong', '--x-paper', 3],
  ['control edge on page', '--x-line-strong', '--x-bg', 3],
  ['accent text on paper', '--x-accent-ink', '--x-paper', 4.5],
  ['accent text on page', '--x-accent-ink', '--x-bg', 4.5],
  ['accent text on selected fill', '--x-accent-ink', '--x-sel-bg', 4.5],
  ['ink on selected fill', '--x-ink', '--x-sel-bg', 4.5],
  ['glyph on the + button', '--x-on-accent', '--x-accent', 3],
  ['+ button against the page', '--x-accent', '--x-bg', 3],
  ['label on primary button', '--x-on-pri', '--x-pri', 4.5],
  ['focus ring on paper', '--x-ring', '--x-paper', 3],
  ['focus ring on page', '--x-ring', '--x-bg', 3],
  ['ok text on paper', '--x-ok', '--x-paper', 4.5],
  ['warning text on paper', '--x-warn', '--x-paper', 4.5],
  ['error text on paper', '--x-err', '--x-paper', 4.5],
  ['error text on its fill', '--x-err', '--x-err-bg', 4.5],
  ['glyph on gold', '--x-on-gold', '--x-gold', 3],
  // The Pinned button is told from the page by its fill or, where the fill is too light, by its edge
  ['Pinned edge against the page', '--x-gold-edge', '--x-bg', 3, '--x-gold'],
];

let failures = 0;
for (const direction of DIRECTIONS) {
  const css = readFileSync(join(here, direction, 'tokens.css'), 'utf8');
  const themes = blocks(css, direction);
  for (const theme of Object.keys(themes)) {
    const tokens = themes[theme];
    const hex = (ref) => (ref.startsWith('#') ? ref : resolve(tokens, ref));
    console.log(`\n${direction} · ${theme}`);
    const rows = [...PAIRS];
    // Swiss and Index show a deck's colour as a small square on the page (3:1 as a
    // graphic); Signal fills the strip with it and sets dark ink on top (4.5:1);
    // Round 2 checks both: full-strength fills (Cozy & deck tiles) and markers (Compact & Dense),
    // plus its raw HTML hyperlink tokens (--x-link, --x-link-visited).
    if (direction.startsWith('round-')) {
      rows.push(['hyperlink on paper', '--x-link', '--x-paper', 4.5]);
      rows.push(['visited link on paper', '--x-link-visited', '--x-paper', 4.5]);
    }
    if (direction === 'round-4') {
      // Round 4 has no ledge or outline to lean on: every state of every control is checked as a fill and its label.
      // The gold key is told by its pin and its word (checked below at 4.5:1), not by an edge, so that row goes.
      const edge = rows.findIndex(([what]) => what === 'Pinned edge against the page');
      if (edge >= 0) rows.splice(edge, 1);
      for (const deck of DECKS) {
        rows.push([`strip ink on ${deck}`, '--x-strip-ink', `--x-deck-${deck}`, 4.5]);
      }
      for (const surface of ['well', 'note']) {
        for (const ink of ['ink', 'ink-2', 'ink-3']) rows.push([`${ink} on ${surface}`, `--x-${ink}`, `--x-${surface}`, 4.5]);
        rows.push([`focus on ${surface}`, '--x-ring', `--x-${surface}`, 3]);
      }
      rows.push(['control edge on well', '--x-line-strong', '--x-well', 3]);
      for (const step of ['hover', 'press']) {
        rows.push([`glyph on the + button, ${step}`, '--x-on-accent', `--x-accent-${step}`, 3]);
        rows.push([`label on primary button, ${step}`, '--x-on-pri', `--x-pri-${step}`, 4.5]);
        rows.push([`label on gold, ${step}`, '--x-on-gold', `--x-gold-${step}`, 4.5]);
      }
      rows.push(['label on gold', '--x-on-gold', '--x-gold', 4.5]);
      rows.push(['label on the Pinned chip', '--x-on-gold-soft', '--x-gold-soft', 4.5]);
      rows.push(['primary button against paper', '--x-pri', '--x-paper', 3]);
      rows.push(['primary button against the page', '--x-pri', '--x-bg', 3]);
      // Soft, quiet and segmented controls: the ink on each tint, on each surface a control can sit on
      for (const surface of ['bg', 'paper', 'note']) {
        const name = surface === 'bg' ? 'the page' : surface;
        for (const [n, state] of [['1', 'at rest'], ['2', 'under the pointer'], ['3', 'pressed']]) {
          rows.push([`ink on tint ${n} over ${name} (${state})`, '--x-ink', over(tokens[`--x-tint-${n}`], hex(`--x-${surface}`)), 4.5]);
        }
        rows.push([`secondary ink on tint 1 over ${name}`, '--x-ink-2', over(tokens['--x-tint-1'], hex(`--x-${surface}`)), 4.5]);
        rows.push([`secondary ink on tint 2 over ${name}`, '--x-ink-2', over(tokens['--x-tint-2'], hex(`--x-${surface}`)), 4.5]);
      }
      rows.push(['ink on the chosen segment', '--x-ink', '--x-thumb', 4.5]);
      // A toggle that is on (Builder) wears the same paper thumb, with the accent ink
      rows.push(['accent ink on a toggle that is on', '--x-accent-ink', '--x-thumb', 4.5]);
      // The page you are on, in the top bar: ink on tint 2 over the page is checked above
      rows.push(['switch, off, against paper', '--x-line-strong', '--x-paper', 3]);
      rows.push(['switch knob on the off track', '#ffffff', '--x-line-strong', 3]);
      rows.push(['switch knob on the on track', '#ffffff', '--x-pri', 3]);
      rows.push(['words on the toast', '--x-on-toast', '--x-toast', 4.5]);
      rows.push(['Undo on the toast', '--x-toast-action', '--x-toast', 4.5]);
      rows.push(['status badge on paper', '--x-ink-2', over(tokens['--x-tint-1'], hex('--x-paper')), 4.5]);
      rows.push(['error mark on the toast', '--x-toast-warn', '--x-toast', 3]);
      rows.push(['input placeholder on well', '--x-ink-3', '--x-well', 4.5]);
      rows.push(['menu tick on paper', '--x-accent-ink', '--x-paper', 3]);
    } else if (direction === 'round-3') {
      for (const deck of DECKS) rows.push([`strip ink on ${deck}`, '--x-strip-ink', `--x-deck-${deck}`, 4.5]);
      for (const surface of ['well', 'note']) {
        for (const ink of ['ink', 'ink-2', 'ink-3']) rows.push([`${ink} on ${surface}`, `--x-${ink}`, `--x-${surface}`, 4.5]);
      }
      rows.push(['label on gold', '--x-on-gold', '--x-gold', 4.5]);
      rows.push(['focus on well', '--x-ring', '--x-well', 3]);
      rows.push(['control edge on well', '--x-line-strong', '--x-well', 3]);
      rows.push(['input placeholder', '--x-ink-3', '--x-well', 4.5]);
    } else if (direction === 'round-2') {
      for (const deck of DECKS) {
        rows.push([`strip ink on ${deck}`, STRIP_INK, `--x-deck-${deck}`, 4.5]);
        rows.push([`${deck} marker on paper`, `--x-marker-${deck}`, '--x-paper', 3]);
      }
    } else {
      for (const deck of DECKS) {
        rows.push(direction === 'signal' ? [`strip ink on ${deck}`, STRIP_INK, `--x-deck-${deck}`, 4.5] : [`${deck} marker on paper`, `--x-deck-${deck}`, '--x-paper', 3]);
      }
    }
    for (const [what, fg, bg, floor, alt] of rows) {
      let a = hex(fg);
      const b = hex(bg);
      if (!a || !b) {
        failures += 1;
        console.log(`  ${what.padEnd(40)} (missing or unresolved colour)`);
        continue;
      }
      // `alt` is a second colour doing the same job: the better of the two counts
      if (alt && hex(alt) && ratio(hex(alt), b) > ratio(a, b)) a = hex(alt);
      const r = ratio(a, b);
      const ok = r >= floor;
      if (!ok) failures += 1;
      console.log(`  ${what.padEnd(40)} ${r.toFixed(1).padStart(5)}:1  floor ${floor}  ${ok ? '' : 'UNDER'}  ${a} on ${b}`);
    }
  }
}
if (failures) {
  console.log(`\n${failures} pairing(s) under the floor`);
  process.exit(1);
}
console.log('\nevery pairing meets its floor');
