#!/usr/bin/env node
/* eslint-env node */
/*
 * Round 4 (Pocket Cards, refined): screenshots, before and after against
 * Round 3 Lively, and layout checks. Made-up fixture data only. Drives
 * headless Chrome over CDP (no Playwright).
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5465 --strictPort
 *   node design/explorations/shots-r4.mjs http://localhost:5465 <out dir> [filter]
 *
 * Writes, per theme: phone (390x844 @2x) and desktop (1440x900) pictures of
 * every screen; compare-*.png (Round 3 Lively beside Round 4); closeup-*.png
 * (the Save, Pinned and Pin keys, before and after, at 3x); worst-*.png (the
 * same screens on data chosen to break them). It fails on: layout shift, a
 * phone target under 44px, sideways overflow, a Compact picture that is not
 * square, anything still moving under reduced motion, and any transition or
 * animation that moves something other than transform or opacity.
 *
 * Screenshots stay outside the repo (not committed). CHECK=1 runs the checks
 * and writes nothing.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, out, filter = ''] = process.argv.slice(2);
if (!base || !out) {
  console.error('Usage: node design/explorations/shots-r4.mjs <base url> <out dir> [filter]');
  process.exit(1);
}
if (new URL(base).origin !== 'http://localhost:5465') throw new Error('Use the local fixture server on port 5465.');
const CHECK_ONLY = process.env.CHECK === '1';
if (!CHECK_ONLY) mkdirSync(out, { recursive: true });
const CHROME =
  process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const THEMES = process.env.DARK === '0' ? ['light'] : ['light', 'dark'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { width: 390, height: 844, dpr: 2, mobile: true };
const DESK = { width: 1440, height: 900, dpr: 1, mobile: false };

const profile = mkdtempSync(join(tmpdir(), 'memex-lab-r4-'));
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
// Nothing here needs the network: the fixtures are in the page
await send('Network.setBlockedURLs', { urls: ['https://*'] });
await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('CSS.enable');
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
  window.labShift = 0;
  window.labShifted = [];
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
      window.labShift += entry.value;
      for (const source of entry.sources ?? []) window.labShifted.push((source.node?.className || source.node?.nodeName || '?').toString().slice(0, 40));
    }
  }).observe({type:'layout-shift', buffered:true});
`,
});

const failures = [];
const fail = (where, what) => {
  failures.push(`${where}: ${what}`);
  console.error('FAIL', where, what);
};
const size = async ({ width, height, dpr, mobile }) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
};
const media = (theme, motion) =>
  send('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-color-scheme', value: theme },
      { name: 'prefers-reduced-motion', value: motion ? 'no-preference' : 'reduce' },
    ],
  });
const open = async (path, selector) => {
  await send('Page.navigate', { url: 'about:blank' });
  await send('Page.navigate', { url: base + path });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) {
      ready = true;
      break;
    }
  }
  if (!ready) throw new Error(`Missing ${selector} at ${path}`);
  await evaluate('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>null)))).then(()=>true)');
  await sleep(450);
};
const save = async (file, params = {}) => {
  if (CHECK_ONLY) return;
  const shot = await send('Page.captureScreenshot', { format: 'png', ...params });
  writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log(file.split('/').at(-1));
};
// The whole page, for one that is taller than the window
const saveAll = async (file, vp) => {
  const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
  await size({ ...vp, height });
  await sleep(150);
  await save(file);
  await size(vp);
};
const boxOf = (selector) =>
  evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return b && { x: b.x, y: b.y + scrollY, width: b.width, height: b.height }; })()`);

/* Round 3 has no classes that hold a state: ask the browser to hold the ones its "before" page names. */
const holdStates = async () => {
  const { result } = await send('DOM.getDocument', { depth: 0 });
  const found = await send('DOM.querySelectorAll', { nodeId: result.root.nodeId, selector: '[data-force]' });
  for (const nodeId of found.result.nodeIds) {
    const attrs = (await send('DOM.getAttributes', { nodeId })).result.attributes;
    const state = attrs[attrs.indexOf('data-force') + 1];
    await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: state === 'active' ? ['active', 'hover'] : [state] });
  }
  await sleep(250);
};

/* What every Round 4 lab screen has to hold to. */
const check = async (where, { phone }) => {
  const issues = await evaluate(`(() => {
    const issues = [];
    if (window.labShift > 0.001) issues.push('layout shift ' + window.labShift.toFixed(4) + ' (' + [...new Set(window.labShifted)].join(', ') + ')');
    if (document.getAnimations().length) issues.push('still moving under reduced motion: ' + document.getAnimations().map(a => a.transitionProperty || a.animationName).join(' '));
    if (document.querySelector('.r4-grid') && !document.querySelector('.r4-grid .mc-card') && !document.querySelector('.r4-empty')) issues.push('no cards');
    if (document.querySelector('.mc-density-compact.r4-grid')) for (const el of document.querySelectorAll('.r4-grid .mc-card-pic')) {
      if (Math.abs(el.offsetWidth - el.offsetHeight) > 1) issues.push('non-square crop ' + el.offsetWidth + 'x' + el.offsetHeight);
    }
    if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflows sideways by ' + (document.documentElement.scrollWidth - innerWidth));
    for (const el of document.querySelectorAll('.r4-work, .r4-share, .r4-spec, .r4-sheet-body')) {
      if (el.scrollWidth > el.clientWidth + 1) issues.push(el.className + ' overflows sideways by ' + (el.scrollWidth - el.clientWidth));
    }
    if (${phone}) for (const el of document.querySelectorAll('button, a, input, [role=button]')) {
      if (el.closest('[inert]') || !el.checkVisibility({ visibilityProperty: true })) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width && (rect.width < 44 || rect.height < 44)) issues.push('target ' + Math.round(rect.width) + 'x' + Math.round(rect.height) + ' ' + el.outerHTML.slice(0, 90));
    }
    return issues;
  })()`);
  for (const issue of issues) fail(where, issue);
};

/* Only transform and opacity may move (visibility may switch): every transition and animation the page declares. */
const checkMotion = async (where) => {
  const issues = await evaluate(`(() => {
    const ok = new Set(['transform', 'opacity', 'visibility', 'none', 'translate', 'scale', 'rotate']);
    const seen = new Set();
    const look = (el, pseudo) => {
      const style = getComputedStyle(el, pseudo);
      const props = style.transitionProperty.split(',').map(p => p.trim());
      const times = style.transitionDuration.split(',').map(t => parseFloat(t));
      props.forEach((prop, i) => {
        if ((times[i % times.length] || 0) > 0 && !ok.has(prop)) seen.add((pseudo || '') + ' transition of ' + prop + ' on ' + (el.className || el.tagName).toString().slice(0, 50));
      });
    };
    for (const root of document.querySelectorAll('.r4-work, .r4-share, .r4-spec, .r4-sheet, .mc-popover')) {
      for (const el of [root, ...root.querySelectorAll('*')]) for (const pseudo of [undefined, '::before', '::after']) look(el, pseudo);
    }
    for (const anim of document.getAnimations()) {
      for (const frame of anim.effect?.getKeyframes?.() ?? []) {
        for (const prop of Object.keys(frame)) {
          if (!['offset', 'easing', 'composite', 'computedOffset', 'transform', 'opacity', 'visibility'].includes(prop)) seen.add('animation of ' + prop);
        }
      }
    }
    return [...seen];
  })()`);
  for (const issue of issues) fail(where, issue);
};

const r4 = [
  ['compact', '/lab/round-4/everything', '.r4-grid .mc-card'],
  ['cozy', '/lab/round-4/everything?density=cozy', '.r4-grid .mc-card'],
  ['builder', '/lab/round-4/builder', '.r4-pane'],
  ['tray', '/lab/round-4/builder?tray=open', '.r4-pane'],
  ['detail', '/lab/round-4/detail', '.r4-sheet[open]'],
  ['decks', '/lab/round-4/decks', '.r4-tiles'],
  ['share', '/lab/round-4/share', '.r4-share'],
  ['controls', '/lab/round-4/controls', '.r4-spec'],
  ['app-grid', '/everything?view=grid&density=compact&lab=round-4', '.mc-grid .mc-card'],
];
// Round 3 Lively, for the before of each pair
const r3 = {
  compact: ['/lab/round-3/everything?dial=lively', '.r3-work .mc-card'],
  builder: ['/lab/round-3/builder?dial=lively', '.r3-work aside'],
  tray: ['/lab/round-3/builder?dial=lively&tray=open', '.r3-work aside'],
  detail: ['/lab/round-3/detail?dial=lively', '.r3-sheet[open]'],
  share: ['/lab/round-3/share?dial=lively', '.r3-share'],
  controls: ['/lab/round-3/controls?dial=lively', '.r3-gallery'],
};
const withTheme = (path, theme) => path + (path.includes('?') ? '&' : '?') + `theme=${theme}`;

async function compare(files, labels, vp, theme, filename) {
  if (CHECK_ONLY) return;
  const html =
    `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;padding:20px;background:${theme === 'dark' ? '#080e18' : '#fff'};color:${theme === 'dark' ? 'white' : '#151d2d'};display:flex;gap:20px;align-items:flex-start}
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
  await size({ width: vp.width * files.length + 20 * (files.length + 1), height: 100, dpr: vp.dpr, mobile: false });
  await send('Page.navigate', { url: 'file://' + page });
  await sleep(350);
  await evaluate('Promise.all([...document.images].map(i=>i.decode())).then(()=>true)');
  const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
  await size({ width: vp.width * files.length + 20 * (files.length + 1), height, dpr: vp.dpr, mobile: false });
  await sleep(150);
  await save(filename);
}

try {
  for (const theme of THEMES) {
    await media(theme, false);
    // The other phone widths, checked and not pictured
    if (!filter) {
      for (const width of [375, 430, 320]) {
        await size({ ...PHONE, width });
        for (const [name, path, selector] of r4.filter(([name]) => name !== 'app-grid')) {
          await open(withTheme(path, theme), selector);
          await check(`${width}px ${name}`, { phone: true });
        }
      }
    }
    for (const vp of [PHONE, DESK]) {
      const device = vp.mobile ? 'phone' : 'desktop';
      for (const [name, path, selector] of r4) {
        if (name === 'tray' && !vp.mobile) continue;
        const stem = `${device}-${name}-${theme}`;
        if (!stem.includes(filter)) continue;
        await size(vp);
        await open(withTheme(path, theme), selector);
        if (name !== 'app-grid') await check(stem, { phone: vp.mobile });
        const file = join(out, `${stem}.png`);
        if (name === 'controls') await saveAll(file, vp);
        else await save(file);
        if (!r3[name] || CHECK_ONLY) continue;
        // Before and after: Round 3 Lively beside it, same window, same data
        const before = join(profile, 'before.png');
        await open(withTheme(r3[name][0], theme), r3[name][1]);
        if (name === 'controls') {
          await holdStates();
          await saveAll(before, vp);
        } else await save(before);
        await compare([before, file], ['Round 3 · Lively', 'Round 4'], vp, theme, join(out, `compare-${stem}.png`));
      }
    }

    // The keys, close up: Save (the +), Pinned and Pin, before and after, with motion on so a press shows
    if ('closeup'.includes(filter) || !filter) {
      await media(theme, true);
      const rows = ['Save', 'Pinned', 'Pin', 'Main action'];
      const strips = [];
      for (const [label, [path, selector]] of [
        ['Round 3 · Lively', r3.controls],
        ['Round 4', ['/lab/round-4/controls', '.r4-spec']],
      ]) {
        await size({ width: 1180, height: 900, dpr: 3, mobile: false });
        await open(withTheme(path, theme), selector);
        if (label !== 'Round 4') await holdStates();
        const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
        await size({ width: 1180, height, dpr: 3, mobile: false });
        await sleep(500);
        for (const row of rows) {
          const box = await boxOf(`[role=group][aria-label="${row}"]`);
          const file = join(profile, `${label.replace(/\W+/g, '')}-${row}.png`);
          await save(file, { clip: { ...box, scale: 1 } });
          strips.push([label, row, file, box]);
        }
      }
      if (!CHECK_ONLY) {
        const html =
          `<!doctype html><meta charset="utf-8"><style>
          body{margin:0;padding:24px;background:${theme === 'dark' ? '#10182b' : '#e8effd'};color:${theme === 'dark' ? 'white' : '#151d2d'};font:600 15px/1.3 system-ui}
          h2{font:700 18px/1.3 system-ui;margin:20px 0 8px} h2:first-child{margin-top:0} img{display:block}
          </style>` +
          ['Round 3 · Lively', 'Round 4']
            .map(
              (label) =>
                `<h2>${label}</h2>` +
                strips
                  .filter((strip) => strip[0] === label)
                  .map(([, , file, box]) => `<img width="${box.width}" src="data:image/png;base64,${readFileSync(file).toString('base64')}">`)
                  .join(''),
            )
            .join('');
        const page = join(profile, 'closeup.html');
        writeFileSync(page, html);
        await size({ width: 1228, height: 100, dpr: 3, mobile: false });
        await send('Page.navigate', { url: 'file://' + page });
        await sleep(350);
        await evaluate('Promise.all([...document.images].map(i=>i.decode())).then(()=>true)');
        const height = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
        await size({ width: 1228, height, dpr: 3, mobile: false });
        await sleep(150);
        await save(join(out, `closeup-pin-create-${theme}.png`));
      }
      await media(theme, false);
    }
  }

  // The same screens on data chosen to break them
  if (!filter || 'worst'.includes(filter)) {
    await media('light', false);
    for (const vp of [PHONE, DESK]) {
      const device = vp.mobile ? 'phone' : 'desktop';
      for (const [name, path, selector] of r4.filter(([name]) => ['compact', 'cozy', 'builder', 'tray', 'detail', 'decks'].includes(name))) {
        if (name === 'tray' && !vp.mobile) continue;
        await size(vp);
        await open(withTheme(path, 'light') + '&data=worst', selector);
        await check(`worst ${device} ${name}`, { phone: vp.mobile });
        await save(join(out, `worst-${device}-${name}.png`));
      }
    }
  }

  // With motion on: nothing but transform and opacity moves, and nothing has shifted once it settles
  if (!filter || 'motion'.includes(filter)) {
    await media('light', true);
    for (const vp of [PHONE, DESK]) {
      await size(vp);
      for (const [name, path, selector] of r4.filter(([name]) => name !== 'app-grid')) {
        if (name === 'tray' && !vp.mobile) continue;
        await open(withTheme(path, 'light'), selector);
        await sleep(500);
        await checkMotion(`motion ${vp.mobile ? 'phone' : 'desktop'} ${name}`);
        const shift = await evaluate('window.labShift');
        if (shift > 0.001) fail(`motion ${vp.mobile ? 'phone' : 'desktop'} ${name}`, 'layout shift ' + shift.toFixed(4));
      }
    }
  }

  // Exercise confirmations after first paint. Synthetic clicks don't exclude
  // shifts as recent input, so changing a label can fail this check too.
  if (!filter || 'motion'.includes(filter)) {
    await size(PHONE);
    await media('light', true);
    const press = async (selector, expected) => {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
      await sleep(450);
      if (!(await evaluate(`Boolean(document.querySelector(${JSON.stringify(expected)}))`))) fail(selector, 'missing ' + expected);
      const shift = await evaluate('window.labShift');
      if (shift) fail(selector, 'layout shift ' + shift);
    };
    await open('/lab/round-4/builder?theme=light', '.r4-add');
    await press('.r4-add[aria-pressed=false]', '.r4-toast[data-open=true]');
    await press('.mc-card', '.r4-sheet[open]');
    await press('.r4-pin', '.r4-pin[data-on=true]');
    await open('/lab/round-4/everything?theme=light', '.r4-search');
    await evaluate('document.querySelector(".r4-search input").focus()');
    await send('Input.insertText', { text: 'https://book.example/' });
    await sleep(300);
    await press('.r4-plus', '.r4-cell[data-new=true]');
  }
} finally {
  ws.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll Round 4 checks passed.');
