#!/usr/bin/env node
/*
 * Velocity screenshots. Made-up fixture data only. Headless Chrome over CDP.
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5470 --strictPort
 *   node design/explorations/shots-velocity.mjs http://127.0.0.1:5470 ~/memex-polish/speed/velocity
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, out] = process.argv.slice(2);
if (!base || !out) {
  console.error('Usage: node design/explorations/shots-velocity.mjs <base url> <out dir>');
  process.exit(1);
}
if (new URL(base).origin !== 'http://127.0.0.1:5470' && new URL(base).origin !== 'http://localhost:5470') {
  throw new Error('Use the local fixture server on port 5470.');
}
mkdirSync(out, { recursive: true });

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PHONE = { width: 390, height: 844, dpr: 2, mobile: true };
const DESK = { width: 1440, height: 900, dpr: 1, mobile: false };

const profile = mkdtempSync(join(tmpdir(), 'memex-vel-'));
const port = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', 'about:blank'],
  { stdio: 'ignore' },
);

let targets;
for (let i = 0; i < 80; i++) {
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
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400));
  return res.result?.result?.value;
};

await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['https://*'] });
await send('Page.enable');
await send('Runtime.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.removeItem("memex.builder.open"); localStorage.removeItem("memex.builder.deck"); } catch (e) {}' });

const size = ({ width, height, dpr, mobile }) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
const withTheme = (path, theme) => `${path}${path.includes('?') ? '&' : '?'}theme=${theme}`;

const open = async (path, selector, vp) => {
  await size(vp);
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: base + path });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    await sleep(150);
    if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) {
      ready = true;
      break;
    }
  }
  if (!ready) throw new Error(`Missing ${selector} at ${path}`);
  await evaluate('localStorage.clear(); document.fonts.ready.then(() => true)');
  await sleep(400);
};

const save = async (file) => {
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(file.split('/').at(-1));
};

const saveFull = async (file, vp) => {
  const height = await evaluate('Math.min(Math.ceil(document.documentElement.scrollHeight), 8000)');
  await size({ ...vp, height: Math.max(vp.height, height) });
  await sleep(200);
  await save(file);
  await size(vp);
};

const compare = async (files, labels, vp, theme, filename) => {
  const html =
    `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:16px;background:${theme === 'dark' ? '#0c0e13' : '#e4e7ed'};color:${theme === 'dark' ? '#f3f5f8' : '#12151c'};display:flex;gap:16px;align-items:flex-start;font-family:system-ui}
    figure{margin:0}figcaption{font:600 14px/32px system-ui}
    img{display:block;outline:1px solid #80808066}
    </style>` +
    files
      .map((file, i) => `<figure><figcaption>${labels[i]}</figcaption><img width="${vp.width}" src="data:image/png;base64,${readFileSync(file).toString('base64')}"></figure>`)
      .join('');
  const page = join(profile, 'compare.html');
  writeFileSync(page, html);
  await size({ width: vp.width * files.length + 16 * (files.length + 1), height: 200, dpr: vp.dpr, mobile: false });
  await send('Page.navigate', { url: 'file://' + page });
  await sleep(400);
  await evaluate('Promise.all([...document.images].map(i => i.decode())).then(() => true)');
  const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
  await size({ width: vp.width * files.length + 16 * (files.length + 1), height, dpr: vp.dpr, mobile: false });
  await sleep(150);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(filename, Buffer.from(shot.result.data, 'base64'));
  console.log(filename.split('/').at(-1));
};

const shots = [
  ['phone-cozy', '/everything?view=grid&density=cozy&lab=speed-velocity', '.mc-card', PHONE],
  ['phone-compact', '/everything?view=grid&density=compact&lab=speed-velocity', '.mc-card', PHONE],
  ['phone-timeline', '/everything?view=timeline&density=compact&lab=speed-velocity', '.jr-entry', PHONE],
  ['phone-decks', '/decks?lab=speed-velocity', '.mc-deck-item', PHONE],
  ['phone-detail', '/everything?view=grid&link=ln-1&density=cozy&lab=speed-velocity', 'dialog.mc-sheet', PHONE],
  ['phone-share', `/d/mxd_${'lab0'.repeat(10)}lab?lab=speed-velocity`, '#mc-shared-name', PHONE],
  ['desktop-builder', '/everything?view=grid&build=dk-morning&density=compact&lab=speed-velocity', '.mc-builder-panel', DESK],
  ['desktop-detail', '/everything?view=grid&link=ln-1&density=compact&lab=speed-velocity', 'dialog.mc-sheet', DESK],
  ['desktop-decks', '/decks?density=compact&lab=speed-velocity', '.mc-deck-item', DESK],
  ['desktop-share', `/d/mxd_${'lab0'.repeat(10)}lab?density=compact&lab=speed-velocity`, '#mc-shared-name', DESK],
  ['desktop-timeline', '/everything?view=timeline&density=compact&lab=speed-velocity', '.jr-entry', DESK],
];

try {
  for (const theme of ['light', 'dark']) {
    await open(withTheme('/lab/speed-velocity?part=sheet', theme), '.vel-ramps', DESK);
    const worn = await evaluate(`document.documentElement.dataset.themeSpeed`);
    if (worn !== 'velocity') throw new Error(`skin missing on the sheet (${worn})`);
    await saveFull(join(out, `sheet-${theme}.png`), DESK);
    await open(withTheme('/lab/speed-velocity?part=sheet', theme), '.vel-ramps', PHONE);
    await save(join(out, `sheet-phone-${theme}.png`));

    for (const [name, path, selector, vp] of shots) {
      await open(withTheme(path, theme), selector, vp);
      const skin = await evaluate(`document.documentElement.dataset.themeSpeed`);
      if (skin !== 'velocity') throw new Error(`skin missing on ${name}`);
      await save(join(out, `${name}-${theme}.png`));
    }
  }

  await open(withTheme('/everything?view=grid&density=cozy&lab=current', 'light'), '.mc-card', PHONE);
  await save(join(out, 'current-phone-cozy.png'));
  await open(withTheme('/everything?view=grid&build=dk-morning&density=compact&lab=current', 'light'), '.mc-builder-panel', DESK);
  await save(join(out, 'current-desktop-builder.png'));
  await open(withTheme('/everything?view=grid&density=cozy&lab=current', 'dark'), '.mc-card', PHONE);
  await save(join(out, 'current-phone-cozy-dark.png'));
  await open(withTheme('/everything?view=grid&build=dk-morning&density=compact&lab=current', 'dark'), '.mc-builder-panel', DESK);
  await save(join(out, 'current-desktop-builder-dark.png'));

  await compare(
    [join(out, 'current-phone-cozy.png'), join(out, 'phone-cozy-light.png')],
    ['Current', 'Velocity'],
    PHONE,
    'light',
    join(out, 'compare-phone-cozy.png'),
  );
  await compare(
    [join(out, 'current-phone-cozy-dark.png'), join(out, 'phone-cozy-dark.png')],
    ['Current', 'Velocity'],
    PHONE,
    'dark',
    join(out, 'compare-phone-cozy-dark.png'),
  );
  await compare(
    [join(out, 'current-desktop-builder.png'), join(out, 'desktop-builder-light.png')],
    ['Current', 'Velocity'],
    DESK,
    'light',
    join(out, 'compare-desktop-builder.png'),
  );
  await compare(
    [join(out, 'current-desktop-builder-dark.png'), join(out, 'desktop-builder-dark.png')],
    ['Current', 'Velocity'],
    DESK,
    'dark',
    join(out, 'compare-desktop-builder-dark.png'),
  );
} finally {
  chrome.kill();
  await sleep(400);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
