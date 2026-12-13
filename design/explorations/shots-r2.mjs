#!/usr/bin/env node
/* eslint-env node */
/*
 * Round 2 screenshots + Round 1 vs Round 2 comparisons, on made-up fixture data only.
 * Drives headless Chrome over CDP (no Playwright).
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5461
 *   node design/explorations/shots-r2.mjs http://localhost:5461 <out dir>
 *
 * Screenshots stay outside the repo (not committed).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const [base, out, filter = ''] = process.argv.slice(2);
if (!base || !out) {
  console.error('Usage: node design/explorations/shots-r2.mjs <base url> <out dir>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const r1Dir = dirname(out); // parent folder holds Round 1 screenshots if present
const CHROME = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const THEMES = process.env.DARK === '0' ? ['light'] : ['light', 'dark'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { width: 390, height: 844, dpr: 2, mobile: true };
const DESK = { width: 1440, height: 900, dpr: 1, mobile: false };

const SCREENS = [
  // Phone first (390x844 @ 2x)
  { id: '01-phone-timeline-round-2', vp: PHONE, path: '/everything?view=timeline&data=demo', density: 'compact' },
  { id: '02-phone-grid-round-2', vp: PHONE, path: '/everything?view=grid&data=demo', density: 'compact' },
  { id: '03-phone-deck-round-2', vp: PHONE, path: '/decks/dk-pins?data=demo' },
  { id: '04-phone-share-raw-round-2', vp: PHONE, path: '/lab/round-2/share', lab: true },
  { id: '05-phone-detail-round-2', vp: PHONE, path: '/lab/round-2/detail', lab: true },
  { id: '06-phone-builder-fallback-round-2', vp: PHONE, path: '/lab/round-2/builder', lab: true },
  // Desktop (1440x900)
  { id: '07-desktop-grid-round-2', vp: DESK, path: '/everything?view=grid&data=demo', density: 'compact' },
  { id: '07b-desktop-cozy-round-2', vp: DESK, path: '/everything?view=grid&data=demo', density: 'cozy' },
  { id: '08-desktop-dense-round-2', vp: DESK, path: '/everything?view=list&data=demo', density: 'dense' },
  { id: '09-desktop-deck-round-2', vp: DESK, path: '/decks/dk-pins?data=demo' },
  { id: '10-desktop-share-raw-round-2', vp: DESK, path: '/lab/round-2/share', lab: true },
  { id: '11-desktop-builder-2panel-round-2', vp: DESK, path: '/lab/round-2/builder', lab: true },
  { id: '12-desktop-detail-round-2', vp: DESK, path: '/lab/round-2/detail', lab: true },
  { id: '13-signature-round-2', vp: DESK, path: '/lab/round-2?only=signature', lab: true, full: true },
  { id: '14-tokens-round-2', vp: DESK, path: '/lab/round-2?only=tokens', lab: true, full: true },
];

const profile = mkdtempSync(join(tmpdir(), 'memex-lab-r2-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1440,900',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
let targets;
for (let i = 0; i < 150; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    if (targets.some((t) => t.type === 'page')) break;
  } catch {
    /* starting */
  }
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    id += 1;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 30000 });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
};
await send('Page.enable');
await send('Runtime.enable');

let scriptId = null;
const setName = async (name) => {
  if (scriptId) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId });
  const res = await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.name = ${JSON.stringify(name)}; try { localStorage.setItem('darkMode', ${JSON.stringify(String(name.includes('|dark')))}) } catch {}`,
  });
  scriptId = res.result.identifier;
};
const settle = async () => {
  await evaluate(`document.fonts.ready.then(() => true)`);
  await evaluate(
    `Promise.race([Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }))), new Promise((r) => setTimeout(r, 4000))]).then(() => true)`,
  );
  await sleep(500);
};

for (const theme of THEMES) {
  for (const screen of SCREENS) {
    const suffix = theme === 'dark' ? '-dark' : '';
    const fileName = `${screen.id}${suffix}.png`;
    if (filter && !fileName.includes(filter)) continue;
    const { vp } = screen;
    await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile });
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: theme },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    await setName(`lab:round-2|${theme}${screen.density ? `|${screen.density}` : ''}`);
    await send('Page.navigate', { url: 'about:blank' });
    let url = base + screen.path;
    if (screen.lab) url += `${url.includes('?') ? '&' : '?'}theme=${theme}`;
    await send('Page.navigate', { url });
    await sleep(1200);
    await settle();
    let clip;
    if (screen.full) {
      const height = await evaluate(`Math.ceil((document.querySelector('.lab-page') ?? document.documentElement).getBoundingClientRect().height)`);
      clip = { x: 0, y: 0, width: vp.width, height, scale: 1 };
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: Boolean(screen.full) });
    writeFileSync(join(out, fileName), Buffer.from(shot.result.data, 'base64'));
    console.log(fileName);
  }
}

/* Round 1 vs Round 2 comparisons */
const COMPARES = [
  {
    name: '20-compare-r1-vs-r2-phone-grid',
    width: 390,
    cols: 3,
    items: (s) => [
      ['CURRENT', join(r1Dir, `02-phone-grid-current${s}.png`)],
      ['R1 · SWISS', join(r1Dir, `02-phone-grid-swiss${s}.png`)],
      ['R2 · SWISS HYPERLINK', join(out, `02-phone-grid-round-2${s}.png`)],
    ],
  },
  {
    name: '21-compare-r1-vs-r2-phone-timeline',
    width: 390,
    cols: 3,
    items: (s) => [
      ['CURRENT', join(r1Dir, `01-phone-timeline-current${s}.png`)],
      ['R1 · SWISS', join(r1Dir, `01-phone-timeline-swiss${s}.png`)],
      ['R2 · SWISS HYPERLINK', join(out, `01-phone-timeline-round-2${s}.png`)],
    ],
  },
  {
    name: '22-compare-r1-vs-r2-phone-share',
    width: 390,
    cols: 3,
    items: (s) => [
      ['CURRENT SHARE', join(r1Dir, `11-share-phone-current${s}.png`)],
      ['R1 · SWISS SHARE', join(r1Dir, `11-share-phone-swiss${s}.png`)],
      ['R2 · RAW HYPERLINK SHARE', join(out, `04-phone-share-raw-round-2${s}.png`)],
    ],
  },
  {
    name: '23-compare-r1-vs-r2-desktop-grid',
    width: 1440,
    cols: 2,
    items: (s) => [
      ['R1 · SWISS GRID', join(r1Dir, `03-desktop-grid-swiss${s}.png`)],
      ['R2 · SWISS HYPERLINK (1:1 SQUARE)', join(out, `07-desktop-grid-round-2${s}.png`)],
    ],
  },
  {
    name: '24-compare-r1-vs-r2-desktop-deck',
    width: 1440,
    cols: 2,
    items: (s) => [
      ['R1 · SWISS DECK', join(r1Dir, `07-deck-desktop-swiss${s}.png`)],
      ['R2 · SWISS HYPERLINK DECK', join(out, `09-desktop-deck-round-2${s}.png`)],
    ],
  },
  {
    name: '25-compare-r1-vs-r2-desktop-share',
    width: 1440,
    cols: 2,
    items: (s) => [
      ['R1 · SWISS SHARE', join(r1Dir, `12-share-desktop-swiss${s}.png`)],
      ['R2 · RAW HYPERLINK SHARE', join(out, `10-desktop-share-raw-round-2${s}.png`)],
    ],
  },
];

for (const theme of THEMES) {
  const s = theme === 'dark' ? '-dark' : '';
  for (const cmp of COMPARES) {
    if (filter && !`${cmp.name}${s}.png`.includes(filter)) continue;
    const entries = cmp.items(s);
    if (!entries.every(([, p]) => existsSync(p))) continue;
    const cells = entries
      .map(
        ([label, p]) =>
          `<figure><figcaption>${label}</figcaption><img width="${cmp.width}" src="data:image/png;base64,${readFileSync(p).toString('base64')}"></figure>`,
      )
      .join('');
    const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:24px;background:${theme === 'dark' ? '#000' : '#fff'};color:${theme === 'dark' ? '#fff' : '#000'};font:600 18px/1 ui-monospace,Menlo,monospace;display:grid;gap:24px;grid-template-columns:repeat(${cmp.cols},max-content)}figure{margin:0}figcaption{padding:0 0 12px;text-transform:uppercase;letter-spacing:.08em}img{display:block;outline:1px solid #8884}</style>${cells}`;
    const page = join(profile, 'cmp.html');
    writeFileSync(page, html);
    await send('Emulation.setDeviceMetricsOverride', {
      width: cmp.cols * cmp.width + (cmp.cols + 1) * 24,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await send('Page.navigate', { url: `file://${page}` });
    await sleep(500);
    await evaluate(`Promise.all([...document.images].map((i) => i.decode().catch(() => 0))).then(() => true)`);
    const size = await evaluate(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight]`);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size[0], height: size[1], scale: 1 }, captureBeyondViewport: true });
    const outName = `${cmp.name}${s}.png`;
    writeFileSync(join(out, outName), Buffer.from(shot.result.data, 'base64'));
    console.log(outName);
  }
}

ws.close();
chrome.kill();
await sleep(300);
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch {
  /* ignore */
}
