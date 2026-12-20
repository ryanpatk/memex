#!/usr/bin/env node
/* eslint-env node */
/*
 * The Everything grid benchmark (docs/library-grid-performance.md). Launches
 * headless Chrome on a fresh profile (cold caches), opens <url> and measures
 * over the DevTools protocol: load (long tasks, blocking time, CLS, DOM
 * size), fast scrolling down and back up (frames, drops, long tasks, cards
 * that move against the rest on screen, blank frames), filter toggles and
 * search typing (the matcher reads every card's words too: excerpt and
 * author), then a hard refresh: how soon the cards are back from this
 * browser's IndexedDB copy (docs/scale-20k.md) and what that load costs.
 * Prints JSON. No dependencies: Node's own WebSocket.
 *
 *   node scripts/bench-grid.mjs http://localhost:4173/everything?view=grid [label]
 *   node scripts/bench-grid.mjs "http://localhost:4173/everything?view=timeline" [label]
 *
 * The page scrolls in `.mc-shell-main` (the Timeline in its own feed,
 * `.jr-scroll`, which opens at the newest entry: it is scrolled up first,
 * then down), search is Everything's search bar and the filter toggles are
 * No deck in the Decks chip's menu under it (`in:loose`, the Loose chip that
 * was), picked four times (on, off, on, off): the menu opens untimed, the
 * pick is timed. The classic Library this once measured is the tag
 * `classic-design-final`.
 *
 * Point it at fixture data only (`VITE_MEMEX_FIXTURES=large`), never at a
 * signed-in production account. CHROME=<path> overrides the browser.
 * SHIFTS=1 prints the page's layout-shift sources after load instead
 * (SHIFTS=reload: after a second, warm load). DENSITY=cozy|compact|dense
 * sets this device's density first (docs/decks.md → Density; a desktop's
 * default is compact); Dense is the List, sampled the same way.
 * HYDRATE=0 skips the hard refresh.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, label = 'run'] = process.argv.slice(2);
if (!url) {
  console.error('Usage: node scripts/bench-grid.mjs <url> [label]');
  process.exit(1);
}
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(process.env.BENCH_TMP ?? tmpdir(), 'memex-bench-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1280,800', '--force-device-scale-factor=2', '--no-first-run', '--no-default-browser-check',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* starting */ }
  await sleep(200);
}
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const msg = JSON.parse(e.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } });
const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 500));
  return res.result?.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  ${process.env.DENSITY ? `try { localStorage.setItem('memex.density', ${JSON.stringify(process.env.DENSITY)}) } catch {}` : ''}
  window.__firstCardAt = null; window.__countAt = null;
  new MutationObserver((_, mo) => {
    if (window.__firstCardAt === null && document.querySelector('[data-item-key]')) window.__firstCardAt = Math.round(performance.now());
    if (window.__countAt === null && document.querySelector('.mc-ev-count strong, .mc-ev-count-inline strong:not(.mc-ev-loaded)')) window.__countAt = Math.round(performance.now());
    if (window.__firstCardAt !== null && window.__countAt !== null) mo.disconnect();
  }).observe(document, { childList: true, subtree: true });
  window.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
  window.__cls = 0; window.__shifts = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) { window.__cls += e.value; window.__shifts.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4), src: e.sources.map((s) => { const n = s.node; return [n ? (n.className || n.nodeName).toString().slice(0, 60) : '?', Math.round(s.previousRect.y), Math.round(s.currentRect.y), Math.round(s.previousRect.height), Math.round(s.currentRect.height)]; }) }); } })).observe({ type: 'layout-shift', buffered: true });
` });
await send('Page.navigate', { url });
const results = { label };
const SCROLLER = `(document.querySelector('.mc-ev-page.is-timeline .jr-scroll') ?? document.querySelector('.mc-shell-main'))`;
const SEARCH = `document.querySelector('#mc-ev-field')`;
await sleep(6000);
if (process.env.SHIFTS === 'reload') { await send('Page.reload', {}); await sleep(6000); }
if (process.env.SHIFTS) {
  console.log(JSON.stringify(await evaluate('window.__shifts'), null, 1));
  chrome.kill();
  process.exit(0);
}
const LOAD = `(async () => {
  const lts = window.__lt;
  const lcp = performance.getEntriesByType('largest-contentful-paint').map((e) => Math.round(e.startTime)).pop();
  const mark = (name) => { const m = performance.getEntriesByName(name).pop(); return m ? { at: Math.round(m.startTime), ...m.detail } : null; };
  return { longTasks: lts.length, longestTask: Math.max(0, ...lts), totalBlockingMs: lts.reduce((s, d) => s + Math.max(0, d - 50), 0), lcp, cls: +window.__cls.toFixed(4),
    firstCardAt: window.__firstCardAt, countAt: window.__countAt,
    cacheRestored: mark('hypergarden:cache-restored'), linksSynced: mark('hypergarden:links-synced'),
    domNodes: document.querySelectorAll('*').length, mountedCards: document.querySelectorAll('[data-item-key]').length,
    // Cards that say what was saved (docs/link-content.md): posts with their words, pages with the first of their text
    cardsWithWords: document.querySelectorAll('[data-item-key] .mc-post-text, [data-item-key] .mc-card-says, .memex-row.is-post, [data-item-key] .memex-row-excerpt').length,
    layout: ['grid', 'list', 'table', 'timeline'].find((v) => document.querySelector('.mc-ev-page')?.classList.contains('is-' + v)), count: document.querySelector('.mc-ev-count')?.textContent ?? null };
})()`;
results.load = await evaluate(LOAD);

// 2. Scrolling: frames, drops, long tasks, visible shifts (cards moving against the rest), blank frames
const scrollBench = (step, ms) => evaluate(`(async () => {
  const STEP = ${step}, MS = ${ms};
  const sc = ${SCROLLER};
  const grid = document.querySelector('.memex-masonry') ?? document.querySelector('.mc-list') ?? document.querySelector('.jr-feed') ?? document.querySelector('.memex-stream-body'); const sr = sc.getBoundingClientRect(); const gr = grid.getBoundingClientRect();
  const pts = []; for (let fx = 0.1; fx < 1; fx += 0.2) for (let fy = 0.1; fy < 1; fy += 0.2) pts.push([gr.left + gr.width * fx, sr.top + sr.height * fy]);
  const lts = []; const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => lts.push(e.duration))); po.observe({ type: 'longtask' });
  let prev = new Map(); let shifts = 0, shiftPx = 0, blank = 0, maxNodes = 0, maxCards = 0; const deltas = []; let last = null; const t0 = performance.now();
  const clsStart = window.__cls;
  await new Promise((res) => { const f = (ts) => { if (last !== null) deltas.push(ts - last); last = ts; const now = new Map(); let misses = 0;
    for (const [x, y] of pts) { const el = document.elementFromPoint(x, y); const card = el && el.closest('[data-item-key]'); if (!card) { misses++; continue; } if (!now.has(card.dataset.itemKey)) now.set(card.dataset.itemKey, card.getBoundingClientRect().top); }
    const moves = []; for (const [k, top] of now) if (prev.has(k)) moves.push(top - prev.get(k));
    if (moves.length > 1) { const s = moves.slice().sort((a, b) => a - b); const med = s[Math.floor(s.length / 2)]; for (const m of moves) if (Math.abs(m - med) > 1.5) { shifts++; shiftPx += Math.abs(m - med); } }
    prev = now; if (misses > pts.length / 2) blank++;
    if (deltas.length % 15 === 0) { maxNodes = Math.max(maxNodes, document.querySelectorAll('*').length); maxCards = Math.max(maxCards, document.querySelectorAll('[data-item-key]').length); }
    sc.scrollTop += STEP; if (ts - t0 < MS && sc.scrollTop > 2 && sc.scrollTop < sc.scrollHeight - sc.clientHeight - 2) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  await new Promise((r) => setTimeout(r, 100)); po.disconnect();
  const sorted = deltas.slice().sort((a, b) => a - b);
  return { pxPerFrame: STEP, frames: deltas.length, fps: Math.round(deltas.length / (deltas.reduce((s, d) => s + d, 0) / 1000)),
    dropped: deltas.reduce((s, d) => s + Math.max(0, Math.round(d / 16.67) - 1), 0), p95Frame: Math.round(sorted[Math.floor(sorted.length * 0.95)]), longestFrame: Math.round(sorted[sorted.length - 1]),
    longTasks: lts.length, longestTask: Math.round(Math.max(0, ...lts)), visibleShifts: shifts, shiftPx: Math.round(shiftPx), blankFrames: blank, cls: +(window.__cls - clsStart).toFixed(4), maxDomNodes: maxNodes, maxMountedCards: maxCards };
})()`);
if (await evaluate(`Boolean(document.querySelector('.mc-ev-page.is-timeline'))`)) {
  // The Timeline opens at its newest entry, at the bottom: up first, then back down
  await evaluate(`${SCROLLER}.scrollTop = ${SCROLLER}.scrollHeight`);
  await sleep(500);
  results.scrollUp6000 = await scrollBench(-100, 3000);
  await sleep(800);
  results.scrollDown3000 = await scrollBench(50, 3000);
  results.scrollDown8400 = await scrollBench(140, 3000);
  await evaluate(`${SCROLLER}.scrollTop = ${SCROLLER}.scrollHeight`);
} else {
  await evaluate(`${SCROLLER}.scrollTop = 0`);
  await sleep(500);
  results.scrollDown3000 = await scrollBench(50, 3000);
  results.scrollDown8400 = await scrollBench(140, 3000);
  await sleep(800);
  results.scrollUp6000 = await scrollBench(-100, 3000);
  await evaluate(`${SCROLLER}.scrollTop = 0`);
}
await sleep(1500);

// 3. Filter toggles: time to next paint, long tasks, worst frame in the following 700ms
results.filters = await evaluate(`(async () => {
  // Decks → No deck under the search bar, picked four times (on, off, on, off); opening the menu isn't timed
  const facet = () => [...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks'));
  const noDeck = () => [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].find((b) => b.textContent.trim().startsWith('No deck'));
  const chip = () => noDeck();
  const labels = ['No deck on', 'No deck off', 'No deck on', 'No deck off'];
  const out = [];
  for (const label of labels) {
    if (!noDeck()) facet().click();
    for (let i = 0; i < 120 && !noDeck(); i++) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 300));
    const lts = []; const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => lts.push(Math.round(e.duration)))); po.observe({ type: 'longtask' });
    const deltas = []; let last = performance.now(); let stop = false; const f = (ts) => { deltas.push(ts - last); last = ts; if (!stop) requestAnimationFrame(f); }; requestAnimationFrame(f);
    await new Promise((r) => setTimeout(r, 100));
    const t = performance.now(); chip().click();
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const toPaint = Math.round(performance.now() - t);
    await new Promise((r) => setTimeout(r, 700)); stop = true; po.disconnect();
    out.push({ toggle: label, toPaint, worstFrame: Math.round(Math.max(...deltas)), longTasks: lts, emptyStateShown: !!document.querySelector('.mc-empty') });
  }
  return out;
})()`);

// 4. Search typing: real key events through CDP, Event Timing per keystroke
await evaluate(`(() => { window.__ev = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (/key|input/.test(e.name)) window.__ev.push([e.name, Math.round(e.duration), Math.round(e.processingEnd - e.processingStart)]); })).observe({ type: 'event', durationThreshold: 16 }); window.__lt.length = 0; ${SEARCH}.focus(); })()`);
for (const ch of 'kitchen') {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  await sleep(110);
}
await sleep(1200);
results.search = await evaluate(`(() => ({ slowEvents: window.__ev, worstEventMs: Math.max(0, ...window.__ev.map((e) => e[1])), longTasks: window.__lt.slice(), value: ${SEARCH}.value, count: document.querySelector('.mc-ev-count, .mc-ev-count-inline')?.textContent ?? null, cards: document.querySelectorAll('[data-item-key]').length }))()`);

// 5. A hard refresh (no HTTP cache): the cards come back from this browser's IndexedDB copy
if (process.env.HYDRATE !== '0') {
  await evaluate(`${SEARCH}.blur()`);
  await sleep(2500); // the copy is written a moment after the last change (localCache.ts)
  // The address as first opened (the search typed above is in the URL now), nothing from the HTTP cache
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.navigate', { url });
  await sleep(6000);
  results.hardRefresh = await evaluate(LOAD);
}

console.log(JSON.stringify(results, null, 1));
ws.close();
chrome.kill();
await sleep(500);
rmSync(profile, { recursive: true, force: true });
