#!/usr/bin/env node
/* eslint-env node */
/*
 * Writes src/lab/skins/flatten.css: every literal radius, shadow, focus
 * outline, font size and font weight in the app's stylesheets, restated in
 * terms of the exploration tokens (--x-*, design/explorations/<direction>/
 * tokens.css) and scoped to html[data-lab-skin], so the three directions can
 * re-dress the whole kit by changing tokens. Nothing in src/styles is edited.
 *
 *   node design/explorations/flatten.mjs
 *
 * What it does to a value:
 *   border-radius  4–10px → --x-r-1, 12–18px → --x-r-2, 20px and up → --x-r-3,
 *                  999px → --x-r-pill; 0, 2–3px and 50% are left alone
 *   box-shadow     molded-plastic lips and lit edges, hover glows: dropped;
 *                  a 2–3px ring in a line colour → a --x-bw border; a ring in
 *                  a state colour → --x-ring-w; hairlines and knock-outs kept
 *   outline        Npx solid <ring> → --x-ring-w, offset → --x-ring-off
 *   font, font-size, font-weight → the --x-t-* steps and --x-w-* weights
 *
 * This list is also the answer to “what would an implementation touch”:
 * each line below is a literal that should become a token.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postcss from 'postcss';

const root = new URL('../../', import.meta.url).pathname;
const files = [
  'src/index.css',
  'src/styles/components.css',
  'src/styles/stream.css',
  'src/styles/library.css',
  ...readdirSync(join(root, 'src/styles')).filter((f) => f.endsWith('.css') && !['components.css', 'stream.css', 'library.css'].includes(f)).map((f) => `src/styles/${f}`),
  ...readdirSync(join(root, 'src/styles/cards')).filter((f) => f.endsWith('.css') && f !== 'tokens.css' && f !== 'kitpage.css').map((f) => `src/styles/cards/${f}`),
];

/** Splits on top-level commas (not the ones inside brackets). */
const split = (value, sep = ',') => {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === sep && depth === 0) {
      parts.push(value.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(value.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
};

const radius = (value) =>
  split(value, ' ')
    .map((part) => {
      const px = /^(\d+(?:\.\d+)?)px$/.exec(part);
      if (!px) return part;
      const n = Number(px[1]);
      if (n >= 999) return 'var(--x-r-pill)';
      if (n >= 20) return 'var(--x-r-3)';
      if (n >= 12) return 'var(--x-r-2)';
      if (n >= 4) return 'var(--x-r-1)';
      return part;
    })
    .join(' ');

const LINE = /--mc-(line|well|mut|faint)\b|--border|--line/;
const shadow = (value) => {
  if (value === 'none' || !/\d/.test(value)) return value;
  const kept = [];
  for (const layer of split(value)) {
    if (/^var\(--mc-(bevel|shade|lit|sh1|sh2|sh3)\)$/.test(layer)) {
      kept.push(layer); // tokens: each direction decides (most are “none”)
      continue;
    }
    const inset = /\binset\b/.test(layer);
    const body = layer.replace(/\binset\b/, '').trim();
    const ring = /^0 0 0 (\d+)px (.+)$/.exec(body);
    if (ring) {
      const [, width, colour] = ring;
      if (/--mc-bg\b|--mc-paper\b/.test(colour)) kept.push(layer); // a knock-out around a badge
      else if (LINE.test(colour)) kept.push(`0 0 0 var(--x-bw) ${/--mc-well\b/.test(colour) ? 'var(--x-line)' : colour}${inset ? ' inset' : ''}`);
      else kept.push(`0 0 0 ${Number(width) >= 2 ? 'var(--x-ring-w)' : `${width}px`} ${colour}${inset ? ' inset' : ''}`);
      continue;
    }
    // A hairline between rows stays; lips, lit edges and glows go
    if (inset && /^0 -?1px 0 /.test(body) && LINE.test(body)) kept.push(layer);
  }
  return kept.length ? kept.join(', ') : 'none';
};

const SIZE = [
  [64, 'display'],
  [44, 'h1'],
  [30, 'h2'],
  [24, 'h3'],
  [19, 'lg'],
  [17, 'md'],
  [15, 'body'],
  [13, 'sm'],
];
const size = (px) => {
  const n = Number(px);
  if (n <= 12) return `${px}px`;
  const step = SIZE.find(([min]) => n >= min) ?? SIZE[SIZE.length - 1];
  return `var(--x-t-${step[1]})`;
};
const weight = (w) => (['500', '600', '700', '800', '900'].includes(w) ? `var(--x-w-${w})` : w);
const fontSize = (value) => value.replace(/^(\d+(?:\.\d+)?)px$/, (_, px) => size(px));
const font = (value) => {
  // weight size[/line-height] family
  const m = /^(?:(\d{3})\s+)?(\d+(?:\.\d+)?)px(\s*\/\s*[^\s]+)?\s+(.+)$/.exec(value);
  if (!m) {
    const viaVar = /^(\d{3})\s+(var\(--mc-t-[a-z0-9-]+\).*)$/.exec(value);
    return viaVar ? `${weight(viaVar[1])} ${viaVar[2]}` : value;
  }
  const [, w, px, lh = '', family] = m;
  return `${w ? `${weight(w)} ` : ''}${size(px)}${lh.replace(/\s+/g, '')} ${family}`;
};
const outline = (value) => value.replace(/^(\d+)px solid /, (all, px) => (Number(px) >= 2 ? 'var(--x-ring-w) solid ' : all));
const offset = (value) => value.replace(/^(-?)(\d+)px$/, (all, sign, px) => (Number(px) >= 2 ? `calc(${sign}1 * var(--x-ring-off))`.replace('calc(1 * ', 'calc(').replace(/^calc\(var\((.+)\)\)$/, 'var($1)') : all));

const TRANSFORM = { 'border-radius': radius, 'box-shadow': shadow, 'font-size': fontSize, font, 'font-weight': weight, outline, 'outline-offset': offset };
for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) TRANSFORM[`border-${corner}-radius`] = radius;

const scope = (selector) =>
  split(selector)
    .map((one) => (/^(html|:root)/.test(one) ? one.replace(/^(html|:root)/, '$1[data-lab-skin]') : `html[data-lab-skin] ${one}`))
    .join(',\n');

let rules = 0;
const walk = (container, out) => {
  container.each((node) => {
    if (node.type === 'atrule') {
      if (!['media', 'supports', 'starting-style'].includes(node.name)) return;
      const copy = postcss.atRule({ name: node.name, params: node.params });
      walk(node, copy);
      if (copy.nodes?.length) out.append(copy);
      return;
    }
    if (node.type !== 'rule') return;
    const decls = [];
    node.each((decl) => {
      if (decl.type !== 'decl' || !(decl.prop in TRANSFORM)) return;
      const next = TRANSFORM[decl.prop](decl.value.replace(/\s+/g, ' ').trim());
      if (next !== decl.value.replace(/\s+/g, ' ').trim()) decls.push(postcss.decl({ prop: decl.prop, value: next, important: decl.important }));
    });
    if (!decls.length) return;
    const rule = postcss.rule({ selector: scope(node.selector) });
    decls.forEach((decl) => rule.append(decl));
    out.append(rule);
    rules += 1;
  });
};

let css = `/*\n * GENERATED by design/explorations/flatten.mjs: do not edit by hand.\n * The app's literal radii, shadows, focus outlines, font sizes and weights,\n * restated in the exploration tokens (--x-*). Scoped to html[data-lab-skin],\n * which only the design lab sets (src/lab/boot.ts, dev with made-up data).\n */\n`;
for (const file of files) {
  const out = postcss.root();
  walk(postcss.parse(readFileSync(join(root, file), 'utf8')), out);
  if (out.nodes.length) css += `\n/* ---- ${file} ---- */\n${out.toString()}\n`;
}
writeFileSync(join(root, 'src/lab/skins/flatten.css'), css);
console.log(`src/lab/skins/flatten.css: ${rules} rules from ${files.length} files`);
