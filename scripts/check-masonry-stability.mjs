#!/usr/bin/env node
/* eslint-env node */
/*
 * The grid holds still while scrolling, and its loading placeholder has the
 * grid's columns (docs/library-grid-performance.md → Stable while scrolling).
 * Headless Chrome over the DevTools protocol, demo data only.
 *
 * 1. Stability, on a big list (`large:20000`): every frame, every card on
 *    screen is compared with the frame before. A card that changes column is
 *    a hop; one whose place in the grid moves (not the page scrolling) is a
 *    move. Scrolled down from the top, then (after a leap into the middle, the
 *    scroll rail's jump, left to settle) up and down again, slow and fast.
 *    On the way up a column may ease by a pixel or so a frame (its offset
 *    going back to 0, MasonryLayout: at most 2% of the frame's scroll, or
 *    1.5px); that is counted apart, never a failure. Then
 *    back at the top every column must start at the grid's top. Exits 1 on
 *    any hop or any other move.
 *
 *      VITE_MEMEX_FIXTURES=large:20000 npx vite build --mode bench --outDir /tmp/memex-bench
 *      npx vite preview --outDir /tmp/memex-bench --port 4173
 *      node scripts/check-masonry-stability.mjs http://localhost:4173
 *
 * 2. The placeholder (SKELETON=<base url>, a build whose links arrive slowly
 *    so the placeholder shows): at phone, tablet and desktop widths, in
 *    Compact and Cozy, the placeholder's columns (count, left edges, widths)
 *    against the grid's when the cards arrive. Exits 1 on any difference.
 *
 *      VITE_MEMEX_FIXTURES=large:3000 VITE_MEMEX_FIXTURE_PAGE_MS=700 npx vite build --mode bench --outDir /tmp/memex-skel
 *      npx vite preview --outDir /tmp/memex-skel --port 4175
 *      SKELETON=http://localhost:4175 node scripts/check-masonry-stability.mjs http://localhost:4173
 *
 * ONLY=stability|skeleton runs one half. Never point it at a signed-in
 * production account. CHROME=<path> overrides the browser.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base] = process.argv.slice(2);
const SKELETON = process.env.SKELETON ?? null;
const ONLY = process.env.ONLY ?? '';
if (!base && !SKELETON) {
  console.error('Usage: [SKELETON=<url>] node scripts/check-masonry-stability.mjs <base url>');
  process.exit(1);
}
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'memex-stable-'));
const port = 9800 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1280,800',
  '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
], { stdio: 'ignore' });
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
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400));
  return res.result?.result?.value;
};
await send('Page.enable');
await send('Runtime.enable');

let failed = false;
const results = {};

/* ---------- 1. Stability ---------- */

const SCROLLER = `document.querySelector('.mc-shell-main')`;
/* Every frame: scroll by `step`, then compare each card on screen with the
   frame before (its column and its place in the grid, from its transform:
   no layout read). Also frame times, as bench-grid.mjs. */
const watch = (step, ms) => evaluate(`(async () => {
  const sc = ${SCROLLER};
  const grid = document.querySelector('.memex-masonry.mc-grid:not(.mc-skeleton)');
  const offset = grid.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
  const keyOf = new WeakMap();
  const read = () => {
    const out = new Map();
    const top = sc.scrollTop - offset;
    const bottom = top + sc.clientHeight;
    for (const cell of grid.children) {
      let key = keyOf.get(cell);
      if (key === undefined) { key = cell.querySelector('[data-item-key]')?.dataset.itemKey ?? null; keyOf.set(cell, key); }
      if (!key) continue;
      const m = /translate3d\\(([-\\d.e]+)px, ([-\\d.e]+)px/.exec(cell.style.transform);
      if (!m) continue;
      const x = +m[1], y = +m[2];
      if (y > bottom || y + cell.offsetHeight < top) continue;
      out.set(key, [x, y]);
    }
    return out;
  };
  let prev = read();
  let hops = 0, moves = 0, movePx = 0, eased = 0, easedMax = 0, frames = 0;
  const deltas = []; let last = null; const t0 = performance.now();
  const examples = [];
  await new Promise((res) => {
    const f = (ts) => {
      if (last !== null) deltas.push(ts - last);
      last = ts;
      const now = read();
      for (const [key, [x, y]] of now) {
        const was = prev.get(key);
        if (!was) continue;
        if (Math.abs(was[0] - x) >= 1) { hops += 1; if (examples.length < 5) examples.push(['hop', key, was[0], x]); }
        else if (${step} < 0 && Math.abs(was[1] - y) >= 0.5 && Math.abs(was[1] - y) <= Math.max(1.5, ${Math.abs(step)} * 0.02)) { eased += 1; easedMax = Math.max(easedMax, Math.abs(was[1] - y)); }
        else if (Math.abs(was[1] - y) >= 1) { moves += 1; movePx += Math.abs(was[1] - y); if (examples.length < 5) examples.push(['move', key, Math.round(was[1]), Math.round(y)]); }
      }
      prev = now; frames += 1;
      sc.scrollTop += ${step};
      if (ts - t0 < ${ms} && sc.scrollTop > 2 && sc.scrollTop < sc.scrollHeight - sc.clientHeight - 2) requestAnimationFrame(f); else res();
    };
    requestAnimationFrame(f);
  });
  const sorted = deltas.slice().sort((a, b) => a - b);
  return { pxPerFrame: ${step}, frames, fps: Math.round(deltas.length / (deltas.reduce((s, d) => s + d, 0) / 1000)),
    dropped: deltas.reduce((s, d) => s + Math.max(0, Math.round(d / 16.67) - 1), 0), worstFrame: Math.round(sorted[sorted.length - 1] ?? 0),
    columnHops: hops, visibleMoves: moves, movePx: Math.round(movePx), eased, easedMax: Math.round(easedMax * 10) / 10, examples };
})()`);

if (base && ONLY !== 'skeleton') {
  await send('Page.navigate', { url: `${base}/everything?view=grid` });
  for (let i = 0; i < 100 && !(await evaluate(`Boolean(document.querySelector('.mc-grid:not(.mc-skeleton) .memex-masonry-cell'))`)); i++) await sleep(200);
  await sleep(2500);
  const leap = async (fraction) => {
    await evaluate(`(() => { const sc = ${SCROLLER}; sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * ${fraction}); })()`);
    await sleep(2000); // the leap's first frame shows estimates; then it settles
  };
  await evaluate(`${SCROLLER}.scrollTop = 0`);
  await sleep(800);
  results.downFromTop = await watch(140, 3000);
  await leap(0.5);
  results.upAfterLeap = await watch(-100, 3000);
  results.slowUp = await watch(-20, 2000);
  await leap(0.75);
  results.downAfterLeap = await watch(140, 3000);
  results.upFast = await watch(-240, 2000);
  // Back to the top: the columns' offsets have eased to 0, each column starts at the grid's top
  await evaluate(`${SCROLLER}.scrollTo({ top: 0 })`);
  await sleep(1200);
  results.topAligned = await evaluate(`(() => {
    const grid = document.querySelector('.memex-masonry.mc-grid:not(.mc-skeleton)');
    const tops = new Map();
    for (const cell of grid.children) {
      const m = /translate3d\\(([-\\d.e]+)px, ([-\\d.e]+)px/.exec(cell.style.transform);
      if (!m) continue;
      const x = Math.round(+m[1]), y = +m[2];
      tops.set(x, Math.min(tops.get(x) ?? Infinity, y));
    }
    return [...tops.values()].every((y) => Math.abs(y) < 1) ? 'yes' : JSON.stringify([...tops]);
  })()`);
  for (const [name, run] of Object.entries(results)) {
    if (typeof run !== 'object') continue;
    const ok = run.columnHops === 0 && run.visibleMoves === 0;
    if (!ok) failed = true;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(14)} ${String(run.fps).padStart(3)}fps dropped ${run.dropped} worst ${run.worstFrame}ms · column hops ${run.columnHops} · on-screen moves ${run.visibleMoves} (${run.movePx}px) · easing ${run.eased} card-frames (≤${run.easedMax}px)${run.examples.length && !ok ? ` ${JSON.stringify(run.examples)}` : ''}`);
  }
  if (results.topAligned !== 'yes') failed = true;
  console.log(`${results.topAligned === 'yes' ? 'ok  ' : 'FAIL'} every column starts at the top again${results.topAligned === 'yes' ? '' : `: ${results.topAligned}`}`);
}

/* ---------- 2. The placeholder's columns ---------- */

if (SKELETON && ONLY !== 'stability') {
  // Records the placeholder's columns the first frame it shows, then the grid's once its cards are in
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__skel = null; window.__grid = null;
    const cols = (els) => els.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; });
    const tick = () => {
      if (!window.__skel) {
        const s = document.querySelector('.mc-skeleton');
        if (s) window.__skel = cols([...s.querySelectorAll('.mc-skeleton-col')]);
      }
      const g = document.querySelector('.memex-masonry.mc-grid:not(.mc-skeleton):not(.is-settling)');
      if (g && g.children.length >= 1) {
        const seen = new Map();
        for (const c of g.children) { const r = c.getBoundingClientRect(); if (!c.classList.contains('is-wide')) seen.set(Math.round(r.left), Math.round(r.width)); }
        window.__grid = [...seen].sort((a, b) => a[0] - b[0]);
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  ` });
  const WIDTHS = (process.env.WIDTHS ?? '375,390,430,768,1024,1280,1440,1728').split(',').map(Number);
  const rows = [];
  for (const density of ['compact', 'cozy']) {
    for (const width of WIDTHS) {
      const mobile = width < 600;
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
      // A cold load every time: nothing from this browser's copy, so the placeholder shows
      await send('Storage.clearDataForOrigin', { origin: new URL(SKELETON).origin, storageTypes: 'indexeddb,local_storage,cache_storage,service_workers' });
      await send('Page.navigate', { url: `${SKELETON}/everything?view=grid` });
      await sleep(300);
      await evaluate(`localStorage.setItem('memex.density', ${JSON.stringify(density)})`);
      await send('Storage.clearDataForOrigin', { origin: new URL(SKELETON).origin, storageTypes: 'indexeddb' });
      await send('Page.reload', { ignoreCache: true });
      let state = null;
      for (let i = 0; i < 100; i++) {
        await sleep(150);
        state = await evaluate(`({ skel: window.__skel, grid: window.__grid })`).catch(() => null);
        if (state?.grid) break;
      }
      const skel = state?.skel ?? null;
      const grid = state?.grid ?? null;
      const same = skel && grid && skel.length === grid.length && skel.every(([l, w], i) => Math.abs(l - grid[i][0]) <= 1 && Math.abs(w - grid[i][1]) <= 1);
      if (!same) failed = true;
      rows.push({ density, width, skeleton: skel ? skel.length : 'not seen', grid: grid ? grid.length : 'not seen', same: Boolean(same) });
      console.log(`${same ? 'ok  ' : 'FAIL'} placeholder ${density.padEnd(7)} ${String(width).padStart(4)}px: ${skel ? skel.length : '–'} columns, grid ${grid ? grid.length : '–'}${same ? '' : ` ${JSON.stringify({ skel, grid })}`}`);
    }
  }
  results.skeleton = rows;
  await send('Emulation.clearDeviceMetricsOverride');
}

if (process.env.JSON) console.log(JSON.stringify(results, null, 1));
ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
