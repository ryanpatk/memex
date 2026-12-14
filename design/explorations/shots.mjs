#!/usr/bin/env node
/* eslint-env node */
/*
 * Screenshots of the design explorations (design/explorations/README.md), on
 * made-up data only. Drives headless Chrome over its debugging port, as the
 * repo's check scripts do (no Playwright).
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5461
 *   node design/explorations/shots.mjs http://localhost:5461 <out dir> [filter]
 *
 * Writes NN-<screen>-<direction>[-dark].png for current, swiss, index and
 * signal, then NN-compare-<screen>.png side by side. `filter` is a substring
 * of the file name (e.g. "swiss", "phone-timeline", "compare"). DARK=0 skips
 * the dark set. Screenshots are not committed: keep <out dir> outside the repo.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, out, filter = ''] = process.argv.slice(2);
if (!base || !out) {
  console.error('Usage: node design/explorations/shots.mjs <base url> <out dir> [filter]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const CHROME = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const DIRECTIONS = (process.env.DIRECTIONS ?? 'current,swiss,index,signal').split(',');
const THEMES = process.env.DARK === '0' ? ['light'] : ['light', 'dark'];
const SHARE_TOKEN = `mxd_${'lab0'.repeat(10)}lab`; // src/lab/data.ts
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { width: 390, height: 844, dpr: 2, mobile: true };
const DESK = { width: 1440, height: 900, dpr: 1, mobile: false };

/** One screen: where, at what size, with which density, and what to do before the picture. */
const SCREENS = [
  { n: '01', id: 'phone-timeline', vp: PHONE, path: '/everything?view=timeline&data=demo', density: 'compact', compare: true },
  { n: '02', id: 'phone-grid', vp: PHONE, path: '/everything?view=grid&data=demo', density: 'compact', compare: true },
  { n: '03', id: 'desktop-grid', vp: DESK, path: '/everything?view=grid&data=demo', density: 'compact', compare: true },
  { n: '04', id: 'desktop-dense', vp: DESK, path: '/everything?view=list&data=demo', density: 'dense', compare: true },
  { n: '05', id: 'search-chips-desktop', vp: DESK, path: '/everything?view=grid&site=pinterest.com&type=link&saved=month&data=demo', density: 'compact', focus: '#mc-ev-field', type: 'kitchen', clip: { x: 0, y: 0, width: 1440, height: 420 } },
  { n: '05', id: 'search-chips-phone', vp: PHONE, path: '/everything?view=grid&site=pinterest.com&type=link&data=demo', density: 'compact', focus: '#mc-ev-field', type: 'kitchen' },
  { n: '06', id: 'deck-phone', vp: PHONE, path: '/decks/dk-pins?data=demo', compare: true },
  { n: '07', id: 'deck-desktop', vp: DESK, path: '/decks/dk-pins?data=demo', compare: true },
  { n: '08', id: 'deck-handpicked-desktop', vp: DESK, path: '/decks/dk-watch?data=demo' },
  { n: '09', id: 'decks-list-phone', vp: PHONE, path: '/decks?data=demo' },
  { n: '10', id: 'decks-list-desktop', vp: DESK, path: '/decks?data=demo' },
  { n: '11', id: 'share-phone', vp: PHONE, path: `/d/${SHARE_TOKEN}`, compare: true },
  { n: '12', id: 'share-desktop', vp: DESK, path: `/d/${SHARE_TOKEN}`, compare: true },
  { n: '13', id: 'empty-phone', vp: PHONE, path: '/everything?view=grid&data=empty', density: 'compact' },
  { n: '14', id: 'empty-desktop', vp: DESK, path: '/everything?view=grid&data=empty', density: 'compact' },
  { n: '15', id: 'xpost', vp: { ...DESK, height: 1100 }, path: '/lab/$D?only=xpost', lab: true, full: true, compare: true },
  { n: '16', id: 'signature', vp: DESK, path: '/lab/$D?only=signature', lab: true, full: true },
  { n: '17', id: 'tokens', vp: DESK, path: '/lab/$D?only=tokens', lab: true, full: true },
  { n: '18', id: 'bar-states', vp: DESK, path: '/lab/$D?only=bar', lab: true, full: true },
];

const profile = mkdtempSync(join(tmpdir(), 'memex-lab-shots-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 150; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* starting */ }
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 30000 });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
};
await send('Page.enable');
await send('Runtime.enable');

let scriptId = null;
/** The lab reads its direction, theme and density from the window's name (src/lab/boot.ts). */
const setName = async (name) => {
  if (scriptId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  const res = await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.name = ${JSON.stringify(name)}; try { localStorage.setItem('darkMode', ${JSON.stringify(String(name.includes('|dark')))}) } catch {}` });
  scriptId = res.result.identifier;
};
const settle = async () => {
  await evaluate(`document.fonts.ready.then(() => true)`);
  // Pictures on screen, and two quiet frames
  await evaluate(`Promise.race([Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }))), new Promise((r) => setTimeout(r, 4000))]).then(() => true)`);
  await sleep(500);
};
const file = (screen, direction, theme) => `${screen.n}-${screen.id}-${direction}${theme === 'dark' ? '-dark' : ''}.png`;

const shoot = async (screen, direction, theme) => {
  const name = file(screen, direction, theme);
  if (filter && !name.includes(filter)) return;
  const { vp } = screen;
  await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await setName(`lab:${direction}|${theme}${screen.density ? `|${screen.density}` : ''}`);
  await send('Page.navigate', { url: 'about:blank' });
  let url = base + screen.path.replace('$D', direction);
  if (screen.lab) url += `&theme=${theme}`;
  await send('Page.navigate', { url });
  await sleep(1400);
  await settle();
  if (screen.focus) {
    await evaluate(`document.querySelector(${JSON.stringify(screen.focus)})?.focus()`);
    if (screen.type) await send('Input.insertText', { text: screen.type });
    await sleep(500);
  }
  let clip = screen.clip ? { ...screen.clip, scale: 1 } : undefined;
  if (screen.full) {
    const height = await evaluate(`Math.ceil((document.querySelector('.lab-page') ?? document.documentElement).getBoundingClientRect().height)`);
    clip = { x: 0, y: 0, width: vp.width, height, scale: 1 };
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: Boolean(screen.full) });
  writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'));
  console.log(name);
};

for (const theme of THEMES) for (const screen of SCREENS) for (const direction of DIRECTIONS) await shoot(screen, direction, theme);

/* Side by side: current | swiss | index | signal, from the files just written. */
const compare = async (screen, theme) => {
  const name = `${screen.n}-compare-${screen.id}${theme === 'dark' ? '-dark' : ''}.png`;
  if (filter && !name.includes(filter) && filter !== 'compare') return;
  const files = DIRECTIONS.map((direction) => join(out, file(screen, direction, theme)));
  if (!files.every((f) => existsSync(f))) return;
  const stacked = screen.vp.width > 800;
  const w = stacked ? 1440 : 390;
  const cells = files.map((f, i) => `<figure><figcaption>${DIRECTIONS[i]}</figcaption><img width="${w}" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:24px;background:${theme === 'dark' ? '#000' : '#fff'};color:${theme === 'dark' ? '#fff' : '#000'};font:600 20px/1 ui-monospace,Menlo,monospace;display:grid;gap:24px;grid-template-columns:repeat(${stacked ? 2 : 4},max-content)}figure{margin:0}figcaption{padding:0 0 12px;text-transform:uppercase;letter-spacing:.08em}img{display:block;outline:1px solid #8884}</style>${cells}`;
  const page = join(profile, 'compare.html');
  writeFileSync(page, html);
  await send('Emulation.setDeviceMetricsOverride', { width: stacked ? 2952 : 1704, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Page.navigate', { url: `file://${page}` });
  await sleep(600);
  await evaluate(`Promise.all([...document.images].map((i) => i.decode().catch(() => 0))).then(() => true)`);
  const size = await evaluate(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight]`);
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size[0], height: size[1], scale: 1 }, captureBeyondViewport: true });
  writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'));
  console.log(name);
};
if (DIRECTIONS.length > 1) for (const theme of THEMES) for (const screen of SCREENS.filter((s) => s.compare)) await compare(screen, theme);

ws.close();
chrome.kill();
await sleep(300);
try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system clears temp folders */ }
