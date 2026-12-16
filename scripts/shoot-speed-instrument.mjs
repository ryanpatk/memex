#!/usr/bin/env node
/* eslint-env node */
/*
 * Screenshots of the "Instrument Panel" speed exploration in headless Chrome
 * (design/explorations/speed-instrument/README.md). Made-up data only.
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5471
 *   node scripts/shoot-speed-instrument.mjs <out dir> [--lab=speed-instrument|speed-combined|current] [--before=current|speed-instrument] [--only=<part of a name>] [--base=http://localhost:5471]
 *
 * Each run uses a throwaway Chrome profile. `compare-*` shots put
 * `--before` (today's look unless told otherwise) beside the direction in one
 * picture. The Combined direction: --lab=speed-combined --before=speed-instrument;
 * add --set=options for its backgrounds, grain, + treatments and character only.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const out = process.argv.slice(2).find((a) => !a.startsWith('--'));
if (!out) {
  console.error('Usage: node scripts/shoot-speed-instrument.mjs <out dir> [--lab=…] [--only=…] [--base=…]');
  process.exit(1);
}
const base = flags.base ?? 'http://localhost:5471';
const lab = flags.lab ?? 'speed-instrument';
const onlyOptions = flags.set === 'options';
const beforeLab = flags.before ?? 'current';
const NAMES = { current: 'Current (Pocket Cards)', 'speed-instrument': 'Instrument Panel', 'speed-combined': 'Combined' };
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHARE = `/d/mxd_${'lab0'.repeat(10)}lab`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const PHONE = { w: 390, h: 844, scale: 2, mobile: true };
const DESK = { w: 1440, h: 900, scale: 2, mobile: false };
/** Steps run in the page once it has settled, one after another. */
const SCREENS = [
  ['phone-everything-cozy', PHONE, '/everything?view=grid&density=cozy'],
  ['phone-everything-compact', PHONE, '/everything?view=grid&density=compact'],
  ['phone-timeline', PHONE, '/everything?view=timeline&density=cozy'],
  ['phone-decks', PHONE, '/decks'],
  ['phone-deck', PHONE, '/decks/dk-pins'],
  ['phone-builder', PHONE, '/everything?view=grid&density=compact&build=dk-pins'],
  ['phone-card-detail', PHONE, '/everything?view=grid&density=cozy&link=ln-4'],
  ['phone-share', PHONE, SHARE],
  ['desktop-everything-builder', DESK, '/everything?view=grid&density=compact&build=dk-pins'],
  ['desktop-everything-cozy', DESK, '/everything?view=grid&density=cozy'],
  ['desktop-list-dense', DESK, '/everything?view=list&density=dense'],
  ['desktop-timeline', DESK, '/everything?view=timeline&density=cozy'],
  ['desktop-decks', DESK, '/decks'],
  ['desktop-card-detail', DESK, '/everything?view=grid&density=compact&link=ln-4'],
  ['desktop-pinned', DESK, '/everything?view=grid&density=compact', [`document.querySelector('.mc-pins-btn')?.click()`]],
  ['desktop-share', DESK, SHARE],
];

const profile = mkdtempSync(join(tmpdir(), 'memex-speed-'));
const port = 9850 + Math.floor(Math.random() * 100);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let page;
for (let i = 0; i < 100 && !page; i++) {
  try {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  } catch {
    /* starting */
  }
  await sleep(150);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id) pending.get(msg.id)?.(msg);
  if (msg.method === 'Runtime.exceptionThrown') console.error('page error:', msg.params.exceptionDetails?.exception?.description?.slice(0, 300));
});
const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, (msg) => { if (msg.error) console.error(method, msg.error.message); resolve(msg.result); }); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
await send('Page.enable');
await send('Runtime.enable');
// The dev-only data switch is a tool, not part of the design
await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#memex-data-switch{display:none!important}'; document.head.append(s); });` });

const screen = async (size, url, { steps = [], point, full = false, pick, wait = 1600 } = {}) => {
  await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: size.scale, mobile: size.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: size.mobile });
  await send('Page.navigate', { url: 'about:blank' });
  // Each screen starts fresh: the app remembers an open deck builder
  await send('Storage.clearDataForOrigin', { origin: new URL(base).origin, storageTypes: 'local_storage' });
  await send('Page.navigate', { url });
  await sleep(wait);
  await run('document.fonts.ready.then(() => true)');
  for (const step of steps) {
    await run(step);
    await sleep(900);
  }
  // The pointer rests out of the way unless a shot is about hover
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point?.x ?? 1, y: point?.y ?? 1 });
  if (point) await sleep(400);
  if (point?.then) await run(point.then);
  let clip;
  if (full) {
    const height = await run('Math.ceil(document.querySelector("[data-shoot]")?.getBoundingClientRect().height ?? document.documentElement.scrollHeight)');
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height, deviceScaleFactor: size.scale, mobile: size.mobile });
    await sleep(flags.set === 'options' ? 12000 : 1200);
    clip = { x: 0, y: 0, width: size.w, height, scale: 1 };
  }
  if (pick) clip = { ...(await run(`(() => { const b = document.querySelector(${JSON.stringify(pick)}).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()`)), scale: 1 };
  let shot;
  // The very first capture can lose a race with Chrome's start
  for (let i = 0; i < 4 && !shot?.data; i++) {
    if (i) await sleep(400);
    shot = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  }
  return Buffer.from(shot.data, 'base64');
};
const wanted = (name) => (!onlyOptions || /^(bg|grain|plus|char)-/.test(name)) && (!flags.only || flags.only.split(',').some((part) => name.includes(part)));
const address = (path, theme, look = lab) => `${base}${path}${path.includes('?') ? '&' : '?'}lab=${look}&theme=${theme}`;
const keep = (name, png) => { writeFileSync(join(out, `${name}.png`), png); console.log(`${name}.png`); };

for (const theme of ['light', 'dark']) {
  for (const [name, size, path, steps] of SCREENS) {
    const file = `${name}-${theme}`;
    if (wanted(file)) keep(file, await screen(size, address(path, theme), { steps }));
  }
  if (lab !== 'current') {
    for (const part of ['tokens', 'components']) {
      for (const [where, size] of [['desktop', { ...DESK, scale: 1.5 }], ['phone', PHONE]]) {
        const file = `sheet-${part}-${where}-${theme}`;
        if (wanted(file)) keep(file, await screen(size, `${base}/lab/${lab}?only=${part}&theme=${theme}`, { full: true }));
      }
    }
  }
}

if (lab === 'speed-combined') {
  if (wanted('logo-lockup')) keep('logo-lockup', await screen({ ...DESK, scale: 3 }, `${base}/lab/${lab}?only=tokens&theme=light`, { pick: '.sc-plates:has(.sc-logo)' }));
  for (const theme of ['light', 'dark']) {
    const file = `bg-variants-${theme}`;
    if (wanted(file)) keep(file, await screen({ ...DESK, scale: 1.5 }, `${base}/lab/${lab}/bg?theme=${theme}`, { full: true, wait: 5000 }));
  }
}

/* The look before and the direction, side by side in one picture. */
const beside = async (size, before, after, labels = [NAMES[beforeLab] ?? beforeLab, NAMES[lab] ?? lab]) => {
  const scale = size.mobile ? 2 : 1;
  const [gap, head] = [32, 56];
  const width = size.w * 2 + gap * 3;
  const height = size.h + head + gap;
  const cell = (png, label) => `<figure><figcaption>${label}</figcaption><img src="data:image/png;base64,${png.toString('base64')}" width="${size.w}" height="${size.h}"></figure>`;
  const html = `<body style="margin:0;background:#e3e5e8;font:500 15px/${head}px Inter,system-ui;color:#14171c"><style>figure{margin:0}img{display:block;outline:1px solid #0002}</style><div style="display:flex;gap:${gap}px;padding:0 ${gap}px">${cell(before, labels[0])}${cell(after, labels[1])}</div></body>`;
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  const { frameTree } = await send('Page.getFrameTree');
  await send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(700);
  return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
};
if (lab !== 'current') {
  for (const [name, size, path, theme] of [
    ['compare-phone-cozy', PHONE, SCREENS[0][2], 'light'],
    ['compare-phone-cozy-dark', PHONE, SCREENS[0][2], 'dark'],
    ['compare-desktop-builder', DESK, SCREENS[8][2], 'light'],
    ['compare-desktop-builder-dark', DESK, SCREENS[8][2], 'dark'],
  ]) {
    if (!wanted(name)) continue;
    const before = await screen(size, address(path, theme, beforeLab));
    const after = await screen(size, address(path, theme));
    keep(name, await beside(size, before, after));
  }
}

/* The options of the Combined direction, each alone or beside "off". */
if (lab === 'speed-combined') {
  const GRID = '/everything?view=grid&density=compact';
  const PAGE = { ...DESK, scale: 1.5 };
  const FOCUS = `document.querySelector('.mc-ev-field input')?.focus()`;
  /** Stops the sweep part of the way, so a still shows it. */
  const hold = (ms) => `(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); for (const a of document.getAnimations()) if (/^sc-(scan|pass)/.test(a.animationName ?? '')) { a.pause(); a.currentTime = ${ms}; } })()`;
  const bgs = { 'a1-core': 'a1', 'a2-twin': 'a2', 'a3-navy': 'a3', 'a4-edge': 'a4', 'a5-horizon': 'a5', 'a6-flood': 'a6' };
  for (const theme of ['light', 'dark']) {
    for (const [where, size] of [['phone', PHONE], ['desktop', DESK]]) {
      const shoot = async (name, path, extra, options) => {
        const file = `${name}-${where}-${theme}`;
        if (wanted(file)) keep(file, await screen(size, `${address(path, theme)}${extra}`, options));
      };
      for (const [name, bg] of Object.entries(bgs)) await shoot(`bg-${name}`, GRID, `&bg=${bg}`);
      for (const grain of ['off', 'low', 'med']) await shoot(`grain-a1-${grain}`, GRID, `&bg=a1&grain=${grain}`);
      await shoot('plus-separate', GRID, '&bg=a1');
      for (const style of ['filled', 'divider', 'expand']) {
        const extra = `&bg=a1&plus=inline&plusStyle=${style}`;
        await shoot(`plus-inline-${style}`, GRID, extra);
        await shoot(`plus-inline-${style}-focused`, GRID, extra, { steps: [FOCUS] });
      }
      const still = where === 'desktop' ? { x: 1300, y: 300 } : undefined;
      for (const [name, path, options] of [
        ['ticks', GRID],
        ['mono', GRID],
        ['mono-decks', '/decks'],
        ['focus', GRID, { steps: [FOCUS], point: still }],
        ['scan-field', GRID, { steps: [`${FOCUS}; ${hold(150)}`] }],
        ...(still ? [['scan-picture', GRID, { point: { ...still, then: hold(240) } }]] : []),
        ['all', GRID, { steps: [FOCUS], point: still }],
      ]) {
        const file = `char-${name}-off-on-${where}-${theme}`;
        if (!wanted(file)) continue;
        const url = `${address(path, theme)}&bg=a1`;
        keep(file, await beside(size, await screen(size, url, options), await screen(size, `${url}&char=${name.split('-')[0]}`, options), ['Off', `char=${name.split('-')[0]}`]));
      }
    }
    for (const [name, path] of [['plus-lab-page', `?only=plus&bg=a1&theme=${theme}`], ['char-lab-page', `?only=character&bg=a1&theme=${theme}`]]) {
      if (wanted(`${name}-${theme}`)) keep(`${name}-${theme}`, await screen(PAGE, `${base}/lab/${lab}${path}`, { full: true, wait: 8000 }));
    }
  }
}

ws.close();
const gone = new Promise((r) => chrome.once('exit', r));
chrome.kill();
await Promise.race([gone, sleep(3000)]);
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
