#!/usr/bin/env node
/* eslint-env node */
/*
 * Spaces left the interface (Milestone A, docs/DECISIONS.md 2026-12-12): this
 * check used to cover the space pill row, the sticky bar, Edit spaces and
 * dropping a card on a space. All of that is gone from the app, so those
 * parts were retired with it. What it checks now, on demo data:
 *   - the Everything count is identical in Grid, List and Table, at desktop
 *     and phone width (core stream/cardsCount.ts)
 *   - no way to file into a space is left: no pill row or “New space” on
 *     Everything, no “Move to…” on the selection bar, no “Space” on an open
 *     card, no “Spaces” row in Settings; an old space page address lands on
 *     Everything
 *   - the drop tray: opens on a real drag of a link card in Grid, List and
 *     Table with the decks opened last, + New deck and Pin (never a space);
 *     dropping adds to the deck (“Already in…” the second time), makes a
 *     deck (Undo takes it away), or pins; it closes when the drag ends; a
 *     note doesn't open it (only links go in a deck)
 * Prints a table and exits 1 on any failure. SHOTS=<dir> saves screenshots.
 *
 *   VITE_MEMEX_FIXTURES=1 npx vite --port 5391
 *   node scripts/check-spaces.mjs http://localhost:5391
 *
 * Demo data only (VITE_MEMEX_FIXTURES): it makes decks and pins in the
 * in-memory fixture, which a reload forgets. Never point it at a signed-in
 * production account. CHROME=<path> overrides the browser.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base] = process.argv.slice(2);
if (!base) {
  console.error('Usage: node scripts/check-spaces.mjs <base url>');
  process.exit(1);
}
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'memex-spaces-'));
const port = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* starting */ }
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
let dragData = null;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Input.dragIntercepted') dragData = msg.params.data;
  if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.exception?.description?.slice(0, 200));
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
});
const send = (method, params = {}) => new Promise((resolve) => { id += 1; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 30000 });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 300));
  return res.result?.result?.value;
};
const key = async (k, vk = k === 'Escape' ? 27 : 0) => {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
  await sleep(250);
};
const size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
const go = async (path) => { await send('Page.navigate', { url: base + path }); await sleep(2200); };
const shot = async (name) => {
  if (!SHOTS) return;
  const { result } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(result.data, 'base64'));
};
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });

/**
 * A real drag, the way a person makes one: the mouse goes down on a link
 * card and moves past the drag threshold, so Chrome itself fires dragstart
 * (pointer events, then pointercancel) and hands the drag to us
 * (Input.setInterceptDrags) instead of the operating system.
 */
const startDrag = async (sel = '[data-item-key^="link:"]') => {
  dragData = null;
  const src = await evaluate(`(() => {
    const card = [...document.querySelectorAll(${JSON.stringify(sel)})].find((c) => { if (c.closest('.mc-stick')) return false; const r = c.getBoundingClientRect(); return r.top > 240 && r.top < innerHeight - 160; });
    if (!card) return null; const r = card.getBoundingClientRect(); return { key: card.dataset.itemKey, x: r.left + r.width / 2, y: r.top + 40 };
  })()`);
  if (!src) return { key: null, pills: [] };
  await send('Input.setInterceptDrags', { enabled: true });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: src.x, y: src.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: src.x, y: src.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: src.x + i * 6, y: src.y - i * 6, button: 'left', buttons: 1 });
    await sleep(25);
  }
  await sleep(300);
  window_ = src;
  return { key: src.key, started: Boolean(dragData), pills: await evaluate(`[...document.querySelectorAll('.mc-tray .mc-pill')].map((p) => p.textContent.trim())`) };
};
let window_ = null;
/** Drops the drag on the tray pill reading `text` with real drag events, then lets go of the mouse. */
const dropOn = async (text) => {
  const target = await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-tray .mc-pill')].find((p) => p.textContent.trim() === ${JSON.stringify(text)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (target && dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', x: target.x, y: target.y, data: dragData });
    await send('Input.dispatchDragEvent', { type: 'dragOver', x: target.x, y: target.y, data: dragData });
    await sleep(80);
    await send('Input.dispatchDragEvent', { type: 'drop', x: target.x, y: target.y, data: dragData });
  } else if (dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragCancel', x: 0, y: 0, data: dragData });
  }
  const at = target ?? window_;
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', buttons: 0, clickCount: 1 });
  await send('Input.setInterceptDrags', { enabled: false });
  await sleep(500);
  return target ? 'ok' : 'no target';
};
const toasts = () => evaluate(`[...document.querySelectorAll('.mc-toast')].map((t) => t.textContent).join(' | ')`);

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

try {
  const EVERYTHING = '/everything?view=grid';
  // 0. The count is the same in every layout and at every width (the
  //    599-on-the-phone vs 1,023-on-the-laptop bug: it was the length of the
  //    layout's own list, and a device left on List counted differently)
  const count = () => evaluate(`[...document.querySelectorAll('.mc-ev-count strong, .mc-ev-count-inline strong')].find((el) => el.getBoundingClientRect().width > 0)?.textContent ?? null`);
  const counts = {};
  for (const [w, h, mobile, path, name] of [
    [1440, 900, false, '/everything?view=grid', 'desktop Grid'],
    [1440, 900, false, '/everything?view=list', 'desktop List'],
    [1440, 900, false, '/everything?view=table', 'desktop Table'],
    [390, 844, true, '/everything?view=list', 'phone List'],
    [390, 844, true, '/everything?view=grid', 'phone Grid'],
  ]) {
    await size(w, h, mobile);
    await go(path);
    counts[name] = await count();
  }
  const values = Object.values(counts);
  check('the Everything count is the same in every layout and width', values[0] && values.every((v) => v === values[0]), JSON.stringify(counts));
  await size(1440, 900);

  // 1. No way to file into a space is left
  await go(EVERYTHING);
  check('Everything has no space pill row and no “New space”', await evaluate(`!document.querySelector('.mc-page .mc-pills') && !document.querySelector('[aria-label="New space"]') && !document.querySelector('.mc-stick')`));
  await evaluate(`[...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].slice(0, 2).forEach((c) => c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true })))`);
  await sleep(400);
  const bar = await evaluate(`[...document.querySelectorAll('.mc-selbar button')].map((b) => b.textContent.trim()).filter(Boolean)`);
  check('the selection bar offers decks, not “Move to…”', bar.some((t) => t.startsWith('New deck')) && bar.some((t) => t.startsWith('Add to deck')) && !bar.some((t) => /Move to/.test(t)), bar.join(' · '));
  await key('Escape');
  await go(`${EVERYTHING}&link=ln-10`);
  const open = await evaluate(`[...document.querySelectorAll('dialog[open] .mc-open-spaces button')].map((b) => b.textContent.trim())`);
  check('an open card offers “Deck”, not “Space”', open.includes('Deck') && !open.includes('Space'), open.join(' · '));
  await key('Escape');
  await evaluate(`document.querySelector('.mc-top .mc-avatar').click()`);
  await sleep(300);
  await evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes('Settings'))?.click()`);
  await sleep(500);
  const settings = await evaluate(`document.querySelector('dialog[open]')?.textContent ?? ''`);
  check('Settings has no “Spaces: order and hiding”', settings.length > 0 && !/Spaces: order/.test(settings));
  await key('Escape');
  await go('/spaces/sp-kitchen');
  check('an old space page address lands on Everything', (await evaluate('location.pathname')) === '/everything', await evaluate('location.pathname + location.search'));

  // 2. The drop tray (scrolled down)
  const SPACES = ['Kitchen reno', 'Job search', 'Kyoto trip', 'Reading'];
  await go(EVERYTHING);
  await evaluate(`document.querySelector('.mc-shell-main').scrollTop = 500`);
  await sleep(500);
  const drag = await startDrag();
  check('a real drag of a link card starts, and the tray opens', drag.started && drag.pills.length > 2, `${drag.started}; ${drag.pills.join(' · ')}`);
  check('the tray says “Drop on a deck”', (await evaluate(`document.querySelector('.mc-tray-title')?.textContent`)) === 'Drop on a deck');
  check('the tray offers decks, + New deck and Pin, never a space', ['Watch later', 'Plaster', 'New deck', 'Pin'].every((n) => drag.pills.includes(n)) && !SPACES.some((n) => drag.pills.includes(n)), drag.pills.join(' · '));
  // Some browsers still send a pointer move while the button is held mid-drag; that closed the tray
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 300, button: 'left', buttons: 1 });
  await sleep(150);
  check('the tray stays open while the drag goes on', await evaluate(`Boolean(document.querySelector('.mc-tray'))`));
  await shot('tray');
  await dropOn('Watch later');
  const first = await toasts();
  check('dropping on a deck adds the link (or says it’s there already)', /Added 1 link to “Watch later”\.Undo|Already in “Watch later”/.test(first), first);
  check('the tray folds away after the drop', !(await evaluate(`Boolean(document.querySelector('.mc-tray'))`)));
  await startDrag();
  await dropOn('Watch later');
  const second = await toasts();
  check('the same card again: “Already in…”', /Already in “Watch later”/.test(second), second);

  const before = (await startDrag()).pills.length;
  await dropOn('New deck');
  const made = await toasts();
  check('dropping on + New deck makes a deck of it, with Open and Undo', /Deck “New deck” made · 1/.test(made) && /Open/.test(made) && /Undo/.test(made), made);
  const withNew = await startDrag();
  await dropOn(null);
  check('…and the new deck is in the tray next time', withNew.pills.length === before + 1, `${before} → ${withNew.pills.length}`);
  check('letting go anywhere else adds nothing and closes the tray', !(await evaluate(`Boolean(document.querySelector('.mc-tray'))`)));
  await startDrag();
  await dropOn('New deck');
  await evaluate(`[...document.querySelectorAll('.mc-toast button')].find((b) => b.textContent.trim() === 'Undo')?.click()`);
  await sleep(500);
  const afterUndo = await startDrag();
  await dropOn(null);
  check('Undo takes the new deck away again', afterUndo.pills.length === before + 1, `${afterUndo.pills.length}`);

  const pinsBefore = await evaluate(`document.querySelector('.mc-top .mc-pins-btn')?.getAttribute('aria-label')`);
  await startDrag();
  await dropOn('Pin');
  const pinsAfter = await evaluate(`document.querySelector('.mc-top .mc-pins-btn')?.getAttribute('aria-label')`);
  const pinToast = await toasts();
  check('dropping on Pin pins the site (or says it’s pinned)', (pinsBefore !== pinsAfter && /Pinned/.test(pinToast)) || /Already pinned/.test(pinToast), `${pinsBefore} → ${pinsAfter}; ${pinToast}`);

  const note = await startDrag('[data-item-key^="note:"]');
  await dropOn(null);
  check('a note doesn’t open the tray (only links go in a deck)', note.key !== null && note.pills.length === 0, `${note.key}: ${note.pills.join(' · ')}`);

  // 2b. The tray opens in every layout
  for (const view of ['list', 'table']) {
    await go(`/everything?view=${view}`);
    const d = await startDrag('[data-item-key^="link:"]');
    check(`${view}: a drag opens the tray`, d.started && d.pills.includes('New deck'), `${d.key}; ${d.pills.length} pills`);
    await dropOn(null);
  }

  // 3. Dark
  await go(EVERYTHING);
  await evaluate(`document.documentElement.setAttribute('data-theme', 'dark')`);
  await startDrag();
  await shot('tray-dark');
  await dropOn(null);
} catch (error) {
  check('script ran', false, error.message);
}

const width = Math.max(...results.map((r) => r.name.length));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(width)}  ${r.detail}`);
const relevantErrors = errors.filter((e) => e && !/favicon|Failed to load resource/.test(e));
if (relevantErrors.length) console.log(`console errors:\n  ${relevantErrors.join('\n  ')}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
ws.close();
chrome.kill();
await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still closing */ }
process.exit(failed || relevantErrors.length ? 1 : 0);
