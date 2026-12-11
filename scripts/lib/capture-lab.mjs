/* eslint-env node */
/*
 * Runs a production build of the web app in headless Chrome against the
 * stand-in Supabase (fake-supabase.mjs) and times what a person sees, frame
 * by frame. Shared plumbing for scripts/check-capture.mjs.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

export const API_PORT = 5470;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

/** A production build (`vite build`, mode production) whose Supabase and scraper are the stand-in. */
export const buildApp = (outDir) => {
  const api = `http://localhost:${API_PORT}`;
  const run = spawnSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    env: { ...process.env, VITE_SUPABASE_URL: api, VITE_SUPABASE_ANON_KEY: 'fake-anon-key', VITE_SCRAPER_URL: api, VITE_MEMEX_FIXTURES: '' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  if (run.status !== 0) throw new Error('vite build failed');
};

/** Serves a built app, every unknown path falling back to index.html. */
export const serveApp = async (dir) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    let file = join(dir, path);
    if (path.includes('..') || path === '/' || !existsSync(file)) file = join(dir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': file.endsWith('index.html') ? 'no-store' : 'max-age=3600' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  return { url: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
};

/*
 * In the page: every frame, note when the capture sheet is open with the
 * cursor in it, when it's gone, and when each watched URL's card is on
 * screen and see-through to nothing. Enter presses are stamped with the
 * browser's own event time, so a result is "ms from the key to the first
 * frame that shows it".
 */
const PROBE = `(() => {
  const lab = window.__lab = { enters: [], sheetOpen: [], sheetShut: [], cards: {}, scraped: {}, watch: [], longTasks: [], dupes: 0, vanished: 0 };
  addEventListener('keydown', (e) => { if (e.key === 'Enter') lab.enters.push(e.timeStamp); }, true);
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => lab.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ entryTypes: ['longtask'] }); } catch {}
  let wasOpen = false;
  const solid = (el) => { for (let n = el; n && n !== document.body; n = n.parentElement) if (+getComputedStyle(n).opacity < 0.1 || getComputedStyle(n).visibility === 'hidden') return false; return true; };
  const tick = () => {
    const t = performance.now();
    const sheet = document.querySelector('dialog[open] #mc-capture-text');
    const open = Boolean(sheet) && document.activeElement === sheet;
    if (open && !wasOpen) lab.sheetOpen.push(t);
    if (wasOpen && !document.querySelector('dialog[open]')) lab.sheetShut.push(t);
    wasOpen = open || (wasOpen && Boolean(document.querySelector('dialog[open]')));
    if (lab.watch.length) {
      const cards = [...document.querySelectorAll('[data-item-key^="link:"]')].filter((c) => !c.closest('dialog'));
      for (const token of lab.watch) {
        const hits = cards.filter((c) => c.textContent.includes(token));
        if (hits.length > 1) lab.dupes += 1;
        const card = hits[0];
        if (!card) { if (token in lab.cards && !document.querySelector('dialog[open]')) lab.vanished += 1; continue; }
        if (!(token in lab.cards) && !document.querySelector('dialog[open]')) {
          const r = card.getBoundingClientRect();
          if (r.width > 0 && r.top < innerHeight && r.bottom > 0 && solid(card)) lab.cards[token] = t;
        }
        if (!(token in lab.scraped) && card.textContent.includes('Scraped:')) lab.scraped[token] = t;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;

export const startChrome = async (api) => {
  const CHROME = process.env.CHROME ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
  const profile = mkdtempSync(join(tmpdir(), 'memex-capture-'));
  const port = 9400 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
  // A busy CI runner can take a while to start Chrome: up to 30 seconds, then say so
  let targets;
  for (let i = 0; i < 150; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.some((t) => t.type === 'page')) break; } catch { /* starting */ }
    await sleep(200);
  }
  const page = targets?.find((t) => t.type === 'page');
  if (!page) throw new Error(`Chrome didn't start (no page on port ${port} after 30s)`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description?.slice(0, 300));
  });
  const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
    if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400));
    return res.result?.result?.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { if (!sessionStorage.getItem('__out')) localStorage.setItem(${JSON.stringify(api.sessionKey)}, ${JSON.stringify(JSON.stringify(api.session))}) } catch {}\n${PROBE}` });

  const key = async (k, code, text, modifiers = 0) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, text, modifiers });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code, modifiers });
  };
  const waitFor = async (expression, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await evaluate(`Boolean(${expression})`)) return true; await sleep(15); }
    return false;
  };
  return {
    send, evaluate, errors, waitFor,
    enter: () => key('Enter', 13, '\r'),
    escape: () => key('Escape', 27),
    /** Puts text where the cursor is in one go, as a paste does. */
    paste: (text) => send('Input.insertText', { text }),
    go: async (url) => { await send('Page.navigate', { url }); },
    key,
    /** Slow the network: ms of latency and kilobits per second (0: as fast as it goes; Chrome's throttling, on top of the stand-in's own delay). */
    throttle: (latency, kbps) => send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: kbps ? (kbps * 1024) / 8 : -1, uploadThroughput: kbps ? (kbps * 1024) / 8 : -1 }),
    offline: (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    cpu: (rate) => send('Emulation.setCPUThrottlingRate', { rate }),
    shot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'),
    close: async () => { ws.close(); const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await Promise.race([gone, sleep(3000)]); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the system clears temp folders */ } },
  };
};
