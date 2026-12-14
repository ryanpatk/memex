#!/usr/bin/env node
/* eslint-env node */
/*
 * Pocket Cards and four-way comparisons, on made-up fixture data only.
 * Drives headless Chrome over CDP (no Playwright).
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5464
 *   node design/explorations/shots-r3.mjs http://localhost:5464 <out dir>
 *
 * Screenshots stay outside the repo (not committed).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, out, filter = ''] = process.argv.slice(2);
if (!base || !out) {
  console.error('Usage: node design/explorations/shots-r3.mjs <base url> <out dir>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });
const CHROME =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const THEMES = process.env.DARK === '0' ? ['light'] : ['light', 'dark'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { width: 390, height: 844, dpr: 2, mobile: true };
const DESK = { width: 1440, height: 900, dpr: 1, mobile: false };

if (new URL(base).origin !== 'http://localhost:5464') throw new Error('Use the local fixture server on port 5464.');
const profile = mkdtempSync(join(tmpdir(), 'memex-lab-r3-'));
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
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['https://*'] });
await send('Page.enable');
await send('Runtime.enable');
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
  window.labShift = 0;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.labShift += entry.value;
  }).observe({type:'layout-shift', buffered:true});
`,
});

const screens = [
  ['compact', 'everything'],
  ['cozy', 'everything?density=cozy'],
  ['builder', 'builder'],
  ['detail', 'detail'],
  ['decks', 'decks'],
  ['share', 'share'],
  ['app-grid', '/everything?view=grid&density=compact'],
];
const references = {
  compact: ['/everything?view=grid&density=compact', '/everything?view=grid&density=compact', '.mc-grid .mc-card'],
  cozy: ['/everything?view=grid&density=cozy', '/everything?view=grid&density=cozy', '.mc-grid .mc-card'],
  'app-grid': ['/everything?view=grid&density=compact', '/everything?view=grid&density=compact', '.mc-grid .mc-card'],
  builder: ['/decks/dk-pins', '/lab/round-2/builder', '.mc-deck', '.r2-builder-shell'],
  detail: ['/everything?view=grid&link=ln-1', '/lab/round-2/detail', '.mc-open', '.r2-detail-card'],
  share: [`/d/mxd_${'lab0'.repeat(10)}lab`, '/lab/round-2/share', '.mc-shared .mc-deck-row', '.r2-share-wrap'],
};
const size = async ({ width, height, dpr, mobile }) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
};
const capture = async (path, selector, filename, tray = false) => {
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: base + path });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (await evaluate(`!!document.querySelector('${selector}')`)) {
      ready = true;
      break;
    }
  }
  if (!ready) throw new Error(`Missing ${selector} for ${filename}`);
  if (tray) await evaluate("document.querySelector('.r3-expand').click()");
  await evaluate('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>null)))).then(()=>true)');
  await sleep(400);
  if (path.startsWith('/lab/round-3')) {
    console.log('CLS', filename.split('/').at(-1), await evaluate('window.labShift'));
    const issues = await evaluate(`(() => {
      const issues = [];
      if (window.labShift > 0.001) issues.push('layout shift ' + window.labShift);
      if (document.getAnimations().length) issues.push('motion enabled');
      if (document.querySelector('.r3-grid') && !document.querySelector('.mc-card')) issues.push('no cards');
      if (document.querySelector('.mc-density-compact.r3-grid')) for (const el of document.querySelectorAll('.mc-card-pic')) {
        if (Math.abs(el.offsetWidth-el.offsetHeight)>1) issues.push('non-square crop');
      }
      if (document.documentElement.scrollWidth > innerWidth) issues.push('overflow');
      if (innerWidth < 600) for (const el of document.querySelectorAll('button,a,input,[role=button]')) {
        const rect=el.getBoundingClientRect();
        if (rect.width && (rect.width<44 || rect.height<44)) issues.push(el.outerHTML.slice(0,80));
      }
      return issues;
    })()`);
    if (issues.length) throw new Error(filename + ': ' + issues.join(', '));
  }
  if (filename.endsWith('.check')) return;
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(filename, Buffer.from(shot.result.data, 'base64'));
  console.log(filename.split('/').at(-1));
};

async function compare(files, labels, vp, theme, filename) {
  const html =
    `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:20px;background:${theme === 'dark' ? '#080e18' : '#fff'};color:${theme === 'dark' ? 'white' : '#151d2d'};display:flex;gap:20px}
    figure{margin:0}figcaption{font:600 16px/36px system-ui}
    img{display:block;outline:1px solid #80808066}
    </style>` +
    files
      .map(
        (file, i) =>
          `<figure><figcaption>${labels[i]}</figcaption><img width="${vp.width}" src="data:image/png;base64,${readFileSync(file).toString('base64')}"></figure>`,
      )
      .join('');
  const page = join(profile, 'compare.html');
  writeFileSync(page, html);
  await size({ width: vp.width * 4 + 100, height: vp.height + 76, dpr: vp.dpr, mobile: false });
  await send('Page.navigate', { url: 'file://' + page });
  await sleep(350);
  await evaluate('Promise.all([...document.images].map(i=>i.decode())).then(()=>true)');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(filename, Buffer.from(shot.result.data, 'base64'));
  console.log(filename.split('/').at(-1));
}

try {
  for (const theme of THEMES) {
    await send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: theme },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    if (!filter && theme === 'light') {
      for (const width of [375, 430]) {
        await size({ ...PHONE, width });
        for (const [name, route] of screens.filter(([, route]) => !route.startsWith('/'))) {
          await capture(
            '/lab/round-3/' + route,
            name === 'share' ? '.r3-share' : name === 'detail' ? '.r3-sheet[open]' : '.r3-work',
            width + '-' + name + '.check',
          );
        }
      }
    }
    for (const vp of [PHONE, DESK]) {
      const device = vp.mobile ? 'phone' : 'desktop';
      for (const [name, route] of [...screens, ...(vp.mobile ? [['tray', 'builder']] : [])]) {
        const stem = `${device}-${name}-${theme}`;
        if (!stem.includes(filter)) continue;
        await size(vp);
        const files = [];
        for (const dial of ['calm', 'lively']) {
          const file = join(out, `${stem}-${dial}.png`);
          const path = route.startsWith('/') ? route : '/lab/round-3/' + route;
          await capture(
            path + (path.includes('?') ? '&' : '?') + `lab=round-3&theme=${theme}&dial=${dial}`,
            name === 'app-grid' ? '.mc-grid .mc-card' : name === 'detail' ? '.r3-sheet[open]' : name === 'share' ? '.r3-share' : '.r3-work',
            file,
            name === 'tray',
          );
          files.push(file);
        }
        if (!references[name]) continue;
        const [current, r2, sel, sel2] = references[name];
        const refs = [join(profile, 'current.png'), join(profile, 'r2.png')];
        await capture(current + (current.includes('?') ? '&' : '?') + `lab=current&theme=${theme}`, sel, refs[0]);
        await capture(r2 + (r2.includes('?') ? '&' : '?') + `lab=round-2&theme=${theme}`, sel2 ?? sel, refs[1]);
        const labels = [
          name === 'builder' ? 'Current · open deck' : 'Current · Memory Cards',
          name === 'builder' && vp.mobile ? 'Round 2 · phone fallback' : 'Round 2 · Swiss Hyperlink',
          'Round 3 · Calm',
          'Round 3 · Lively',
        ];
        await compare([...refs, ...files], labels, vp, theme, join(out, `compare-${stem}.png`));
      }
    }
  }
} finally {
  ws.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
