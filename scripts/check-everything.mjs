#!/usr/bin/env node
/* eslint-env node */
/*
 * Everything (the one page of every card; docs/library-views.md), end to
 * end in the production bundle against the stand-in Supabase
 * (scripts/lib/fake-supabase.mjs), like check-decks.mjs:
 *
 *   - landing: a desktop and a phone both open on /everything, the desktop
 *     in the grid and the phone in the Timeline the first time; the layout
 *     you choose is remembered on the device
 *   - nav: the top bar is the wordmark, Go to (⌘K), the three sync keys (a
 *     desktop only), the light/dark key and the account: no tabs, no To-Read, no Pinned (/decks, /to-read, an old
 *     ?show=decks or ?show=read land on Everything), no Journal or Tasks; on a phone the bar fits 375px;
 *     Tasks and the Timeline are in the account menu and ⌘K
 *   - the sync keys (X, Pinterest, YouTube), against an invented extension on
 *     the page: the light/dark key's size and edge, evenly spaced, no shift; with no extension a press
 *     opens Settings → Sync; one press is one run, shown on the key and in
 *     Settings alike; the others wait; a toast and a tick when it's done; a
 *     run started in Settings shows on its key
 *   - old addresses (/library, /journal, /home, /notes, /spaces/:id) land on
 *     Everything and keep their filters
 *   - the search bar: / focuses it; typing narrows the count; site: and
 *     type: stack as chips (space, Enter) without opening the save sheet;
 *     -word, a "quoted phrase" and a date word stack on Enter; a chip's ×
 *     and Backspace take one off; Esc clears the selection, then the text,
 *     then the chips
 *   - the sort starts at Newest saved and a chosen sort stays in the
 *     address; ⌘K has no Inbox (hidden for now)
 *   - the chips under the bar (type, site, Decks with No deck; the Saved
 *     facet is hidden, saved: typed still filters) write the address, and
 *     the address alone restores them; type:task shows tasks
 *   - the Timeline: renders, newest at the bottom, its composer docked; a
 *     jot shows within 50ms on a slow network, reaches the server once, and
 *     fetches no list again; the search bar filters the feed
 *   - staging: X stages the card under the pointer and the tray opens,
 *     docked: the grid narrows to fewer columns and the card at the top of
 *     the screen stays put; Esc keeps the staged cards; Clear empties the
 *     tray and the grid widens again; ⌘A stages all
 *   - dates: a card's date is when it was saved (Grid, a post's card, the
 *     List, the Table's Saved column, the open card's “saved”), never when
 *     its row last changed or the post was written (“posted”, in the open
 *     card only); under Recently updated a List row says “Updated …”
 *   - Back to top: hidden (inert, aria-hidden) until a screen down, then
 *     bottom right with nothing over it; Enter goes up and focuses the
 *     heading; going while focused keeps focus in the page; from far down
 *     a jump then a glide, one jump with reduced motion; beside the staging
 *     tray's panel, clear of its pill, none in the Timeline; on a phone
 *     above the field and the tray's pill, hidden under the tray's sheet
 *   - the scroll rail: past three screens of the grid, a slider in the
 *     gutter, dated by the sort (ticks the cards' own room apart, labels in
 *     Geist Mono), quiet at rest; hover or a scroll wakes it (labels, a date
 *     pill), and it rests again; a press jumps (on a period's tick, the pill
 *     names it), a drag scrubs and selects nothing, the keys step; a title
 *     sort shows position only; none for a short list, the List, the Table
 *     or the Timeline; between the cards and the staging tray, above Back to
 *     top and the tray's pill; contrast in light and dark, reduced motion;
 *     a long deck (dated); on a phone only while
 *     scrolling, a 44px thumb a finger can drag
 *
 *   node scripts/check-everything.mjs       (about two minutes)
 *   NO_BUILD=<dir> …   reuse a build
 *   BUDGET=250 …       a slower machine (CI)
 *   ONLY=landing,nav,sync,redirects,search,chips,timeline,select,dates,top,rail   some of it
 *
 * Local only: no account, no real data, no network. Exits 1 on any failure.
 * CHROME=<path> overrides the browser; SHOTS=<dir> saves screenshots.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from './lib/fake-supabase.mjs';
import { fractionAt, lensStrength, linearToVisual, visualToLinear } from '../src/components/cards/scrollRailRules.ts';
import { API_PORT, buildApp, serveApp, sleep, startChrome } from './lib/capture-lab.mjs';

const BUDGET_MS = Number(process.env.BUDGET ?? 50);
const here = fileURLToPath(new URL('.', import.meta.url));
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const built = process.env.NO_BUILD ?? mkdtempSync(join(tmpdir(), 'memex-build-'));
if (!process.env.NO_BUILD) buildApp(built);
const api = await startFakeSupabase({ port: API_PORT, image: readFileSync(join(here, 'fixture-images/photo-0.75.jpg')), scrape: 400 });
const app = await serveApp(built);
const chrome = await startChrome(api);
await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.$ = (sel) => document.querySelector(sel);
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text));
    window.$fill = (el, value) => { const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
    window.$key = (el, key, more) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
    // The count the page shows (beside the bar on a desktop, in the chip row on a phone)
    window.$count = () => { const el = [...document.querySelectorAll('.mc-ev-count strong, .mc-ev-count-inline strong')].find((e) => e.getBoundingClientRect().width > 0); return el ? Number(el.textContent.replace(/\\D/g, '')) : null; };
    window.$chips = () => [...document.querySelectorAll('.mc-ev-chip')].map((el) => el.dataset.chip);
    window.$layout = () => ['grid', 'list', 'table', 'timeline', 'note'].find((v) => document.querySelector('.mc-ev-page')?.classList.contains('is-' + v));
    window.$param = (name) => new URLSearchParams(location.search).get(name);
    window.$entry = (text) => [...document.querySelectorAll('.jr-feed [data-item-key]')].find((el) => el.textContent.includes(text));
    window.$time = (act, shown, limit = 12000) => new Promise((resolve) => {
      const start = performance.now();
      act();
      const look = () => {
        const now = performance.now();
        let there = false;
        try { there = Boolean(shown()); } catch {}
        if (there) resolve(now - start);
        else if (now - start > limit) resolve(null);
        else requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  `,
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) console.error(`FAIL  ${name}  (${detail})`);
};
const shot = async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), await chrome.shot()); };
const until = async (test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await sleep(50);
  }
  return false;
};
const run = (code) => chrome.evaluate(`(() => { ${code} })()`);
const get = (expression) => chrome.evaluate(expression);
const ready = (expression, ms = 8000) => chrome.waitFor(expression, ms);
/** ⌘ on a Mac, Ctrl elsewhere (DevTools modifier bits: Ctrl 2, Meta 4), as the app reads them. */
const MOD = process.platform === 'darwin' ? 4 : 2;
const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = api.rows;

const slow = (on) => (on ? chrome.throttle(400, 400) : chrome.throttle(0, 0));
const screen = (width, height = 844) =>
  chrome.send('Emulation.setDeviceMetricsOverride', width < 700 ? { width, height, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
const LOADED = `document.querySelector('.mc-ev-page') && (document.querySelectorAll('[data-item-key]').length > 2)`;
const open = async (path, there = LOADED) => {
  await slow(false);
  await chrome.go(app.url + path);
  await sleep(300);
  await ready(there, 30000);
  await sleep(1200);
};
const GRID = '/everything?view=grid';
const FIELD = `document.querySelector('#mc-ev-field')`;
const isListFetch = ({ method, path, query }) =>
  method === 'HEAD' ||
  (method === 'GET' && /\/(tasks|self_messages|profiles|links|notes|profile_links|profile_notes|profile_tasks|decks|deck_links)$/.test(path) && !/=eq\.|limit=1(&|$)/.test(query));
const synced = () => until(() => get(`Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length === 0`), 20000);
/** Types into the search bar as a person does: real key events, one a character. */
const type = async (text) => {
  await run(`${FIELD}.focus()`);
  for (const ch of text) await chrome.key(ch, /[a-z0-9 ]/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : 0, ch);
  await sleep(120);
};
/** A plain letter key, with the cursor in no field. */
const letter = async (ch) => {
  await run(`document.activeElement?.blur()`);
  await chrome.key(ch, ch.toUpperCase().charCodeAt(0), ch);
  await sleep(150);
};
const value = () => get(`${FIELD}.value`);
const count = () => get('$count()');
const chips = () => get('$chips()');
/** The count once it has stopped changing (typing filters after a beat). */
const settled = async () => {
  let last = await count();
  for (let i = 0; i < 20; i++) {
    await sleep(150);
    const now = await count();
    if (now === last && now !== null) return now;
    last = now;
  }
  return last;
};

const only = process.env.ONLY?.split(',');
const section = async (name, steps) => {
  if (only && !only.includes(name)) return;
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

/* ---------- Landing, and the layout a device remembers ---------- */

await section('landing', async () => {
  await screen(1440);
  await open('/home', `location.pathname !== '/home' && ${LOADED}`);
  check('A desktop opens on /everything', (await get('location.pathname')) === '/everything', await get('location.pathname + location.search'));
  check('…in the grid the first time, Compact', (await get('$layout()')) === 'grid' && (await get(`$('.mc-ev-page').classList.contains('mc-density-compact')`)), await get('$layout()'));
  check('…and the tab is titled Everything', (await get('document.title')) === 'Everything · HyperGarden', await get('document.title'));
  await open('/', LOADED);
  check('The root address opens Everything too', (await get('location.pathname')) === '/everything', await get('location.pathname'));

  await run(`document.querySelector('[aria-label="View options"]').click()`);
  await ready(`$has('.mc-view-layouts [role="radio"]', 'List')`);
  check('The View panel offers Grid, List, Table and Timeline', await get(`['Grid', 'List', 'Table', 'Timeline'].every((t) => $has('.mc-view-layouts [role="radio"]', t))`), await get(`[...document.querySelectorAll('.mc-view-layouts [role="radio"]')].map((b) => b.textContent.trim()).join(' · ')`));
  await run(`$has('.mc-view-layouts [role="radio"]', 'List').click()`);
  await ready(`$layout() === 'list'`);
  await open('/everything', LOADED);
  check('The layout you chose is remembered on the device', (await get('$layout()')) === 'list', await get('$layout()'));
  await run(`localStorage.removeItem('memex.stream-view')`);

  await screen(390);
  await open('/home', `location.pathname !== '/home' && document.querySelector('.mc-ev-page')`);
  check('A phone opens on /everything', (await get('location.pathname')) === '/everything', await get('location.pathname + location.search'));
  check('…in the Timeline the first time', await ready(`$layout() === 'timeline' && document.querySelector('.jr-composer-input')`, 8000), await get('$layout()'));
  check('…and the tab is titled Timeline', (await get('document.title')) === 'Timeline · HyperGarden', await get('document.title'));
  await shot('phone-landing');
  await run(`document.querySelector('[aria-label="View options"]').click()`);
  await ready(`$has('.mc-view-layouts [role="radio"]', 'Grid')`);
  await run(`$has('.mc-view-layouts [role="radio"]', 'Grid').click()`);
  await ready(`$layout() === 'grid' && ${LOADED}`);
  await sleep(600);
  check('A phone’s grid is Compact, two columns', (await get(`$('.mc-ev-page').classList.contains('mc-density-compact')`)) && (await get(`new Set([...document.querySelectorAll('.mc-grid .memex-masonry-cell')].map((el) => Math.round(el.getBoundingClientRect().left))).size`)) === 2);
  await open('/everything', LOADED);
  check('…and the phone remembers the grid', (await get('$layout()')) === 'grid', await get('$layout()'));
  await run(`localStorage.removeItem('memex.stream-view')`);
  await screen(1440);
});

/* ---------- Navigation ---------- */

await section('nav', async () => {
  await open(GRID);
  const head = await get(`[...document.querySelectorAll('.mc-top :is(a, button)')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => el.getAttribute('aria-label') ?? el.textContent.trim())`);
  check('The top bar is the wordmark, Go to, the sync keys, the light/dark key and the account: no tabs, no To-Read, no Pinned', !(await get(`Boolean(document.querySelector('.mc-top .mc-seg, .mc-top .hg-switch-toggle, .mc-top .mc-pins-btn'))`)) && head.length === 7 && /HyperGarden/.test(head[0]) && /^Go to/.test(head[1]) && head.slice(2, 5).join() === 'Sync X bookmarks,Sync Pinterest pins,Sync YouTube likes' && /^Account/.test(head[6]), head.join(' · '));
  check('The wordmark is HyperGarden: Hyper bold, Garden regular, in royal blue', await get(`(() => { const h = document.querySelector('.mc-wm .hg-wm-hyper'); const g = document.querySelector('.mc-wm .hg-wm-garden'); if (!h || !g) return false; const hs = getComputedStyle(h), gs = getComputedStyle(g); return document.querySelector('.mc-wm .hg-wordmark').textContent === 'HyperGarden' && Number(hs.fontWeight) >= 700 && Number(gs.fontWeight) === 400 && hs.color === 'rgb(1, 53, 225)' && !document.querySelector('.mc-wm svg'); })()`));
  await open('/decks');
  check('/decks lands on Everything', await ready(`location.pathname === '/everything' && !location.search.includes('show=decks')`, 8000), await get('location.pathname + location.search'));
  await open('/everything?show=decks&view=grid');
  check('An old ?show=decks is dropped and nothing extra shows', await ready(`!location.search.includes('show=') && location.search.includes('view=grid')`, 8000) && (await get(`!document.querySelector('.hg-deck-strip')`)), await get('location.pathname + location.search'));
  await open(GRID);
  check('…with no Journal or Tasks anywhere in the bar', !/Journal|Tasks/.test(await get(`document.querySelector('.mc-top').textContent`)));
  check('…and Go to opens ⌘K', await (async () => { await run(`$('.mc-top .hg-goto-btn').click()`); const shown = await ready(`document.querySelector('dialog.mc-goto[open] input')`, 4000); await chrome.escape(); await sleep(300); return shown; })());
  await open('/to-read');
  check('/to-read lands on Everything', await ready(`location.pathname === '/everything' && !location.search.includes('show=')`, 8000), await get('location.pathname + location.search'));
  await open('/everything?show=read&view=grid');
  check('An old ?show=read is dropped: Everything, no reading list', await ready(`!location.search.includes('show=') && !document.querySelector('.mc-ev-page.is-reading')`, 8000), await get('location.pathname + location.search'));
  await open(GRID);
  check('…with the Inbox hidden for now (SHOW_INBOX), its page still at /inbox', await get(`!$('.mc-top .mc-inbox-btn') && !/Inbox/.test($('.mc-top').textContent)`));

  await run(`$('.mc-avatar').click()`);
  await ready(`document.querySelector('[role="menu"][aria-label="Account"]')`);
  const menu = await get(`[...document.querySelectorAll('[role="menu"][aria-label="Account"] [role="menuitem"]')].map((el) => el.textContent.trim())`);
  check('The account menu has Timeline and Tasks', menu.some((t) => t.startsWith('Timeline')) && menu.some((t) => t.startsWith('Tasks')), menu.join(' · '));
  check('…Tasks with no count beside it', menu.filter((t) => t.startsWith('Tasks')).every((t) => !/\d/.test(t)), menu.find((t) => t.startsWith('Tasks')));
  await run(`$has('[role="menu"][aria-label="Account"] [role="menuitem"]', 'Tasks').click()`);
  check('…and Tasks opens the Tasks page', await ready(`location.pathname === '/tasks' && document.querySelector('[data-task-row]')`, 8000), await get('location.pathname'));

  await open(GRID);
  await run(`$('.mc-avatar').click()`);
  await ready(`$has('[role="menu"][aria-label="Account"] [role="menuitem"]', 'Timeline')`);
  await run(`$has('[role="menu"][aria-label="Account"] [role="menuitem"]', 'Timeline').click()`);
  check('Timeline (account menu) opens Everything in the Timeline', await ready(`location.pathname === '/everything' && $layout() === 'timeline'`, 8000), await get('location.pathname + location.search'));

  for (const [word, there, what] of [['Tasks', `location.pathname === '/tasks'`, 'the Tasks page'], ['Timeline', `location.pathname === '/everything' && $layout() === 'timeline'`, 'the Timeline']]) {
    await open(GRID);
    await chrome.key('k', 75, '', MOD); // ⌘K (Ctrl+K off a Mac)
    await ready(`document.querySelector('dialog.mc-goto[open] input')`);
    await chrome.paste(word);
    const found = await ready(`$has('.mc-goto-row.is-active', '${word}')`, 4000);
    await chrome.enter();
    check(`⌘K finds ${word}, and Enter opens ${what}`, found && (await ready(there, 8000)), await get('location.pathname + location.search'));
  }

  // The Inbox is hidden for now (SHOW_INBOX): ⌘K doesn't offer it either
  await open(GRID);
  await chrome.key('k', 75, '', MOD);
  await ready(`document.querySelector('dialog.mc-goto[open] input')`);
  await chrome.paste('Inbox');
  await sleep(500);
  check('⌘K offers no Inbox while it’s hidden', await get(`![...document.querySelectorAll('.mc-goto-row')].some((el) => /^Inbox/.test(el.textContent.trim()))`), await get(`[...document.querySelectorAll('.mc-goto-row')].map((el) => el.textContent.trim()).join(' · ')`));
  await chrome.escape();
  await sleep(300);

  // The default sort: newest saved first, with nothing in the address
  await open(GRID);
  const sortLabel = () => get(`$('.mc-ev-sort')?.textContent.trim()`);
  check('The sort starts at Newest saved, with no sort= in the address', (await sortLabel()) === 'Newest saved' && (await get(`$param('sort')`)) === null, `${await sortLabel()} · ${await get('location.search')}`);
  const newest = await get(`document.querySelector('.mc-grid [data-item-key]')?.dataset.itemKey`);
  const savedAt = new Map([
    ...rows('links').map((r) => [`link:${r.id}`, r.created_at]),
    ...rows('notes').map((r) => [`note:${r.id}`, r.created_at]),
    ...rows('tasks').filter((t) => !t.is_done).map((r) => [`task:${r.id}`, r.created_at]),
    ...rows('self_messages').map((r) => [`jot:${r.id}`, r.created_at]),
  ]);
  const newestAt = Math.max(...[...savedAt.values()].map((at) => Date.parse(at)));
  check('…and the first card is the one saved last', Date.parse(savedAt.get(newest)) === newestAt, `${newest} at ${savedAt.get(newest)} vs ${new Date(newestAt).toISOString()}`);

  // A sort you chose stays in the address
  await open('/everything?view=list&q=copper&type=link&in=loose&sort=updated%3Adesc', `document.querySelector('.mc-ev-page') && $count() !== null`);
  check('A sort you chose (Recently updated) shows as chosen', (await sortLabel()) === 'Recently updated', await sortLabel());

  for (const width of [375, 390, 430]) {
    await screen(width);
    await open(GRID);
    const navAndBar = await get(`(() => {
      const tabs = [...document.querySelectorAll('.mc-top .mc-top-right > button, .mc-top .mc-top-right > * > button')].filter((el) => el.getBoundingClientRect().width > 0).map((el) => { const r = el.getBoundingClientRect(); return { text: el.getAttribute('aria-label') ?? el.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= 0 && r.right <= innerWidth + 0.5 }; });
      const field = document.querySelector('.mc-ev-field');
      const plus = field?.querySelector('.mc-plus');
      const fr = field?.getBoundingClientRect();
      const pr = plus?.getBoundingClientRect();
      // The + inside the field (Hypergarden) draws smaller than it presses: its ::after reaches the field's edge
      const grow = plus ? Math.max(0, -parseFloat(getComputedStyle(plus, '::after').top) || 0) : 0;
      return {
        tabs,
        bottomField: fr && pr ? { inside: fr.left >= 0 && fr.right <= innerWidth + 0.5 && fr.bottom <= innerHeight + 0.5 && fr.top > innerHeight / 2, plusLabel: plus.getAttribute('aria-label'), plusW: Math.round(pr.width + 2 * grow), plusH: Math.round(pr.height + 2 * grow) } : null,
      };
    })()`);
    check(`${width}px: the header is Go to, light/dark and the account (no tabs) and search/+ sit at the bottom`, navAndBar.tabs.length === 3 && !(await get(`Boolean($('.hg-sync'))`)) && !navAndBar.tabs.some((b) => /To-Read|Pinned|Sync/.test(b.text)) && navAndBar.bottomField?.plusLabel === 'Save something', JSON.stringify(navAndBar));
    check(`${width}px: controls fit with 44px+ bottom save target`, navAndBar.tabs.every((b) => b.inside && b.w >= 36 && b.h >= 36) && Boolean(navAndBar.bottomField?.inside && navAndBar.bottomField.plusW >= 44 && navAndBar.bottomField.plusH >= 44), JSON.stringify(navAndBar));
    check(`${width}px: the page doesn’t scroll sideways`, await get(`document.documentElement.scrollWidth <= innerWidth && document.querySelector('.mc-shell-main').scrollWidth <= innerWidth`), await get(`document.querySelector('.mc-shell-main').scrollWidth`));
    if (width === 375) await shot('phone-375');
  }
  await screen(1440);
});

/* ---------- The sync keys, against an invented extension ---------- */

await section('sync', async () => {
  const label = (source) => get(`$('.hg-sync-btn[data-source="${source}"]')?.getAttribute('aria-label')`);
  const status = () => get(`[...document.querySelectorAll('.hg-sync-btn')].map((b) => b.dataset.status).join()`);
  const press = (source) => run(`$('.hg-sync-btn[data-source="${source}"]').click()`);
  const toast = (text) => ready(`[...document.querySelectorAll('[role="status"], [role="alert"]')].some((el) => el.textContent.includes(${JSON.stringify(text)}))`, 3000);
  const progress = (fields) => run(`window.$ext.say({ type: 'SYNC_PROGRESS', source: 'x', mode: 'incremental', phase: 'scanning', scanned: 0, inserted: 0, skipped: 0, stoppedReason: null, ...${JSON.stringify(fields)} })`);

  await screen(1440);
  await open(GRID);
  const box = await get(`[...document.querySelectorAll('.hg-sync-btn, .mc-theme-btn')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.top)].join('x'); }).join(' ')`);
  check('The sync keys are the light/dark key’s size, on its line', new Set(box.split(' ')).size === 1 && box.startsWith('32x32') && box.split(' ').length === 4, box);
  const keys = await get(`(() => {
    const all = [...document.querySelectorAll('.mc-top-right button')].filter((b) => b.getBoundingClientRect().width > 0);
    const rects = all.map((b) => b.getBoundingClientRect());
    const look = (b) => { const s = getComputedStyle(b); return [s.borderRadius, s.boxShadow, s.backgroundColor, s.color].join(' '); };
    return { count: all.length, gaps: rects.slice(1).map((r, i) => Math.round((r.left - rects[i].right) * 100) / 100), looks: new Set([...document.querySelectorAll('.hg-goto-btn, .hg-sync-btn, .mc-theme-btn')].map(look)).size, look: look(document.querySelector('.hg-sync-btn')) };
  })()`);
  check('…each with the same edge, corners and ink as Go to and light/dark', keys.looks === 1 && keys.look.startsWith('3px'), keys.look);
  check('…and every gap in the bar is the same 6px', keys.count === 6 && keys.gaps.every((g) => g === 6), keys.gaps.join(' '));
  await shot('sync-light');

  await sleep(1700);
  await press('x');
  check('With no extension a press opens Settings → Sync, which says to install it', await ready(`$('dialog[open] .mc-sync-note[data-presence="absent"]')?.textContent.includes('Install')`, 5000), await get(`$('.mc-sync-note')?.textContent`));
  await shot('sync-no-extension');
  await run(`$has('dialog[open]:has(.mc-sync-note) .mc-btn.is-primary', 'Done').click()`);
  check('…and closing it goes back to the page', await ready(`!$('dialog[open]')`, 3000));

  // An extension that answers PINGs and counts what it's asked to start
  await run(`
    const base = { protocol: 'hypergarden-sync-v1', direction: 'to-app' };
    window.$ext = { asked: [], running: null, say: (m) => { if (m.type === 'SYNC_PROGRESS') window.$ext.running = ['done', 'stopped', 'error'].includes(m.phase) ? null : m; window.postMessage({ ...base, ...m }, location.origin); } };
    window.addEventListener('message', (e) => {
      const m = e.data;
      if (m?.protocol !== base.protocol || m.direction !== 'to-extension') return;
      if (m.type === 'PING') window.$ext.say({ type: 'PONG', id: m.id, version: '9.9.9', configured: true, running: window.$ext.running, lastSync: {} });
      else window.$ext.asked.push([m.type, m.source, m.mode].join(' ').trim());
    });
    window.dispatchEvent(new Event('focus'));
  `);
  await sleep(200);
  const before = await get(`JSON.stringify([...document.querySelectorAll('.mc-top :is(a, button), .mc-ev-head')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }))`);
  await run(`const b = $('.hg-sync-btn[data-source="x"]'); b.click(); b.click(); b.click();`);
  await ready(`$('.hg-sync-btn[data-source="x"]').dataset.status === 'syncing'`, 2000);
  check('A press starts that platform once, however often it’s pressed', (await get(`window.$ext.asked.join()`)) === 'START_SYNC x incremental', await get(`window.$ext.asked.join()`));
  check('…its key says so and the others wait', (await status()) === 'syncing,waiting,waiting' && (await label('x')) === 'Syncing X bookmarks…' && (await get(`$('.hg-sync-btn[data-source="x"] svg').getBoundingClientRect().width`)) > 0, `${await status()} · ${await label('x')}`);
  await progress({ scanned: 40, inserted: 2, skipped: 38 });
  const during = await get(`JSON.stringify([...document.querySelectorAll('.mc-top :is(a, button), .mc-ev-head')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }))`);
  check('…and nothing in the bar moves', before === during, `${before} / ${during}`);
  await shot('sync-running-light');
  await run(`document.documentElement.dataset.theme = 'dark'`);
  await sleep(300);
  await shot('sync-running-dark');
  await run(`document.documentElement.removeAttribute('data-theme')`);
  await press('pinterest');
  check('Pressing another while it runs says why not, and starts nothing', (await toast('Pinterest pins can sync when that’s done')) && (await get(`window.$ext.asked.length`)) === 1, await get(`window.$ext.asked.join()`));

  await run(`$('.mc-avatar').click()`);
  await ready(`$has('[role="menuitem"]', 'Settings')`);
  await run(`$has('[role="menuitem"]', 'Settings').click()`);
  await ready(`$has('dialog[open] .mc-setrow', 'X, Pinterest, YouTube')`);
  check('Settings opens as Settings, not at Sync', await get(`!$('dialog[open] .mc-sync-list')`));
  await run(`$has('dialog[open] .mc-setrow', 'X, Pinterest, YouTube').click()`);
  await ready(`$('dialog[open] .mc-sync-row')`);
  const rowStates = () => get(`[...document.querySelectorAll('dialog[open] .mc-sync-row')].map((el) => el.dataset.status).join()`);
  check('Settings → Sync shows the same run', (await rowStates()) === 'syncing,waiting,waiting' && (await get(`$('dialog[open] .mc-sync-status').textContent.includes('Scanned 40')`)), await rowStates());

  await progress({ phase: 'done', stoppedReason: 'watermark', scanned: 60, inserted: 3, skipped: 57 });
  check('Done: a tick on its key', await ready(`$('.hg-sync-btn[data-source="x"]').dataset.status === 'done'`, 1500), await status());
  check('…and a toast with the counts', await toast('X bookmarks synced · Added 3 · Already saved 57'));
  check('…then the mark again', await ready(`$('.hg-sync-btn[data-source="x"]').dataset.status === 'idle'`, 4000), await status());

  await run(`document.querySelectorAll('dialog[open] .mc-sync-row .mc-btn')[2].click()`);
  check('A sync started in Settings shows on its key', await ready(`$('.hg-sync-btn[data-source="youtube"]').dataset.status === 'syncing'`, 2000) && (await get(`window.$ext.asked.at(-1)`)) === 'START_SYNC youtube incremental', await status());
  await run(`$has('dialog[open] .mc-sync-row .mc-btn', 'Cancel').click()`);
  await sleep(100);
  check('…and Settings can cancel it', (await get(`window.$ext.asked.at(-1)`)) === 'CANCEL_SYNC youtube', await get(`window.$ext.asked.join()`));
  await progress({ source: 'youtube', phase: 'stopped', stoppedReason: 'cancelled' });
  check('…which frees every key', await ready(`[...document.querySelectorAll('.hg-sync-btn')].every((b) => b.dataset.status === 'idle')`, 2000), await status());

  for (const width of [760, 761]) {
    await screen(width);
    await open(GRID);
    check(`${width}px: ${width > 760 ? 'the sync keys fit' : 'no sync keys'}`, (await get(`document.querySelectorAll('.hg-sync-btn').length`)) === (width > 760 ? 3 : 0) && (await get(`document.documentElement.scrollWidth <= innerWidth`)));
  }
  await screen(1440);
  await open(GRID);
  await run(`document.documentElement.dataset.theme = 'dark'`);
  await sleep(300);
  await shot('sync-dark');
  await run(`document.documentElement.removeAttribute('data-theme')`);
});

/* ---------- Old addresses ---------- */

await section('redirects', async () => {
  const SPACE = id(5, 2);
  const lands = async (from, want, why) => {
    await open(from, `location.pathname === '/everything' && document.querySelector('.mc-ev-page')`);
    await sleep(600);
    const at = await get('location.pathname + location.search');
    const params = Object.fromEntries(new URLSearchParams(at.split('?')[1] ?? ''));
    check(`${from} → ${why}`, at.startsWith('/everything') && Object.entries(want).every(([key, value]) => (value instanceof RegExp ? value.test(params[key] ?? '') : params[key] === value)), at);
  };
  await lands('/library?type=note&sort=title:asc', { type: 'note', sort: 'title:asc' }, 'Everything, filters kept');
  await lands('/library?view=table&q=copper', { view: 'table', q: 'copper' }, 'Everything, layout and search kept');
  await lands('/home', {}, 'Everything');
  await lands('/notes', {}, 'Everything');
  await lands('/journal', { view: 'timeline' }, 'the Timeline');
  await open(`/spaces/${SPACE}`, `location.pathname === '/everything' && document.querySelector('.mc-ev-chip')`);
  const spaceChips = await get(`[...document.querySelectorAll('.mc-ev-chip-label')].map((el) => el.textContent)`);
  check('/spaces/:id → Everything, narrowed to that space’s cards (its deck, once it has one)', spaceChips.length === 1 && /^(Deck|Space): Design$/.test(spaceChips[0]), `${await get('location.pathname + location.search')} · ${spaceChips.join(', ')}`);
  const inSpace = rows('profile_links').filter((m) => m.profile_id === SPACE).length;
  check('…showing the cards filed there', (await settled()) >= inSpace && inSpace > 0, `${await count()} shown, ${inSpace} links filed`);
  await open(`/library?space=${SPACE}&type=link`, `location.pathname === '/everything' && document.querySelectorAll('.mc-ev-chip').length === 2`);
  check('/library?space=<id>&type=link → the same, with the type kept', (await settled()) === inSpace, `${await count()} of ${inSpace}`);
});

/* ---------- The search bar and its operators ---------- */

await section('search', async () => {
  await open(GRID);
  const total = await settled();
  check('The count is on screen', total > 1000, total);
  await letter('/');
  check('/ puts the cursor in the search bar', (await get(`document.activeElement?.id`)) === 'mc-ev-field' && (await value()) === '', `${await get('document.activeElement?.id')} “${await value()}”`);

  await type('copper');
  const copper = await settled();
  check('Typing narrows the cards as you type', copper > 0 && copper < total, `${total} → ${copper}`);
  check('…and the search goes in the address', await ready(`$param('q') === 'copper'`, 3000), await get('location.search'));

  // site: then a space
  await type(' site:site7.example.com');
  const typedSite = await settled();
  check('An operator filters while it’s still being typed', typedSite > 0 && typedSite < copper, `${copper} → ${typedSite}`);
  await type(' ');
  check('site:… and a space stack a chip', JSON.stringify(await chips()) === JSON.stringify(['site:site7.example.com']), (await chips()).join(', '));
  check('…leaving only the words in the bar', (await value()).trim() === 'copper', `“${await value()}”`);
  check('…and the address says site=', (await get(`$param('site')`)) === 'site7.example.com' && (await get(`$param('q')`)) === 'copper', await get('location.search'));
  check('…with the same cards', (await settled()) === typedSite, `${await count()} vs ${typedSite}`);

  // type: then Enter
  await type('type:link');
  await chrome.enter();
  await sleep(300);
  check('type:… and Enter stack a chip, and nothing is saved', JSON.stringify(await chips()) === JSON.stringify(['type:link', 'site:site7.example.com']) && !(await get(`Boolean(document.querySelector('dialog[open] #mc-capture-text'))`)), (await chips()).join(', '));
  check('…and the address says type=', (await get(`$param('type')`)) === 'link', await get('location.search'));
  await shot('operators');

  // Esc: the words first, then the chips
  await chrome.escape();
  await sleep(250);
  check('Esc clears what you typed, and keeps the chips', (await value()) === '' && (await chips()).length === 2, `“${await value()}” ${(await chips()).join(', ')}`);
  const site7 = await settled();
  check('…so the count is the chips’ alone', site7 === rows('links').filter((l) => l.url.startsWith('https://site7.example.com/')).length, site7);

  // -word, a phrase, a date word: each alone, then Enter
  await type('-copper');
  await chrome.enter();
  await sleep(300);
  const without = await settled();
  check('-word and Enter stack a “Not …” chip', (await chips()).includes('exclude:copper') && (await value()) === '' && without === site7 - typedSite, `${(await chips()).join(', ')} · ${site7} → ${without}`);
  check('…and nothing is saved', !(await get(`Boolean(document.querySelector('dialog[open]'))`)));

  // Backspace in the empty bar takes the last chip off
  await run(`${FIELD}.focus()`);
  await chrome.key('Backspace', 8);
  await sleep(300);
  check('Backspace in the empty bar takes the last chip off', !(await chips()).includes('exclude:copper') && (await chips()).length === 2, (await chips()).join(', '));
  await run(`document.querySelector('.mc-ev-chip[data-chip="site:site7.example.com"] .mc-ev-chip-x').click()`);
  await sleep(300);
  check('A chip’s × takes it off', JSON.stringify(await chips()) === JSON.stringify(['type:link']) && (await get(`$param('site')`)) === null, (await chips()).join(', '));
  const links = await settled();
  check('type:link alone shows every link', links === rows('links').length, `${links} of ${rows('links').length}`);

  await type('"paper walnut"');
  const phrase = await settled();
  await chrome.enter();
  await sleep(300);
  check('A "quoted phrase" and Enter stack a chip', (await chips()).includes('phrase:paper walnut') && (await value()) === '' && phrase > 0 && phrase < links, `${(await chips()).join(', ')} · ${links} → ${phrase}`);
  await type('last month');
  const month = await settled();
  await chrome.enter();
  await sleep(300);
  check('A date word (last month) and Enter stack “Saved last month”', (await chips()).includes('saved:month') && (await get(`$param('saved')`)) === 'month' && month <= phrase, `${(await chips()).join(', ')} · ${phrase} → ${month}`);
  check('…and still nothing was saved', !(await get(`Boolean(document.querySelector('dialog[open]'))`)) && rows('links').length === links);

  // Esc with an empty bar clears the chips
  await run(`${FIELD}.focus()`);
  await chrome.escape();
  await sleep(300);
  check('Esc in the empty bar clears the chips', (await chips()).length === 0 && (await settled()) === total, `${(await chips()).join(', ')} · ${await count()}`);

  // Plain words and Enter still save
  await type('a plain thought mxplain');
  await chrome.enter();
  check('Plain words and Enter still open the save sheet', await ready(`document.querySelector('dialog[open] #mc-capture-text')`, 4000));
  await chrome.escape();
  await sleep(300);
});

/* ---------- The chips under the bar ---------- */

await section('chips', async () => {
  await open(GRID);
  const total = await settled();
  const facets = await get(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].map((b) => b.textContent.trim().replace(/S$/, ''))`);
  check('Under the bar: All types, Site, Decks', ['All types', 'Site', 'Decks'].every((t) => facets.some((f) => f.startsWith(t))) && !facets.some((f) => /tag/i.test(f)), facets.join(' · '));
  check('…with no Loose chip and no Saved facet (hidden for now)', !facets.some((f) => /^(Loose|Saved|In a deck)/.test(f)), facets.join(' · '));

  const pick = async (facet, entry) => {
    await run(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(facet)})).click()`);
    await ready(`document.querySelector('[role="menu"]')`);
    await run(`[...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(entry)})).click()`);
    await sleep(300);
    // (a menu that stays open for more ticks is closed; with none open, Esc would clear the chips)
    if (await get(`Boolean(document.querySelector('[role="menu"]'))`)) await chrome.escape();
    await sleep(200);
  };
  await pick('All types', 'Tasks');
  const tasks = await settled();
  check('The type chip → Tasks: type=task in the address, only (open) tasks shown', (await get(`$param('type')`)) === 'task' && tasks === rows('tasks').filter((t) => !t.is_done).length, `${await get('location.search')} · ${tasks} of ${rows('tasks').filter((t) => !t.is_done).length} open`);
  check('…and every card is a task', await get(`[...document.querySelectorAll('.mc-grid [data-item-key]')].every((el) => el.dataset.itemKey.startsWith('task:'))`));
  await run(`document.querySelector('.mc-ev-chip[data-chip="type:task"] .mc-ev-chip-x').click()`);
  await sleep(300);

  await type('type:task');
  const typed = await settled();
  check('type:task typed in the bar shows the same tasks', typed === tasks, `${typed} vs ${tasks}`);
  await chrome.escape();
  await sleep(300);

  await pick('Decks', 'No deck');
  const loose = await settled();
  const inDecks = new Set(rows('deck_links').filter((r) => !r.hidden).map((r) => r.link_id)).size;
  // Jots can't go in a deck, so they leave any search that asks about decks
  const deckable = rows('links').length + rows('notes').length + rows('tasks').filter((t) => !t.is_done).length;
  check('Decks → No deck: in=loose in the address, the cards in no deck', (await get(`$param('in')`)) === 'loose' && loose === deckable - inDecks && loose < total, `${await get('location.search')} · ${deckable} − ${inDecks} = ${loose}`);
  check('…with a “No deck” chip, and the Decks facet on', (await get(`$('.mc-ev-chip[data-chip="in:loose"] .mc-ev-chip-label')?.textContent`)) === 'No deck' && (await get(`$has('.mc-ev-chips .mc-ev-facet', 'Decks').classList.contains('is-on')`)));
  await run(`document.querySelector('.mc-ev-chip[data-chip="in:loose"] .mc-ev-chip-x').click()`);
  await sleep(300);
  check('…and its ✕ takes it off', (await get(`$param('in')`)) === null && (await settled()) === total, await get('location.search'));
  await type('in:loose ');
  check('in:loose typed in the bar is the same No deck', (await get(`$param('in')`)) === 'loose' && (await settled()) === loose, `${await get('location.search')} · ${await count()}`);
  await run(`${FIELD}.focus()`);
  await chrome.escape();
  await sleep(300);

  await pick('Decks', 'Morning tabs');
  const deck = await settled();
  check('Decks → a deck: deck= in the address, that deck’s cards', (await get(`$param('deck')`)) === id(10, 3) && deck === rows('deck_links').filter((r) => r.deck_id === id(10, 3) && !r.hidden).length, `${await get('location.search')} · ${deck}`);
  check('…with a “Deck: Morning tabs” chip', await get(`[...document.querySelectorAll('.mc-ev-chip-label')].some((el) => el.textContent === 'Deck: Morning tabs')`));
  await run(`${FIELD}.focus()`);
  await chrome.escape();
  await sleep(300);

  // The Saved facet is hidden for now; saved: typed in the bar still filters
  await type('saved:week ');
  const week = await settled();
  check('saved:week typed: saved=week in the address, a “Saved last week” chip', (await get(`$param('saved')`)) === 'week' && week > 0 && week < total && (await get(`$('.mc-ev-chip[data-chip="saved:week"] .mc-ev-chip-label')?.textContent`)) === 'Saved last week', `${await get('location.search')} · ${week}`);
  await pick('Site', 'site1.example.com');
  const both = await settled();
  check('Site → a site: site= in the address, and the chips add up', (await get(`$param('site')`)) === 'site1.example.com' && both <= week && (await chips()).length === 2, `${await get('location.search')} · ${both}`);

  const address = await get('location.pathname + location.search');
  await open(address);
  check('The address alone brings the chips and the cards back', JSON.stringify(await chips()) === JSON.stringify(['site:site1.example.com', 'saved:week']) && (await settled()) === both, `${(await chips()).join(', ')} · ${await count()} vs ${both}`);
  await shot('chips');
});

/* ---------- The Timeline ---------- */

await section('timeline', async () => {
  await open('/everything?view=timeline', `document.querySelector('.jr-composer-input') && document.querySelectorAll('.jr-feed [data-item-key]').length > 2`);
  check('The Timeline renders the feed', (await get('$layout()')) === 'timeline' && (await get(`document.querySelectorAll('.jr-feed [data-item-key]').length`)) > 2);
  check('…with the search bar and its chips above it', await get(`Boolean(document.querySelector('#mc-ev-field')) && Boolean(document.querySelector('.mc-ev-chips'))`));
  const dock = await get(`(() => { const c = document.querySelector('.jr-composer-input').getBoundingClientRect(); const s = document.querySelector('.jr-scroll'); return { bottom: Math.round(innerHeight - c.bottom), atEnd: s.scrollHeight - s.scrollTop - s.clientHeight < 4, pageScrolls: document.querySelector('.mc-shell-main').scrollHeight > document.querySelector('.mc-shell-main').clientHeight + 1 }; })()`);
  check('The composer is docked at the foot, the feed scrolled to the newest', dock.bottom >= 0 && dock.bottom < 120 && dock.atEnd && !dock.pageScrolls, JSON.stringify(dock));
  check('No filing into a space from the Timeline', await get(`!document.querySelector('.jr-feed [aria-label="File to…"]')`));
  await shot('timeline');

  const COMPOSER = `document.querySelector('.jr-composer-input')`;
  await run(`${COMPOSER}.focus(); $fill(${COMPOSER}, 'a jot from the timeline mxjot')`);
  await sleep(80);
  await synced();
  await slow(true);
  const from = api.log.length;
  const ms = await get(`$time(() => { $key(${COMPOSER}, 'Enter') }, () => $entry('mxjot'))`);
  check(`A jot from the docked composer is on screen in under ${BUDGET_MS}ms`, ms !== null && ms < BUDGET_MS, ms === null ? 'never' : `${Math.round(ms)} ms`);
  await slow(false);
  const landed = await until(() => rows('self_messages').filter((m) => m.body.includes('mxjot')).length === 1);
  await synced();
  await sleep(300);
  check('…reaches the server once, and stays', landed && (await get(`Boolean($entry('mxjot'))`)) && api.log.slice(from).filter((r) => r.method === 'POST' && r.path === '/rest/v1/self_messages').length === 1);
  check('…as the last entry (newest at the bottom)', await get(`[...document.querySelectorAll('.jr-feed [data-item-key]')].at(-1) === $entry('mxjot')`));
  const fetched = api.log.slice(from).filter(isListFetch);
  check('…and no list is fetched again', fetched.length === 0, fetched.map((r) => `${r.method} ${r.path}`).join(', '));
  check('…saved loose (Home), not in a space', rows('self_messages').find((m) => m.body.includes('mxjot'))?.profile_id == null);

  const before = await count();
  await type('mxjot');
  const narrowed = await settled();
  check('The search bar filters the Timeline', narrowed === 1 && before > 1 && (await get(`document.querySelectorAll('.jr-feed [data-item-key]').length`)) === 1, `${before} → ${narrowed}`);
  check('…and the count says entries', /entr(y|ies)/.test(await get(`document.querySelector('.mc-ev-count').textContent`)), await get(`document.querySelector('.mc-ev-count').textContent`));
  await chrome.escape();
  await sleep(300);
  await type('type:task ');
  await sleep(400);
  check('type:task in the Timeline shows only tasks', await get(`(() => { const all = [...document.querySelectorAll('.jr-feed [data-item-key]')]; return all.length > 0 && all.every((el) => el.dataset.itemKey.startsWith('task:')); })()`), await get(`[...new Set([...document.querySelectorAll('.jr-feed [data-item-key]')].map((el) => el.dataset.itemKey.split(':')[0]))].join(',')`));
});

/* ---------- Selecting ---------- */

await section('select', async () => {
  await open(GRID);
  const spot = await get(`(() => { const el = document.querySelectorAll('.mc-grid [data-item-key^="link:"]')[1]; const r = el.getBoundingClientRect(); return { key: el.dataset.itemKey, x: r.left + r.width / 2, y: r.top + 20 }; })()`);
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x, y: spot.y });
  await sleep(150);
  await letter('x');
  const staged = `Number(document.querySelector('.hg-tray-title strong, .hg-tray-pill strong')?.textContent.replace(/\\D/g, '') ?? 0)`;
  check('X stages the card under the pointer, and the tray opens with it', await ready(`${staged} === 1 && document.querySelector('.hg-tray.is-panel')`, 3000), await get(`document.querySelector('.hg-tray')?.textContent`));
  await type('copper');
  await sleep(300);
  await run(`${FIELD}.focus()`);
  await chrome.escape();
  await sleep(250);
  check('Esc stops staging first, keeps the search and leaves the staged card in the tray', (await value()) === 'copper' && (await get(staged)) === 1, `“${await value()}” · ${await get(staged)} staged`);
  await chrome.escape();
  await sleep(250);
  check('…then clears the search', (await value()) === '' && (await get(staged)) === 1, `“${await value()}” · ${await get(staged)} staged`);
  await run(`$has('.hg-tray-head button', 'Clear').click()`);
  check('…and Clear empties the tray, which shuts', await ready(`!document.querySelector('.hg-tray')`, 3000));
  // Docking narrows the grid and keeps your place: of the cards whose tops
  // were on screen nearest its top, the one the app holds stays exactly there
  // (two may start level in different columns, and only one can be held)
  const columns = `new Set([...document.querySelectorAll('.mc-grid .memex-masonry-cell')].map((el) => Math.round(el.getBoundingClientRect().left))).size`;
  const topCards = `(() => { const top = document.querySelector('.mc-shell-main').getBoundingClientRect().top; const seen = new Map(); for (const e of document.querySelectorAll('.mc-grid .memex-masonry-cell [data-item-key]')) { const t = e.getBoundingClientRect().top; if (t >= top - 0.5 && !seen.has(e.dataset.itemKey)) seen.set(e.dataset.itemKey, Math.round(t)); } const first = Math.min(...seen.values()); return [...seen].filter(([, t]) => t <= first + 1); })()`;
  const where = (keys) => get(`Object.fromEntries(${JSON.stringify(keys)}.map((k) => [k, Math.round(document.querySelector('.mc-grid [data-item-key="' + k + '"]')?.getBoundingClientRect().top ?? -9999)]))`);
  const kept = (before, after) => before.some(([key, top]) => Math.abs(after[key] - top) <= 2);
  await run(`document.querySelector('.mc-shell-main').scrollTop = 3000`);
  await sleep(700);
  const held = await get(topCards);
  const wide = await get(columns);
  await run(`document.querySelector('[data-item-key="${held[0][0]}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true }))`);
  await ready(`document.querySelector('.hg-tray.is-panel')`, 3000);
  await sleep(900);
  const narrow = await get(columns);
  const docked = await where(held.map(([key]) => key));
  check('Docking the tray narrows the grid to fewer columns', narrow < wide, `${wide} → ${narrow} columns`);
  check('…and the card at the top of the screen stays where it was', kept(held, docked), `${JSON.stringify(held)} → ${JSON.stringify(docked)}`);
  const heldDocked = await get(topCards);
  await run(`$has('.hg-tray-head button', 'Clear').click()`);
  await ready(`!document.querySelector('.hg-tray')`, 3000);
  await sleep(1300);
  const back = await where(heldDocked.map(([key]) => key));
  check('…and Clear gives the grid its columns back, the card still in place', (await get(columns)) === wide && kept(heldDocked, back), `${await get(columns)} columns · ${JSON.stringify(heldDocked)} → ${JSON.stringify(back)}`);
  await run(`document.querySelector('.mc-shell-main').scrollTop = 0`);
  await sleep(300);
  await run(`document.activeElement?.blur()`);
  await chrome.key('a', 65, '', MOD);
  check('⌘A stages every card (the grid’s list, not just what’s mounted)', await ready(`${staged} > 1000`, 4000), await get(`document.querySelector('.hg-tray-title')?.textContent`));
  await chrome.escape();
  await run(`$has('.hg-tray-head button', 'Clear')?.click()`);
  await ready(`!document.querySelector('.hg-tray')`, 3000);
});

/* ---------- The date a card shows ---------- */

await section('dates', async () => {
  // Two links saved a while ago whose rows changed just now (a resync, a
  // fetched preview): one a post written years before it was saved
  const [postRow, pageRow] = [...rows('links')].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const before = [postRow, pageRow].map((row) => ({ ...row }));
  const now = new Date().toISOString();
  const WRITTEN = '2019-05-05T12:00:00.000Z';
  Object.assign(postRow, {
    url: 'https://x.com/date_sample/status/1860000000000000077', source: 'x', title: 'Date Sample (@date_sample) on X',
    excerpt: 'A post written long before it was saved.', content_status: 'done',
    content_meta: { kind: 'x-post', source: 'fxtwitter', author: { name: 'Date Sample', handle: 'date_sample', avatar: null }, created_at: WRITTEN, attempts: 1, fetched_by: 'app' },
    updated_at: now,
  });
  Object.assign(pageRow, { updated_at: now });
  const card = (row) => `document.querySelector('[data-item-key="link:${row.id}"]')`;
  const timeOf = (scope, selector) => get(`(() => { const t = ${scope}?.querySelector(${JSON.stringify(selector)}); return t ? { at: t.getAttribute('datetime'), text: t.textContent.trim(), title: t.title } : null; })()`);
  const say = (t) => (t ? `${t.text} · ${t.at} · “${t.title}”` : 'no <time>');

  // The grid (a desktop's Compact)
  await screen(1440);
  await open(GRID, `${card(postRow)} && ${card(pageRow)}`);
  let t = await timeOf(card(pageRow), '.mc-lb-date time');
  check('Grid: a link card’s date is when it was saved, not when its row last changed', t?.at === pageRow.created_at && /^Saved /.test(t.title), say(t));
  t = await timeOf(card(postRow), '.mc-post-by time');
  check('Grid: a post card’s date is when it was saved, not when the post was written or last changed', t?.at === postRow.created_at && /^Saved /.test(t.title) && !/2019/.test(t.text), say(t));

  // The List (Dense): rows under the default sort, then under Recently updated
  await open('/everything?view=list', `${card(postRow)} && ${card(pageRow)}`);
  t = await timeOf(card(pageRow), '.memex-row-meta time');
  check('List: a row’s date is when it was saved', t?.at === pageRow.created_at && /^Saved /.test(t.title) && t.text !== 'just now', say(t));
  t = await timeOf(card(postRow), '.memex-row-date time');
  check('List: a post’s row too', t?.at === postRow.created_at && !/2019/.test(t.text), say(t));
  await open('/everything?view=list&sort=updated:desc', `${card(pageRow)}`);
  t = await timeOf(card(pageRow), '.memex-row-meta time');
  check('List, Recently updated: the row says “Updated …”, the date its group goes by', t?.at === now && /^Updated /.test(t.text) && /^Updated /.test(t.title), say(t));

  // The Table: Saved and Updated, each said
  await open('/everything?view=table', `${card(pageRow)}`);
  const cells = await get(`[...${card(pageRow)}.querySelectorAll('time')].map((t) => ({ at: t.getAttribute('datetime'), title: t.title }))`);
  check('Table: the Saved column is when it was saved, the Updated column says so', cells.some((c) => c.at === pageRow.created_at && /^Saved /.test(c.title)) && cells.some((c) => c.at === now && /^Updated /.test(c.title)), JSON.stringify(cells));

  // The open card: saved …, and a post's own date only as posted …
  await open(`/everything?view=grid&link=${postRow.id}`, `document.querySelector('.mc-open-by time')`);
  const posted = await timeOf(`document.querySelector('.mc-open-by')`, 'time');
  const saved = await timeOf(`document.querySelector('dialog[open] .mc-lab')`, 'time');
  check('Open card: a post’s own date says “posted”, and when it was saved says “saved”', posted?.at === WRITTEN && /^posted /.test(posted.text) && saved?.at === postRow.created_at && /^saved /.test(saved.text) && /^Saved /.test(saved.title), `${say(posted)} | ${say(saved)}`);

  [postRow, pageRow].forEach((row, i) => {
    for (const key of Object.keys(row)) if (!(key in before[i])) delete row[key];
    Object.assign(row, before[i]);
  });
});

/* ---------- Back to top ---------- */

await section('top', async () => {
  const SCROLLER = `document.querySelector('.mc-shell-main')`;
  /** What the button is now: shown, out of the way and on top (nothing covers its middle). */
  const button = () =>
    get(`(() => {
      const el = document.querySelector('.mc-back-top');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const hits = [];
      for (const other of document.querySelectorAll('.mc-ev-field, .hg-tray, .hg-tray-pill, .mc-phone-plus, .mc-top')) {
        const os = getComputedStyle(other);
        if (os.display === 'none' || os.visibility === 'hidden') continue;
        const o = other.getBoundingClientRect();
        if (!o.width || !o.height) continue;
        if (o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom) hits.push(other.className.split(' ')[0]);
      }
      const top = r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return {
        shown: el.classList.contains('is-shown'), inert: el.inert, ariaHidden: el.getAttribute('aria-hidden'), tab: el.tabIndex,
        visible: cs.visibility === 'visible', label: el.getAttribute('aria-label'), title: el.title,
        w: Math.round(r.width), h: Math.round(r.height), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), left: Math.round(r.left),
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, onTop: Boolean(top?.closest('.mc-back-top')), hits,
        animation: cs.animationName, icon: Boolean(el.querySelector('svg.lucide-arrow-up[aria-hidden="true"]')), phone: innerWidth <= 760,
      };
    })()`);
  const say = (b) => (b ? `shown ${b.shown} visible ${b.visible} inert ${b.inert} aria-hidden ${b.ariaHidden} tab ${b.tab} ${b.w}×${b.h} right ${b.right} bottom ${b.bottom} onTop ${b.onTop} hits [${b.hits}]` : 'no button');
  const scrollTo = async (top) => {
    await run(`${SCROLLER}.scrollTop = ${top}`);
    await sleep(200);
  };
  /** Shown, in view, nothing over it or under it, and big enough: 40px to a pointer, 44px on a phone. */
  const out = (b) => Boolean(b) && b.visible && b.inView && b.onTop && b.hits.length === 0 && Math.min(b.w, b.h) >= (b.phone ? 44 : 40);
  /** Presses it (a real click) and follows the scroll from the click, each frame, until it reaches the top. */
  const pressFollowing = async () => {
    await run(`window.__tops = []; window.__t1 = 0; const s = ${SCROLLER}; document.addEventListener('click', () => { window.__t0 = performance.now(); window.__tops.push(s.scrollTop); const look = () => { window.__tops.push(s.scrollTop); if (s.scrollTop > 0 && performance.now() - window.__t0 < 4000) requestAnimationFrame(look); else window.__t1 = performance.now(); }; requestAnimationFrame(look); }, { once: true });`);
    const at = await get(`(() => { const r = document.querySelector('.mc-back-top').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await ready(`window.__t1`, 5000);
    return get(`({ tops: window.__tops, ms: Math.round(window.__t1 - window.__t0), screen: ${SCROLLER}.clientHeight, top: ${SCROLLER}.scrollTop })`);
  };

  // A desktop, the grid
  await screen(1440);
  await open(GRID);
  let b = await button();
  check('Back to top is there, and hidden at the top of the page: out of the tab order and from screen readers', b && !b.shown && !b.visible && b.inert && b.ariaHidden === 'true' && b.tab === -1, say(b));
  check('…named “Back to top” (aria-label and title), its arrow hidden from screen readers', b?.label === 'Back to top' && b?.title === 'Back to top' && b?.icon, `${b?.label} · ${b?.title} · icon ${b?.icon}`);
  await scrollTo(500);
  b = await button();
  check('…still hidden 500px down (under a screen)', b && !b.shown && !b.visible, say(b));
  await scrollTo(1500);
  b = await button();
  check('Scrolled past a screen it shows: in the tab order, read out, 40px, bottom right (24px in), nothing over it', b?.shown && !b.inert && b.ariaHidden === null && b.tab === 0 && out(b) && Math.abs(b.right - 24) <= 1 && Math.abs(b.bottom - 24) <= 1, say(b));
  check('…and settles in (the e-ink settle)', b?.animation === 'hg-eink-settle', b?.animation);
  await scrollTo(400);
  b = await button();
  check('…and goes again back under the line', b && !b.shown && !b.visible && b.inert, say(b));
  await scrollTo(1500);
  await run(`document.querySelector('.mc-back-top').focus()`);
  await scrollTo(0);
  const kept = await get(`document.activeElement?.id === 'mc-main' ? 'mc-main' : document.activeElement?.tagName`);
  check('…and going while it has focus leaves focus in the page, not on the body', kept === 'mc-main', kept);

  // Keyboard: Enter on it goes up and lands on the page's heading
  await scrollTo(1500);
  await run(`document.querySelector('.mc-back-top').focus()`);
  await chrome.enter();
  const up = await until(() => get(`${SCROLLER}.scrollTop === 0`), 4000);
  await sleep(200);
  const landed = await get(`({ focus: document.activeElement?.matches('.mc-page h1') ?? false, what: document.activeElement?.outerHTML.slice(0, 80) })`);
  b = await button();
  check('Enter on it scrolls to the top, and focus lands on the page’s heading (not stranded on a hidden button)', up && landed.focus && !b.shown && b.inert, `top ${await get(`${SCROLLER}.scrollTop`)} · focus ${landed.what}`);

  // From far down: a jump to a screen away, then a glide
  await run(`${SCROLLER}.scrollTop = ${SCROLLER}.scrollHeight`);
  await sleep(400);
  const far = await get(`${SCROLLER}.scrollTop`);
  const glide = await pressFollowing();
  const between = glide.tops.filter((t) => t > 0 && t < glide.screen);
  check('From far down (more than 3 screens) it jumps to a screen away, then glides to the top', far > 3 * glide.screen && glide.top === 0 && Math.max(...glide.tops) <= glide.screen + 1 && between.length >= 3, `from ${far} · ${glide.tops.length} frames · highest ${Math.max(...glide.tops)} · ${between.length} in between · ${glide.ms}ms`);
  check('…in under a second', glide.ms < 1000, `${glide.ms}ms`);

  // Reduced motion: one jump, no settle
  await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await scrollTo(3000);
  b = await button();
  check('With reduced motion it shows with no settle', b?.shown && b.visible && b.animation === 'none', `${say(b)} · ${b?.animation}`);
  const jump = await pressFollowing();
  check('…and goes to the top in one jump', jump.top === 0 && jump.tops.filter((t) => t > 0).length <= 1, `${jump.tops.slice(0, 6).join(', ')}`);
  await chrome.send('Emulation.setEmulatedMedia', { features: [] });

  // The staging tray's panel on the right: it stands beside it, over the cards
  const stageAll = async () => {
    await run(`document.activeElement?.blur()`);
    await chrome.key('a', 65, '', MOD);
    await ready(`document.querySelector('.hg-tray')`, 4000);
    await chrome.escape();
    await sleep(300);
  };
  const clearTray = async () => {
    await run(`(document.querySelector('.hg-tray-pill') ?? { click() {} }).click()`);
    await ready(`$has('.hg-tray-head button', 'Clear')`, 3000);
    await run(`$has('.hg-tray-head button', 'Clear').click()`);
    await ready(`!document.querySelector('.hg-tray, .hg-tray-pill')`, 3000);
  };
  await open(GRID);
  await stageAll();
  await scrollTo(1500);
  b = await button();
  const panel = await get(`Math.round(document.querySelector('.hg-tray.is-panel').getBoundingClientRect().left)`);
  const gridRight = await get(`Math.round(document.querySelector('.mc-grid').getBoundingClientRect().right)`);
  check('The open tray docks: the grid narrows to end left of the panel', gridRight <= panel - 16, `grid's right ${gridRight} · panel's left ${panel}`);
  check('With the tray open it moves left of the panel', out(b) && b.left + b.w <= panel - 8, `${say(b)} · panel's left ${panel} · its right ${b ? b.left + b.w : '?'}`);

  // The tray collapsed to its pill along the bottom
  await letter('t');
  await ready(`document.querySelector('.hg-tray-pill')`, 3000);
  await scrollTo(1500);
  b = await button();
  check('With the tray collapsed to its pill it stays clear of it', out(b), say(b));
  await clearTray();

  // The Timeline scrolls its own feed: nothing to go back up to
  await open('/everything?view=timeline', `document.querySelector('.jr-scroll')`);
  await run(`document.querySelector('.jr-scroll').scrollTop = 0`);
  await sleep(300);
  b = await button();
  check('The Timeline has no Back to top', b && !b.visible, say(b));

  // A phone: above Everything's search field, the builder's tray and the selection bar
  await screen(390);
  await open(GRID);
  await scrollTo(1500);
  b = await button();
  check('Phone: it shows above the search field along the bottom, 44px, nothing over it', b?.shown && out(b) && Math.abs(b.right - 16) <= 1, say(b));
  await stageAll();
  await scrollTo(1500);
  b = await button();
  check('Phone: …and above the tray’s pill', out(b) && (await get(`Boolean(document.querySelector('.hg-tray-pill'))`)), say(b));
  await run(`document.querySelector('.hg-tray-pill').click()`);
  await ready(`document.querySelector('.hg-tray.is-sheet')`, 3000);
  await sleep(300);
  b = await button();
  check('Phone: hidden while the tray’s sheet is open over the page', b && (!b.visible || !b.onTop), say(b));
  await shot('back-to-top-phone');
  await chrome.escape();
  await sleep(300);
  await clearTray();
  await screen(1440);
});

/* ---------- The scroll rail ---------- */

await section('rail', async () => {
  const SCROLLER = `document.querySelector('.mc-shell-main')`;
  /** The rail as it stands: where, what it says, what it overlaps, and the contrast of what it shows. */
  const rail = () =>
    get(`(() => {
      const el = document.querySelector('.mc-rail');
      if (!el) return null;
      const track = el.querySelector('.mc-rail-track');
      const r = track.getBoundingClientRect();
      const thumb = el.querySelector('.mc-rail-thumb');
      const t = thumb.getBoundingClientRect();
      const pill = el.querySelector('.mc-rail-pill');
      const p = pill.getBoundingClientRect();
      const label = [...el.querySelectorAll('.mc-rail-label')].find((l) => Number(getComputedStyle(l.parentElement).opacity) === 1) ?? el.querySelector('.mc-rail-label');
      const marks = [...el.querySelectorAll('.mc-rail-tick')].map((li) => { const l = li.querySelector('.mc-rail-label'); const b = l?.getBoundingClientRect(); return { y: li.getBoundingClientRect().top - r.top, label: l?.textContent ?? null, opacity: Number(getComputedStyle(li).opacity), shown: Boolean(l) && getComputedStyle(l).visibility === 'visible' && Number(getComputedStyle(l).opacity) * Number(getComputedStyle(li).opacity) > 0.01, top: b?.top, bottom: b?.bottom }; }).sort((a, b) => a.y - b.y);
      const ls = label ? getComputedStyle(label) : null;
      const hits = [];
      for (const other of document.querySelectorAll('.mc-back-top.is-shown, .hg-tray, .hg-tray-pill, .mc-ev-field, .mc-phone-plus')) {
        const os = getComputedStyle(other);
        if (os.display === 'none' || os.visibility === 'hidden') continue;
        const o = other.getBoundingClientRect();
        if (o.width && o.height && o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom) hits.push(other.className.split(' ')[1] ?? other.className);
      }
      const cards = document.querySelector('.mc-grid, .mc-deck-rows, .hg-to-read');
      const c = cards?.getBoundingClientRect();
      // Contrast, WCAG: a colour (with its opacity) over what is behind it
      const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
      const lum = ([R, G, B]) => [R, G, B].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const over = (fg, alpha, bg) => fg.slice(0, 3).map((v, i) => v * alpha + bg[i] * (1 - alpha));
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
      const solid = (c) => { const v = rgb(c); return v.length > 3 ? over(v, v[3], [255, 255, 255]) : v; };
      const paper = solid(getComputedStyle(document.querySelector('.mc-shell')).backgroundColor !== 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.querySelector('.mc-shell')).backgroundColor : getComputedStyle(document.body).backgroundColor);
      const ts = getComputedStyle(thumb);
      const tc = rgb(ts.backgroundColor);
      const ps = getComputedStyle(pill);
      return {
        shown: el.classList.contains('is-shown'), visible: getComputedStyle(el).visibility === 'visible', inert: el.inert, active: el.classList.contains('is-active'), dated: el.classList.contains('has-dates'),
        role: track.getAttribute('role'), name: track.getAttribute('aria-label'), now: Number(track.getAttribute('aria-valuenow')), text: track.getAttribute('aria-valuetext'), tab: track.tabIndex,
        x: Math.round(r.left), w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), right: Math.round(innerWidth - r.right),
        ticks: marks.length, labels: marks.filter((m) => m.label).map((m) => m.label), marks,
        tickYs: marks.map((m) => Math.round(m.y)),
        labelShown: ls ? ls.visibility === 'visible' && Number(ls.opacity) === 1 : false,
        pill: pill.textContent, pillShown: getComputedStyle(pill).visibility === 'visible' && Number(ps.opacity) === 1, pillLeft: Math.round(p.left), pillRight: Math.round(p.right),
        thumbMid: Math.round(t.top + t.height / 2 - r.top), thumbOpacity: Number(ts.opacity), thumbShown: Number(ts.opacity) > 0 && getComputedStyle(el).visibility === 'visible',
        thumbHit: (() => { const hit = document.elementFromPoint(t.left - 14, t.top + t.height / 2); return Boolean(hit?.closest('.mc-rail-thumb')); })(),
        cardsLeft: c ? Math.round(c.left) : null, cardsRight: c ? Math.round(c.right) : null, hits,
        contrast: {
          thumb: ratio(over(tc, Number(ts.opacity), paper), paper),
          label: label ? ratio(solid(ls.color), solid(ls.backgroundColor)) : null,
          pill: ratio(solid(ps.color), solid(ps.backgroundColor)),
        },
        font: ls ? ls.fontFamily.split(',')[0] : getComputedStyle(pill).fontFamily.split(',')[0],
        transition: ls ? ls.transitionDuration : null,
        scrubbing: document.documentElement.classList.contains('mc-rail-scrubbing'),
        scrollbarHidden: document.querySelector('.mc-shell-main').classList.contains('has-rail'),
      };
    })()`);
  const say = (r) =>
    r
      ? `shown ${r.shown} active ${r.active} dated ${r.dated} ${r.w}×${r.h} at x ${r.x} (cards ${r.cardsLeft}–${r.cardsRight}) top ${r.top} bottom ${r.bottom} · ${r.ticks} ticks [${r.labels.slice(0, 8).join(', ')}${r.labels.length > 8 ? '…' : ''}] · pill “${r.pill}” · now ${r.now} “${r.text}” · hits [${r.hits}]`
      : 'no rail';
  const at = async () => get(`({ top: ${SCROLLER}.scrollTop, max: ${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight })`);
  const rest = async () => {
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 400 });
    await until(async () => !(await rail())?.active, 4000);
  };
  const mouse = (type, x, y) => chrome.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1, buttons: type === 'mouseReleased' ? 0 : type === 'mouseMoved' ? undefined : 1 });
  /**
   * The fisheye on a rail `r` tall (docs/library-views.md → Scroll rail) taken
   * at scroll fraction `anchor`: where a place on the rail (px down it) leads. The app's own rules; that they undo each other is
   * scrollRailRules.test.ts.
   */
  const lens = async (r, anchor) => {
    const strength = await get(`(() => { const e = ${SCROLLER}; return [e.scrollHeight, e.clientHeight]; })()`).then(([content, viewport]) => lensStrength(content, viewport));
    return { strength, at: (y, grab) => visualToLinear(fractionAt(y, r.h, 24, grab), anchor, strength), y: (t) => 12 + linearToVisual(t, anchor, strength) * (r.h - 24) };
  };
  /** Where a place on the rail (px down it) leads when it is pressed: the rail is even until it is taken. */
  const evenly = (r, y) => fractionAt(y, r.h, 24);
  /** Everything the rail draws, every frame, from `start` to `stop`: what a zoom looks like. */
  const film = {
    start: () =>
      run(`const film = window.__film = { on: true, frames: [] }; const t0 = performance.now(); const main = ${SCROLLER};
        const track = document.querySelector('.mc-rail-track').getBoundingClientRect().top, pill = document.querySelector('.mc-rail-pill'), band = document.querySelector('.mc-rail-band');
        const f = () => { if (!film.on) return; const p = pill.getBoundingClientRect(), b = band.getBoundingClientRect();
          film.frames.push({ t: performance.now() - t0, top: main.scrollTop, pill: p.top + p.height / 2 - track, wide: p.width, band: b.height, bandTop: b.top - track, shown: Number(getComputedStyle(band).opacity),
            marks: [...document.querySelectorAll('.mc-rail-tick')].map((li) => li.getBoundingClientRect().top - track) });
          requestAnimationFrame(f); }; f();`),
    stop: () => get(`(() => { window.__film.on = false; return window.__film.frames; })()`),
  };
  const DATE_LABEL = /^(\d{4}|[A-Z][a-z]{2}|[A-Z][a-z]{2} \d{1,2})$/;
  const PILL_DATE = /^[A-Z][a-z]{2}( \d{1,2},)? \d{4}$/;

  // A desktop, the grid of every card, newest saved first
  await screen(1440);
  await open(GRID);
  await rest();
  let r = await rail();
  check('Rail: a long grid has one, a slider down the right edge, in the gutter beside the cards (24px, or all of a gutter a scrollbar narrows)', r?.shown && r.visible && !r.inert && r.role === 'slider' && r.name && r.tab === 0 && r.x >= r.cardsRight - 1 && r.right >= 0 && r.w >= 16 && r.hits.length === 0, say(r));
  check('…dated (the sort is by date): a handful of marks where periods start, each with a name in Geist Mono, quiet at rest (no names, no pill)', r?.dated && r.ticks > 0 && r.ticks <= 8 && r.labels.length === r.ticks && r.labels.length > 0 && r.labels.every((l) => DATE_LABEL.test(l)) && !r.labelShown && !r.pillShown && /Geist Mono/.test(r.font), say(r));
  check('…the marks follow the cards, not the calendar: well apart, none outside the rail', r && r.tickYs.every((y, i) => y >= 0 && y <= r.h && (i === 0 || y - r.tickYs[i - 1] >= 25)), r?.tickYs.join(','));
  check('…its notch where you are is the brand’s blue, faint at rest but 3:1 on the paper', r && r.thumbOpacity < 1 && r.contrast.thumb >= 3, `opacity ${r?.thumbOpacity} · ${r?.contrast.thumb}:1`);

  // Hovered: the labels and the pill come
  const mid = { x: r.x + r.w / 2, y: r.top + r.h / 2 };
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mid.x, y: mid.y });
  await sleep(300);
  r = await rail();
  check('Hovered it wakes: the labels and a pill with the date where you are, left of the notch', r?.active && r.labelShown && r.pillShown && PILL_DATE.test(r.pill) && r.pillRight <= r.x + r.w - 8, `${say(r)} · pill ${r?.pillLeft}–${r?.pillRight}`);
  check('…labels and pill read 4.5:1 or better', r && r.contrast.label >= 4.5 && r.contrast.pill >= 4.5, JSON.stringify(r?.contrast));
  check('…and its value says the date and which card of how many', r && /^[A-Z][a-z]{2}( \d{1,2},)? \d{4}, [\d,]+ of [\d,]+$/.test(r.text ?? ''), r?.text);
  await rest();

  // Press to jump: on a named period's tick, the pill then says that period
  r = await rail();
  const ticks = r.marks.filter((m) => m.label).map((m) => ({ y: Math.round(r.top + m.y), label: m.label }));
  const target = ticks[Math.floor(ticks.length / 2)];
  await mouse('mouseMoved', mid.x, target.y);
  await mouse('mousePressed', mid.x, target.y);
  await mouse('mouseReleased', mid.x, target.y);
  await sleep(500);
  let s = await at();
  r = await rail();
  const expected = evenly(r, target.y - r.top);
  check('Pressed anywhere it jumps there', Math.abs(s.top / s.max - expected) < 0.02, `${Math.round((s.top / s.max) * 1000) / 10}% for ${Math.round(expected * 1000) / 10}%`);
  // A year's tick: the pill ends in it; a month's: starts with it; a week's or a day's: the pill's day is in it
  const inPeriod = (label, pill) => {
    if (/^\d{4}$/.test(label)) return pill.endsWith(label);
    if (/^[A-Z][a-z]{2}$/.test(label)) return pill.startsWith(label);
    const year = pill.slice(-4);
    const start = Date.parse(`${label}, ${year}`);
    const day = Date.parse(pill);
    return day >= start && day < start + 7 * 86_400_000;
  };
  check('…and on a period’s tick the pill names that period (the ticks and the scroll agree)', r && inPeriod(target.label, r.pill), `tick “${target.label}” · pill “${r?.pill}”`);
  check('…moving nothing in the page’s focus', await get(`document.activeElement === document.body || document.activeElement?.id === 'mc-main'`), await get(`document.activeElement?.className`));

  // Every named tick lands on its own period, wherever the rail is stretched
  const landings = [];
  for (const from of [0, 0.5, 1]) {
    await run(`${SCROLLER}.scrollTop = ${from} * (${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight)`);
    await rest();
    const names = (await rail()).marks.filter((m) => m.label).length;
    for (let i = 0; i < names; i += Math.max(1, Math.floor(names / 4))) {
      await run(`${SCROLLER}.scrollTop = ${from} * (${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight)`);
      await rest();
      const now = await rail();
      const mark = now.marks.filter((m) => m.label)[i];
      // (One under the pill is where you already are)
      if (!mark || mark.opacity === 0) continue;
      await mouse('mouseMoved', mid.x, now.top + mark.y);
      await mouse('mousePressed', mid.x, now.top + mark.y);
      const pill = await until(async () => inPeriod(mark.label, (await rail()).pill), 400);
      await mouse('mouseReleased', mid.x, now.top + mark.y);
      landings.push({ from, label: mark.label, pill: (await rail()).pill, ok: pill });
    }
  }
  check('…every named tick does, near where you are and at the tight ends', landings.length >= 6 && landings.every((l) => l.ok), landings.map((l) => `${l.from}: ${l.label} → ${l.pill}`).join(' · '));

  // Drag to scrub: from the thumb down to three quarters, smoothly, selecting nothing
  await run(`${SCROLLER}.scrollTop = 0.2 * (${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight)`);
  await rest();
  r = await rail();
  const from = { x: r.x + r.w / 2, y: r.top + r.thumbMid };
  const scrubbed = await at().then(({ top, max }) => lens(r, top / max));
  const to = r.top + scrubbed.y(0.75);
  await mouse('mouseMoved', from.x, from.y);
  await mouse('mousePressed', from.x, from.y);
  const path = [];
  let scrubbing = false;
  for (let i = 1; i <= 12; i += 1) {
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x - 30, y: from.y + ((to - from.y) * i) / 12, button: 'left', buttons: 1 });
    await sleep(40);
    path.push((await at()).top);
    if (i === 6) scrubbing = (await rail()).scrubbing;
  }
  await mouse('mouseReleased', from.x - 30, to);
  await sleep(300);
  s = await at();
  r = await rail();
  check('Dragged along the rail it scrubs: the page follows the pointer, step by step, to where it lets go', Math.abs(s.top / s.max - 0.75) < 0.03 && path.every((top, i) => i === 0 || top >= path[i - 1]) && new Set(path).size >= 8, `${Math.round((s.top / s.max) * 1000) / 10}% · ${path.length} steps, ${new Set(path).size} distinct`);
  check('…selecting no text while it drags (even off the rail)', scrubbing && (await get(`getSelection().toString()`)) === '' && !r.scrubbing, `scrubbing ${scrubbing} · selection “${await get(`getSelection().toString()`)}”`);
  check('…the pill still a date, the value near three quarters', r && PILL_DATE.test(r.pill) && Math.abs(r.now - 75) <= 3, say(r));

  // The date pill is a handle while it shows: it covers the cards (a press on
  // it presses nothing under it), hovering it keeps it, a drag on it scrubs
  // from where it was taken; at rest it takes no pointer at all
  await rest();
  await run(`window.__underClicks = 0; document.addEventListener('click', (e) => { if (e.target.closest?.('[data-item-key], a')) window.__underClicks += 1; }, true)`);
  await run(`${SCROLLER}.scrollTop = 1200`);
  await sleep(150);
  const pillAt = () => get(`(() => { const p = document.querySelector('.mc-rail-pill').getBoundingClientRect(); return { x: Math.round(p.left + p.width / 2), y: Math.round(p.top + p.height / 2), left: Math.round(p.left) }; })()`);
  let handle = await pillAt();
  const under = await get(`(() => { const el = document.elementFromPoint(${handle.x}, ${handle.y}); return { pill: Boolean(el?.closest('.mc-rail-pill')), card: Boolean(el?.closest('[data-item-key]')) }; })()`);
  // Behind the pill there is a card (the pill's own box, looked under)
  const card = await get(`(() => { const pill = document.querySelector('.mc-rail-pill'); pill.style.visibility = 'hidden'; const el = document.elementFromPoint(${handle.x}, ${handle.y}); pill.style.visibility = ''; return Boolean(el?.closest('[data-item-key]')); })()`);
  check('Pill: shown, it is what the pointer meets, over a card', under.pill && !under.card && card, `pill ${under.pill} · card on top ${under.card} · card behind ${card}`);
  await mouse('mouseMoved', handle.x - 60, handle.y);
  await mouse('mouseMoved', handle.x, handle.y);
  const cursor = await get(`getComputedStyle(document.querySelector('.mc-rail-pill')).cursor`);
  const lit = await get(`getComputedStyle(document.querySelector('.mc-rail-pill')).boxShadow`);
  await sleep(1800); // past the 1,100ms it stays awake after a scroll
  r = await rail();
  check('…hovered it stays (past the fade), a hand to grab, its edge the brand’s blue', r?.active && r.pillShown && cursor === 'grab' && /rgb\((1, 53, 225|125, 155, 255)\)/.test(lit), `active ${r?.active} · pill shown ${r?.pillShown} · cursor ${cursor} · ${lit}`);
  const url0 = await get('location.pathname + location.search');
  let s0 = (await at()).top;
  handle = await pillAt();
  await mouse('mousePressed', handle.x, handle.y);
  await mouse('mouseReleased', handle.x, handle.y);
  await sleep(300);
  s = await at();
  check('…pressed and let go, the page stays put and nothing under it is clicked', Math.abs(s.top - s0) <= 1 && (await get('window.__underClicks')) === 0 && (await get('location.pathname + location.search')) === url0 && !(await get(`Boolean(document.querySelector('.mc-open-card, [role="dialog"]'))`)), `${s0} → ${s.top} · clicks under ${await get('window.__underClicks')} · ${await get('location.pathname + location.search')}`);
  // Taken and dragged 240px down: the page follows from where it was, no jump at the grab
  r = await rail();
  s0 = (await at()).top;
  handle = await pillAt();
  await mouse('mousePressed', handle.x, handle.y);
  const held = (await at()).top;
  const grabbing = await get(`getComputedStyle(document.querySelector('.mc-rail-pill')).cursor`);
  const pillPath = [];
  for (let i = 1; i <= 12; i += 1) {
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x - 20, y: handle.y + 20 * i, button: 'left', buttons: 1 });
    await sleep(34);
    pillPath.push((await at()).top);
  }
  await mouse('mouseReleased', handle.x - 20, handle.y + 240);
  await sleep(300);
  s = await at();
  const dragged = await lens(r, s0 / s.max);
  const wanted = dragged.at(dragged.y(s0 / s.max) + 240);
  check('…dragged, it scrubs from where it was taken: no jump at the grab, step by step, the hand closed', held === s0 && Math.abs(s.top / s.max - wanted) < 0.01 && pillPath.every((top, i) => i === 0 || top > pillPath[i - 1]) && grabbing === 'grabbing', `${Math.round((s0 / s.max) * 1000) / 10}% → ${Math.round((s.top / s.max) * 1000) / 10}% for ${Math.round(wanted * 1000) / 10}% · held ${held === s0} · ${new Set(pillPath).size} steps · cursor ${grabbing}`);
  check('…and nothing under it clicked, nothing opened, nothing selected', (await get('window.__underClicks')) === 0 && (await get('location.pathname + location.search')) === url0 && (await get(`getSelection().toString()`)) === '', `clicks under ${await get('window.__underClicks')} · ${await get('location.pathname + location.search')}`);
  // At rest (back where a card is behind it): the pill takes no pointer, the card under it does
  await run(`${SCROLLER}.scrollTop = 1200`);
  await sleep(150);
  await rest();
  handle = await pillAt();
  const restUnder = await get(`(() => { const el = document.elementFromPoint(${handle.x}, ${handle.y}); return { rail: Boolean(el?.closest('.mc-rail')), card: Boolean(el?.closest('[data-item-key]')), events: getComputedStyle(document.querySelector('.mc-rail-pill')).pointerEvents }; })()`);
  await mouse('mouseMoved', handle.x, handle.y);
  await sleep(150);
  const stillAsleep = !(await rail())?.active;
  await mouse('mousePressed', handle.x, handle.y);
  await mouse('mouseReleased', handle.x, handle.y);
  await sleep(300);
  const clicked = await get('window.__underClicks');
  check('…at rest it takes no pointer: the card under where it was is clicked', !restUnder.rail && restUnder.card && restUnder.events === 'none' && stillAsleep && clicked === 1, `${JSON.stringify(restUnder)} · asleep ${stillAsleep} · clicks under ${clicked}`);
  // Whatever that click opened, closed again
  if ((await get('location.pathname + location.search')) !== url0) {
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await until(async () => (await get('location.pathname + location.search')) === url0, 3000);
  }
  if ((await get('location.pathname + location.search')) !== url0) await open(GRID);

  // Even until it is taken by the pill: then it zooms in to a fisheye
  const goTo = (fraction) => run(`${SCROLLER}.scrollTop = ${fraction} * (${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight)`);
  const pull = async (dy, steps = 6) => {
    const grip = await pillAt();
    await mouse('mousePressed', grip.x, grip.y);
    for (let i = 1; i <= steps; i += 1) {
      await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grip.x, y: grip.y + (dy * i) / steps, button: 'left', buttons: 1 });
      await sleep(30);
    }
    const there = await at();
    const dragging = await rail();
    await mouse('mouseReleased', grip.x, grip.y + dy);
    return { fraction: there.top / there.max, thumbMid: dragging.thumbMid, grip };
  };
  await goTo(0.45);
  await sleep(150);
  r = await rail();
  s = await at();
  const middle = s.top / s.max;
  const here = await lens(r, middle);
  check('Zoom: the list is long enough for one, and untaken the rail is even, the notch evenly down it', here.strength > 1 && Math.abs(r.thumbMid - (12 + middle * (r.h - 24))) <= 1.5, `${Math.round((here.strength + 1) * 10) / 10}× when taken · notch at ${r.thumbMid} for ${Math.round(12 + middle * (r.h - 24))}`);
  // The rest of the rail is quiet, and stays as it is: a handful of marks,
  // none unnamed, none coming or going or restyled while the page scrolls
  check('…a handful of marks, every one a period with a name', r.marks.length > 0 && r.marks.length <= 8 && r.marks.every((m) => m.label), r.marks.map((m) => `${Math.round(m.y)} ${m.label}`).join(' · '));
  await goTo(0.05);
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 400 });
  await sleep(500);
  const pass = () => get(`(async () => {
    const list = document.querySelector('.mc-rail-ticks'), pill = document.querySelector('.mc-rail-pill'), s = ${SCROLLER};
    let changed = 0;
    const watch = new MutationObserver((l) => { changed += l.length; });
    watch.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'], characterData: true });
    const lis = [...list.children], last = new Map(), pills = new Set();
    let jump = 0, fade = 0, names = 0, frames = 0;
    const step = (s.scrollHeight - s.clientHeight) * 0.9 / 240;
    await new Promise((done) => { const f = () => {
      s.scrollTop += step; frames += 1;
      for (const li of lis) {
        const cs = getComputedStyle(li), y = new DOMMatrix(cs.transform).m42, o = Number(cs.opacity), was = last.get(li);
        if (was) { jump = Math.max(jump, Math.abs(y - was.y)); fade = Math.max(fade, Math.abs(o - was.o)); }
        last.set(li, { y, o });
        if (getComputedStyle(li.firstElementChild).visibility === 'visible') names += 1;
      }
      if (frames > 5) pills.add(Math.round(pill.getBoundingClientRect().width));
      if (frames < 240) requestAnimationFrame(f); else done();
    }; requestAnimationFrame(f); });
    watch.disconnect();
    return { changed, jump: Math.round(jump * 10) / 10, fade: Math.round(fade * 100) / 100, names, pills: pills.size, transition: getComputedStyle(lis[0]).transitionDuration, will: getComputedStyle(lis[0]).willChange };
  })()`);
  // The first time down, cards are measured and a period's start can be found a hair from where it was guessed; after that, nothing has a reason to move
  const first = await pass();
  await goTo(0.05);
  await sleep(500);
  const calm = await pass();
  check('…scrolled from top to bottom, not one mark comes, goes or changes, and no name shows: only the pill speaks', first.changed + calm.changed === 0 && first.names + calm.names === 0, JSON.stringify(calm));
  check('…they stand still, only fading as the pill passes, nothing eased behind the scroll, the pill one width', first.jump < 2 && calm.jump < 0.1 && calm.fade < 0.35 && calm.transition === '0s' && calm.pills === 1, `first time ${first.jump}px · ${JSON.stringify(calm)}`);
  await mouse('mouseMoved', r.x + r.w / 2, r.top + r.h * 0.3);
  const crowding = [];
  for (const fraction of [0, 0.1, 0.33, 0.5, 0.8, 1]) {
    await goTo(fraction);
    await sleep(350);
    const now = await rail();
    const pillBox = await get(`(() => { const p = document.querySelector('.mc-rail-pill').getBoundingClientRect(); return { top: p.top, bottom: p.bottom }; })()`);
    const names = now.marks.filter((m) => m.shown);
    if (!names.length || names.some((m, i) => (i > 0 && m.top < names[i - 1].bottom + 4) || (m.bottom > pillBox.top - 4 && m.top < pillBox.bottom + 4))) crowding.push(fraction);
  }
  check('…hovered, their names show, well apart, and none beside the pill, wherever you are', crowding.length === 0, `crowded at [${crowding}]`);
  await goTo(0.45);
  await sleep(150);
  s = await at();
  const start = s.top / s.max;
  const near = await pull(12);
  const plain = 12 / (r.h - 24);
  check('…taken by the pill, a small drag is fine: much less of the list than on an even rail, the notch under the hand', near.fraction > start && (near.fraction - start) / plain < 1 / (1 + here.strength * 0.7) && Math.abs(near.thumbMid - (12 + start * (r.h - 24)) - 12) <= 2, `12px moved ${((near.fraction - start) * 100).toFixed(2)}% of the list; evenly it would be ${(plain * 100).toFixed(2)}%`);
  await sleep(400);
  r = await rail();
  s = await at();
  check('…let go, the rail is even again: the notch evenly down it, the page where it was', Math.abs(r.thumbMid - (12 + (s.top / s.max) * (r.h - 24))) <= 1.5 && Math.abs(s.top / s.max - near.fraction) < 0.002, `notch at ${r.thumbMid} · ${(s.top / s.max).toFixed(4)} from ${near.fraction.toFixed(4)}`);
  // Watched frame by frame. Taken by the pill: the marks glide apart around it, the band opens, and it stays put
  const span = (f) => f.marks[f.marks.length - 1] - f.marks[0];
  const steady = (values, tolerance) => Math.max(...values) - Math.min(...values) <= tolerance;
  await goTo(0.45);
  await mouse('mouseMoved', r.x + r.w / 2, r.top + r.h * 0.45);
  await sleep(400);
  const even = (await rail()).marks.map((m) => m.y);
  let hand = await pillAt();
  await mouse('mouseMoved', hand.x, hand.y);
  await sleep(100);
  await film.start();
  await mouse('mousePressed', hand.x, hand.y);
  await sleep(450);
  await shot('rail-zoomed');
  const zoomIn = await film.stop();
  const [open0, open1] = [zoomIn[0], zoomIn[zoomIn.length - 1]];
  const apart = open0.marks.map((y, i) => (y - open0.pill) * (open1.marks[i] - y));
  const furthest = Math.max(...open0.marks.map((y, i) => Math.abs(open1.marks[i] - y)));
  check('Zoom in: taken by the pill, every mark glides away from it, some a long way, and none through another', apart.every((v) => v >= -0.5) && furthest > 40 && zoomIn.every((f) => f.marks.every((y, i) => i === 0 || y - f.marks[i - 1] >= 25)), `furthest ${Math.round(furthest)}px · ${open0.marks.map((y, i) => `${Math.round(y)}→${Math.round(open1.marks[i])}`).join(' ')}`);
  const gliding = zoomIn.filter((f, i) => i > 0 && f.marks.some((y, n) => Math.abs(y - zoomIn[i - 1].marks[n]) > 0.05));
  check('…smoothly, over about a fifth of a second', gliding.length >= 6 && gliding[gliding.length - 1].t - gliding[0].t < 330 && gliding[gliding.length - 1].t - gliding[0].t > 120, `${gliding.length} frames over ${Math.round(gliding[gliding.length - 1].t - gliding[0].t)}ms`);
  check('…the pill pinned under the hand and the page still, the whole way', steady(zoomIn.map((f) => f.pill), 0.2) && steady(zoomIn.map((f) => f.top), 0) && open1.wide > open0.wide * 1.02 && open1.wide < open0.wide * 1.04, `pill ${open0.pill.toFixed(2)}→${open1.pill.toFixed(2)} · ${open0.wide.toFixed(1)}→${open1.wide.toFixed(1)}px wide`);
  check('…and a blue band opens around it on the line, from nothing', open0.shown === 0 && open1.shown > 0.9 && open1.band > 80 && open1.bandTop < open1.pill - 20 && open1.bandTop + open1.band > open1.pill + 20 && zoomIn.every((f, i) => i === 0 || f.band >= zoomIn[i - 1].band - 0.5 || f.shown === 0), `${Math.round(open1.band)}px at ${open1.shown}`);
  await film.start();
  await mouse('mouseMoved', hand.x, hand.y + 60);
  await sleep(100);
  await mouse('mouseReleased', hand.x, hand.y + 60);
  await sleep(500);
  const zoomOut = await film.stop();
  const shut = zoomOut[zoomOut.length - 1];
  s = await at();
  check('Zoom out: let go, the marks glide back to where they stood, the band closes into the notch, the pill comes to where the page is', shut.marks.every((y, i) => Math.abs(y - even[i]) < 1) && shut.shown === 0 && shut.band < 1 && Math.abs(shut.pill - (12 + (s.top / s.max) * (r.h - 24))) < 1 && Math.abs(shut.wide - open0.wide) < 0.1, `marks ${shut.marks.map(Math.round).join(',')} from ${even.map(Math.round).join(',')} · span ${Math.round(span(open1))}→${Math.round(span(shut))} · pill at ${shut.pill.toFixed(1)}`);
  // Taken and dragged at once, before it has zoomed in: the page only ever goes on, the pill under the hand
  for (const way of [1, -1]) {
    await goTo(0.45);
    await sleep(500);
    hand = await pillAt();
    await film.start();
    await mouse('mousePressed', hand.x, hand.y);
    for (let i = 1; i <= 12; i += 1) await mouse('mouseMoved', hand.x, hand.y + way * i * 5);
    await sleep(400);
    const dash = await film.stop();
    await mouse('mouseReleased', hand.x, hand.y + way * 60);
    const last = dash[dash.length - 1];
    check(`Taken and dragged ${way > 0 ? 'down' : 'up'} at once: never a step back while it zooms, the pill under the hand`, dash.every((f, i) => i === 0 || (f.top - dash[i - 1].top) * way >= 0) && Math.abs(last.pill - dash[0].pill - way * 60) <= 1 && (last.top - dash[0].top) * way > 0 && (last.top - dash[0].top) * way < ((60 / (r.h - 24)) * s.max) / 1.5, `${Math.round(dash[0].top)} → ${Math.round(last.top)} · pill ${dash[0].pill.toFixed(1)} → ${last.pill.toFixed(1)}`);
    await sleep(400);
  }
  // Taken again on its way back: from wherever it is, nothing jumps
  await goTo(0.3);
  await sleep(400);
  hand = await pillAt();
  await mouse('mousePressed', hand.x, hand.y);
  await mouse('mouseMoved', hand.x, hand.y + 150);
  await sleep(300);
  await film.start();
  await mouse('mouseReleased', hand.x, hand.y + 150);
  await sleep(90);
  const backing = await pillAt();
  await mouse('mousePressed', backing.x, backing.y);
  await sleep(350);
  const again = await film.stop();
  await mouse('mouseReleased', backing.x, backing.y);
  const hops = again.slice(1).map((f, i) => Math.max(Math.abs(f.pill - again[i].pill), ...f.marks.map((y, n) => Math.abs(y - again[i].marks[n]))) / Math.max(1, (f.t - again[i].t) / 16.7));
  check('Taken again on its way back, the pill, the marks and the page go on from where they are', Math.max(...hops) < 40 && steady(again.map((f) => f.top), 0) && Math.abs(again[again.length - 1].pill - again[Math.floor(again.length * 0.6)].pill) < 0.2, `most in a frame ${Math.round(Math.max(...hops))}px · page ${steady(again.map((f) => f.top), 0) ? 'still' : 'moved'}`);
  await sleep(400);
  // The button let go where the rail never heard it: it isn't left zoomed in
  const stuck = [];
  for (let i = 0; i < 3; i += 1) {
    await goTo(0.45);
    await sleep(300);
    hand = await pillAt();
    await mouse('mousePressed', hand.x, hand.y);
    await sleep(300);
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 500, button: 'none', buttons: 0 });
    await sleep(450);
    stuck.push(await get(`document.querySelector('.mc-rail').classList.contains('is-dragging') || Number(getComputedStyle(document.querySelector('.mc-rail-band')).opacity) > 0`));
    await mouse('mouseReleased', 300, 500);
  }
  check('Let go out of its hearing, the drag ends and it zooms out', stuck.every((v) => !v), stuck.join(' '));
  // A year pressed: it goes there, and nothing glides
  await goTo(0.45);
  await mouse('mouseMoved', r.x + r.w / 2, r.top + r.h * 0.45);
  await sleep(400);
  const aim = (await rail()).marks.filter((m) => m.shown && m.opacity === 1)[0];
  await film.start();
  await mouse('mouseMoved', r.x + r.w / 2, r.top + aim.y);
  await mouse('mousePressed', r.x + r.w / 2, r.top + aim.y);
  await sleep(60);
  await mouse('mouseMoved', r.x + r.w / 2, r.top + aim.y + 1);
  await sleep(120);
  await mouse('mouseReleased', r.x + r.w / 2, r.top + aim.y + 1);
  await sleep(350);
  const year = await film.stop();
  const landed = await rail();
  check('A year pressed on the rail: it goes there, no mark gliding, no band', inPeriod(aim.label, landed.pill) && year.every((f) => f.shown === 0) && year[0].marks.every((_, n) => steady(year.map((f) => f.marks[n]), 1)) && Math.abs(landed.thumbMid - aim.y) <= 1.5, `${aim.label} → ${landed.pill} · notch at ${landed.thumbMid} for ${Math.round(aim.y)}`);
  // Less motion asked for: in and out in one frame, the pill the same size, the band and the fine drag all the same
  await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await goTo(0.45);
  await sleep(300);
  hand = await pillAt();
  await film.start();
  await mouse('mousePressed', hand.x, hand.y);
  await sleep(250);
  const [cut0, cut1] = await film.stop().then((f) => [f, f[f.length - 1]]);
  await film.start();
  await mouse('mouseReleased', hand.x, hand.y);
  await sleep(250);
  const cutOut = await film.stop();
  const states = (frames) => new Set(frames.map((f) => f.marks.map((y) => Math.round(y * 4)).join())).size;
  check('Reduced motion: it is in, and out, in one frame, with the band and no growing pill', states(cut0) === 2 && states(cutOut) === 2 && cut1.shown > 0.9 && cut1.band > 80 && cutOut[cutOut.length - 1].shown === 0 && steady([...cut0, ...cutOut].map((f) => f.wide), 0.1), `in ${states(cut0)} states · out ${states(cutOut)} · band ${Math.round(cut1.band)}px`);
  await chrome.send('Emulation.setEmulatedMedia', { features: [] });
  await sleep(200);

  // Dragged fast the grid draws only the screen, never a blank one, and the cards around it once it slows
  await goTo(0.1);
  await sleep(300);
  const grip = await pillAt();
  const mounted = () => get(`document.querySelectorAll('.memex-masonry-cell').length`);
  const around = await mounted();
  await mouse('mousePressed', grip.x, grip.y);
  let blank = 0;
  let fewest = Infinity;
  for (let i = 1; i <= 24; i += 1) {
    await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grip.x, y: grip.y + 15 * i, button: 'left', buttons: 1 });
    await sleep(20);
    const seen = await get(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { const g = document.querySelector('.mc-grid').getBoundingClientRect(); let cards = 0; for (const fx of [0.08, 0.25, 0.42, 0.58, 0.75]) for (const y of [300, 420, 540, 660, 780]) if (document.elementFromPoint(g.left + g.width * fx, y)?.closest('[data-item-key]')) cards += 1; done({ cards, mounted: document.querySelectorAll('.memex-masonry-cell').length }); })))`);
    if (seen.cards < 15) blank += 1;
    fewest = Math.min(fewest, seen.mounted);
  }
  await sleep(500);
  const filled = await mounted();
  await mouse('mouseReleased', grip.x, grip.y + 360);
  check('…dragged fast, the screen is never blank, with fewer cards built a frame, and the ones around it come once it slows', blank === 0 && fewest < around * 0.75 && filled >= around * 0.8, `${blank} blank of 24 · ${around} cards before, ${fewest} at the fewest, ${filled} after`);
  await sleep(500);
  const up = await pull(-r.h, 10);
  await sleep(400);
  await goTo(0.45);
  await sleep(150);
  const down = await pull(r.h, 10);
  check('…and one drag still reaches either end', up.fraction === 0 && down.fraction > 0.995, `up ${up.fraction} · down ${down.fraction.toFixed(4)}`);
  // Hovering to aim, the ticks hold still
  await goTo(0.45);
  await sleep(1500);
  await mouse('mouseMoved', r.x + r.w / 2, r.top + r.h * 0.3);
  await sleep(300);
  const aimed = (await rail()).marks.map((m) => m.y).join();
  await mouse('mouseMoved', r.x + r.w / 2, r.top + r.h * 0.7);
  await sleep(300);
  check('…hovered along, no mark moves away from the pointer', (await rail()).marks.map((m) => m.y).join() === aimed);
  await shot('rail-fisheye');

  // Scrolling wakes it; it goes quiet again a moment after
  await rest();
  await run(`${SCROLLER}.scrollTop = 900`);
  // Awake at once; the pill settles in over the e-ink's 140ms, the names stay away
  const woke = await until(async () => { const now = await rail(); return now?.active && now.pillShown && !now.labelShown; }, 1000);
  const slept = await until(async () => !(await rail()).active, 3000);
  check('Scrolling wakes it (the pill, no names), and it rests again a moment after', woke && slept, `woke ${woke} · rested ${slept}`);

  // The keyboard: a slider
  await run(`document.querySelector('.mc-rail-track').focus()`);
  await chrome.key('End', 35);
  await sleep(200);
  s = await at();
  // (the last cards drawn may settle the end a little)
  const atEnd = s.top / s.max >= 0.97 && (await rail()).now >= 97;
  await chrome.key('Home', 36);
  await sleep(200);
  const atStart = (await at()).top === 0 && (await rail()).now === 0;
  await chrome.key('PageDown', 34);
  await sleep(200);
  const paged = (await at()).top;
  const screenful = await get(`${SCROLLER}.clientHeight`);
  await chrome.key('ArrowDown', 40);
  await sleep(200);
  const stepped = (await at()).top;
  await chrome.key('ArrowUp', 38);
  await sleep(200);
  const back = (await at()).top;
  check('Keyboard: End and Home go to the ends, Page Down a screen, the arrows a period on and back', atEnd && atStart && paged > screenful * 0.5 && paged <= screenful && stepped > paged && back < stepped, `end ${atEnd} · home ${atStart} · page ${paged} of ${screenful} · ↓ ${stepped} · ↑ ${back}`);
  r = await rail();
  check('…awake while focused, its value read out', r?.active && Boolean(r.text), say(r));
  await run(`document.activeElement?.blur()`);

  // An order that isn't by date: where you are, no dates
  await open('/everything?view=grid&sort=title:asc');
  await rest();
  r = await rail();
  check('Sorted by title the rail shows where you are, with no dates and no marks on it', r?.shown && !r.dated && r.ticks === 0, say(r));
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.w / 2, y: r.top + r.h / 2 });
  await sleep(300);
  r = await rail();
  check('…its pill says which card of how many', r?.pillShown && /^[\d,]+ of [\d,]+$/.test(r.pill), say(r));
  check('…and is the same handle', await get(`(() => { const p = getComputedStyle(document.querySelector('.mc-rail-pill')); return p.pointerEvents === 'auto' && p.cursor === 'grab'; })()`), await get(`getComputedStyle(document.querySelector('.mc-rail-pill')).pointerEvents`));
  await rest();

  // A short list: none
  await open('/everything?view=grid&q=quokkaphone', `document.querySelector('.mc-ev-page')`);
  await sleep(600);
  r = await rail();
  check('A list under three screens has none (inert, out of the tab order)', r && !r.shown && !r.visible && r.inert && r.tab === -1, say(r));

  // The List, the Table and the Timeline: none (only the grid lays out every card)
  for (const layout of ['list', 'table', 'timeline']) {
    await open(`/everything?view=${layout}`, layout === 'timeline' ? `document.querySelector('.jr-scroll')` : LOADED);
    await sleep(400);
    r = await rail();
    check(`The ${layout === 'list' ? 'List' : layout === 'table' ? 'Table' : 'Timeline'} has none`, r && !r.shown && !r.visible, say(r));
  }

  // Beside the staging tray: between the cards and the panel, clear of Back to top
  await open(GRID);
  await run(`document.activeElement?.blur()`);
  await chrome.key('a', 65, '', MOD);
  await ready(`document.querySelector('.hg-tray.is-panel')`, 4000);
  await chrome.escape();
  await run(`${SCROLLER}.scrollTop = 1500`);
  await sleep(600);
  r = await rail();
  const panel = await get(`Math.round(document.querySelector('.hg-tray.is-panel').getBoundingClientRect().left)`);
  check('With the tray open it stands just left of the panel (over the cards’ edge where the gap is narrow, as Back to top does)', r?.shown && r.x + r.w <= panel && panel - (r.x + r.w) <= 8 && r.hits.length === 0, `${say(r)} · panel at ${panel}`);
  await letter('t');
  await ready(`document.querySelector('.hg-tray-pill')`, 3000);
  await sleep(400);
  r = await rail();
  check('…collapsed to its pill, the rail ends above it', r?.shown && r.hits.length === 0, say(r));
  await run(`document.querySelector('.hg-tray-pill').click()`);
  await ready(`$has('.hg-tray-head button', 'Clear')`, 3000);
  await run(`$has('.hg-tray-head button', 'Clear').click()`);
  await ready(`!document.querySelector('.hg-tray, .hg-tray-pill')`, 3000);

  // Back to top: the rail ends above it
  await open(GRID);
  await run(`${SCROLLER}.scrollTop = 1500`);
  await sleep(400);
  r = await rail();
  const button = await get(`(() => { const b = document.querySelector('.mc-back-top'); const r = b.getBoundingClientRect(); return { shown: b.classList.contains('is-shown'), top: Math.round(r.top) }; })()`);
  check('Back to top showing, the rail ends above it', button.shown && r.bottom <= button.top - 8 && r.hits.length === 0, `${say(r)} · Back to top at ${button.top}`);

  // Reduced motion: it wakes in one frame
  await chrome.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await sleep(100);
  r = await rail();
  check('With reduced motion the labels come and go in one frame', r && r.transition.split(',').every((d) => parseFloat(d) < 0.001), r?.transition);
  await chrome.send('Emulation.setEmulatedMedia', { features: [] });

  // Dark: the same contrast
  await run(`document.documentElement.dataset.theme = 'dark'`);
  await sleep(200);
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.w / 2, y: r.top + r.h / 2 });
  await sleep(300);
  r = await rail();
  check('Dark: labels and pill 4.5:1 or better, the notch 3:1', r && r.contrast.label >= 4.5 && r.contrast.pill >= 4.5 && r.contrast.thumb >= 3, JSON.stringify(r?.contrast));
  await rest();
  r = await rail();
  check('…the notch 3:1 at rest too', r && r.contrast.thumb >= 3, JSON.stringify(r?.contrast));
  await run(`delete document.documentElement.dataset.theme`);

  // A deck's page: a rule deck of every link (newest saved first) is dated; its rows carry it
  const RULED = id(10, 9);
  rows('decks').push({ id: RULED, user_id: rows('decks')[0].user_id, name: '[test] Every link', space_id: null, kind: 'smart', query: { filters: { types: ['link'] } }, color: null, layout: {}, position: 90, last_opened_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
  await open(`/decks/${RULED}`, `document.querySelectorAll('.mc-deck-rows > li').length > 100`);
  await rest();
  r = await rail();
  check('A long deck’s page has one, beside its rows, dated (its rule runs newest saved first)', r?.shown && r.dated && r.labels.length > 0 && r.x >= r.cardsRight - 1 && r.hits.length === 0, say(r));
  // (between two ticks, so it is the bare rail that is pressed)
  const gapAt = r.marks.findIndex((m, i) => m.y > r.h * 0.5 && r.marks[i + 1]?.y - m.y > 12);
  const bareY = Math.round((r.marks[gapAt].y + r.marks[gapAt + 1].y) / 2);
  await chrome.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.w / 2, y: r.top + bareY });
  await mouse('mousePressed', r.x + r.w / 2, r.top + bareY);
  await mouse('mouseReleased', r.x + r.w / 2, r.top + bareY);
  await sleep(400);
  s = await at();
  r = await rail();
  check('…pressed, it jumps, the pill a date', Math.abs(s.top / s.max - evenly(r, bareY)) < 0.03 && PILL_DATE.test(r.pill), `${Math.round((s.top / s.max) * 100)}% · ${say(r)}`);
  rows('decks').splice(rows('decks').findIndex((d) => d.id === RULED), 1);

  // A phone: nothing on the edge at rest; the thumb comes while scrolling, 44px to a finger
  await screen(390);
  await open(GRID);
  await sleep(1600);
  r = await rail();
  check('Phone: nothing on the edge at rest', r?.shown && !r.thumbShown && r.ticks >= 0 && !r.labelShown, say(r));
  // A scroll from wherever the grid came back to (its remembered place, which it now keeps exactly)
  await run(`${SCROLLER}.scrollTop += 400`);
  await sleep(400);
  r = await rail();
  const finger = await get(`(() => { const t = document.querySelector('.mc-rail-thumb').getBoundingClientRect(); const hit = (x, y) => Boolean(document.elementFromPoint(x, y)?.closest('.mc-rail-thumb, .mc-rail-pill')); const cx = t.left + t.width / 2, cy = t.top + t.height / 2; return { w: [...Array(60)].filter((_, i) => hit(t.right - i, cy)).length, h: [...Array(60)].filter((_, i) => hit(cx, t.top - 18 + i)).length, right: Math.round(innerWidth - t.right) }; })()`);
  check('Phone: scrolling brings the thumb and its date pill, a 44px target on the very edge (the thumb or its pill)', r?.active && r.thumbShown && r.pillShown && finger.w >= 44 && finger.h >= 44 && finger.right <= 8, `${say(r)} · thumb shown ${r?.thumbShown} (${r?.thumbOpacity}) · pill shown ${r?.pillShown} · target ${finger.w}×${finger.h}, ${finger.right}px from the edge`);
  const button390 = await get(`(() => { const b = document.querySelector('.mc-back-top'); const r = b.getBoundingClientRect(); return { shown: b.classList.contains('is-shown'), top: Math.round(r.top) }; })()`);
  const field = await get(`Math.round(document.querySelector('.mc-ev-field')?.getBoundingClientRect().top ?? innerHeight)`);
  check('Phone: the rail ends above Back to top and the search field', button390.shown && r.bottom <= button390.top - 8 && r.bottom <= field && r.hits.length === 0, `${say(r)} · Back to top at ${button390.top} · field at ${field}`);
  // A finger drags the thumb
  const PHONE_LABELS = `[...document.querySelectorAll('.mc-rail-label')].filter((l) => getComputedStyle(l).visibility === 'visible').length`;
  const scrollLabels = await get(PHONE_LABELS);
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const thumbAt = await get(`(() => { const t = document.querySelector('.mc-rail-thumb').getBoundingClientRect(); return { x: t.left + t.width / 2, y: t.top + t.height / 2 }; })()`);
  const before = (await at()).top;
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: thumbAt.x - 10, y: thumbAt.y }] });
  for (let i = 1; i <= 8; i += 1) {
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: thumbAt.x - 10, y: thumbAt.y + i * 30 }] });
    await sleep(40);
  }
  await sleep(200);
  const scrubLabels = await get(PHONE_LABELS);
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
  const after = (await at()).top;
  const letGo = await rail();
  check('Phone: the periods show while a finger drags, and only then', scrollLabels === 0 && scrubLabels > 0 && letGo.active && (await get(PHONE_LABELS)) === 0, `scrolling ${scrollLabels} · dragging ${scrubLabels} · let go ${await get(PHONE_LABELS)}`);
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  check('Phone: a finger on the thumb scrubs the page', after > before + 2000, `${before} → ${after}`);
  // A finger on the date pill: taken where it is, scrubs, opens nothing under it
  await run(`${SCROLLER}.scrollTop -= 400`);
  await sleep(300);
  const phoneUrl = await get('location.pathname + location.search');
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const pillAt390 = await get(`(() => { const p = document.querySelector('.mc-rail-pill').getBoundingClientRect(); return { x: p.left + p.width / 2, y: p.top + p.height / 2, top: document.querySelector('.mc-shell-main').scrollTop }; })()`);
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pillAt390.x, y: pillAt390.y }] });
  await sleep(40);
  const pressed = (await at()).top;
  for (let i = 1; i <= 8; i += 1) {
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pillAt390.x, y: pillAt390.y + i * 30 }] });
    await sleep(40);
  }
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(300);
  const pillAfter = (await at()).top;
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  check('Phone: a finger on the date pill scrubs from where it was taken, opening nothing under it', Math.abs(pressed - pillAt390.top) <= 1 && pillAfter > pressed + 2000 && (await get('location.pathname + location.search')) === phoneUrl, `${pillAt390.top} → ${pressed} → ${pillAfter} · ${await get('location.pathname + location.search')}`);
  await shot('rail-phone');
  await screen(1440);
});

check('No errors in the page', chrome.errors.length === 0, chrome.errors.join(' | '));

await chrome.close();
app.close();
await api.close();
if (!process.env.NO_BUILD) rmSync(built, { recursive: true, force: true });
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
