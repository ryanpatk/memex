#!/usr/bin/env node
/* eslint-env node */
/*
 * Layout shift on a cold load (AGENTS.md §2: about 0 at 375, 390, 430 and
 * 1440px wide), on demo data: Everything in each layout (Grid, List, Table,
 * Timeline) at each density (Cozy, Compact, Dense), posts on X alone in each
 * (cards that say what was saved, docs/link-content.md), the open card for a
 * post and a page, the Decks page and a deck's page. Each page is loaded fresh with the cache off and a slowed
 * network, left to settle, and its layout shifts that no press caused are
 * added up (the same sum as CLS). Prints a table and exits 1 when any page
 * shifts by more than LIMIT (default 0.005, as check-density.mjs).
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite build --mode bench --outDir /tmp/memex-fx
 *   npx vite preview --outDir /tmp/memex-fx --port 4173
 *   node scripts/check-shift.mjs http://localhost:4173
 *
 * Demo data only (VITE_MEMEX_FIXTURES). Never point it at a signed-in
 * production account. CHROME=<path> overrides the browser; DECK=<id> picks
 * the deck (default dk-pins, a deck with a rule); SOURCES=1 prints what moved;
 * WIDTHS=430 and ONLY=timeline narrow the run.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base] = process.argv.slice(2);
if (!base) {
  console.error('Usage: node scripts/check-shift.mjs <base url>');
  process.exit(1);
}
const LIMIT = Number(process.env.LIMIT ?? 0.005);
const DECK = process.env.DECK ?? 'dk-pins';
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'memex-shift-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 100; i++) {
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
await send('Network.enable');
await send('Network.setCacheDisabled', { cacheDisabled: true });
// The demo's avatars have made-up addresses on X's image host: never asked (an avatar falls back to an initial, the same size)
await send('Network.setBlockedURLs', { urls: ['*twimg.com*'] });
// A slowed network (150ms an answer, 1.6Mbit), so pictures and fonts arrive late, as on a phone
await send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1600 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.__shifts = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shifts.push({ v: e.value, t: Math.round(e.startTime), src: e.sources.map((s) => { const n = s.node; return [n ? (n.className || n.nodeName).toString().slice(0, 50) : '?', Math.round(s.previousRect.y), Math.round(s.currentRect.y), Math.round(s.previousRect.height), Math.round(s.currentRect.height)]; }) }); }).observe({ type: 'layout-shift', buffered: true });
  `,
});

const WIDTHS = (process.env.WIDTHS ?? '375,390,430,1440').split(',').map(Number);
const PAGES = [
  ...['grid', 'list', 'table', 'timeline'].flatMap((view) => ['cozy', 'compact', 'dense'].map((density) => ({ name: `Everything ${view} ${density}`, path: `/everything?view=${view}`, density }))),
  // Cards that say what was saved (docs/link-content.md): posts on X in each density and the Timeline, a page's words in the open card
  ...[['grid', 'cozy'], ['grid', 'compact'], ['list', 'dense'], ['timeline', 'compact']].map(([view, density]) => ({ name: `Posts ${view} ${density}`, path: `/everything?view=${view}&type=post`, density })),
  { name: 'Open card (a post)', path: '/everything?view=grid&link=ln-33', density: 'compact' },
  { name: 'Open card (a page)', path: '/everything?view=grid&link=ln-6', density: 'compact' },
  { name: `Everything, one deck as context (${DECK})`, path: `/everything?view=grid&deck=${DECK}`, density: null },
  { name: 'To-Read', path: '/everything?show=read', density: null },
  { name: `Deck (${DECK})`, path: `/decks/${DECK}`, density: null },
].filter((page) => !process.env.ONLY || page.name.toLowerCase().includes(process.env.ONLY.toLowerCase()));

const rows = [];
let worst = 0;
for (const width of WIDTHS) {
  const phone = width < 700;
  await send('Emulation.setDeviceMetricsOverride', { width, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
  for (const page of PAGES) {
    // The device's density is read before the first paint: set it on a blank page of the same origin first
    await send('Page.navigate', { url: `${base}/robots.txt` });
    await sleep(250);
    await evaluate(`(() => { try { ${page.density ? `localStorage.setItem('memex.density', '${page.density}')` : `localStorage.removeItem('memex.density')`}; } catch {} })()`);
    await send('Page.navigate', { url: base + page.path });
    await sleep(Number(process.env.SETTLE ?? 4500));
    const shifts = await evaluate('window.__shifts');
    const cls = shifts.reduce((sum, s) => sum + s.v, 0);
    const there = await evaluate(`Boolean(document.querySelector('.mc-ev-page, .mc-decks-page')) && document.querySelectorAll('[data-item-key], .mc-deck-item, .mc-deck-row').length`);
    worst = Math.max(worst, cls);
    rows.push({ width, page: page.name, cls: +cls.toFixed(4), shifts: shifts.length, items: there || 0, ok: cls <= LIMIT && Boolean(there) });
    if (process.env.SOURCES && cls > 0) console.log(width, page.name, JSON.stringify(shifts));
  }
}

console.table(rows);
// The same numbers as one line a page: 375 / 390 / 430 / 1440
for (const page of PAGES) console.log(`${page.name.padEnd(28)} ${WIDTHS.map((w) => rows.find((r) => r.width === w && r.page === page.name).cls.toFixed(4)).join(' / ')}`);
const failed = rows.filter((r) => !r.ok);
console.log(`\nworst ${worst.toFixed(4)} (limit ${LIMIT}); ${rows.length - failed.length}/${rows.length} pages ok`);
ws.close();
chrome.kill();
await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still closing */ }
process.exit(failed.length ? 1 : 0);
