#!/usr/bin/env node
/* eslint-env node */
/*
 * Density (docs/decks.md → Density), in the production bundle against the
 * stand-in Supabase:
 *
 *   - Cozy, Compact and Dense on Everything, a deck's page and the public page
 *   - the defaults (Compact on a desktop and a phone, two columns on the
 *     phone; a deck Dense on a desktop), kept per device across a reload
 *   - a saved view's own density, a deck's own density (stored on the deck)
 *   - work mode: no card-drop animation, no cue sounds, no hover lift
 *   - no layout shift on switching, or on the first paint at any density
 *
 *   node scripts/check-density.mjs        NO_BUILD=<dir> to reuse a build
 *
 * Local only: no account, no real data, no network. Exits 1 on any failure.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from './lib/fake-supabase.mjs';
import { API_PORT, buildApp, serveApp, sleep, startChrome } from './lib/capture-lab.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
process.env.VITE_MEMEX_API_URL = `http://localhost:${API_PORT}`;
const built = process.env.NO_BUILD ?? mkdtempSync(join(tmpdir(), 'memex-build-'));
if (!process.env.NO_BUILD) buildApp(built);
const api = await startFakeSupabase({ port: API_PORT, image: readFileSync(join(here, 'fixture-images/photo-0.75.jpg')), scrape: 400, latency: 40 });
const app = await serveApp(built);
const chrome = await startChrome(api);

const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DECK = id(10, 1);
const USER = api.rows('decks')[0].user_id;
const at = new Date().toISOString();
api.rows('saved_views').push({ id: id(16, 1), user_id: USER, name: 'mx dense view', definition: { filters: { types: ['link'] }, density: 'dense' }, position: 0, created_at: at, updated_at: at });

await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.$ = (sel) => document.querySelector(sel);
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text));
    window.$fill = (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
    // Layout shifts that weren't caused by a press, from the very first paint
    window.__shifts = [];
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__shifts.push(e.value); }).observe({ type: 'layout-shift', buffered: true });
    // Every sound starts with a gain node (cuelume)
    window.__sounds = 0;
    if (window.AudioContext) { const make = AudioContext.prototype.createGain; AudioContext.prototype.createGain = function (...a) { window.__sounds += 1; return make.apply(this, a); }; }
    window.$cls = () => window.__shifts.reduce((a, b) => a + b, 0);
    window.$columns = () => new Set([...document.querySelectorAll('.mc-grid .memex-masonry-cell')].map((el) => Math.round(el.getBoundingClientRect().left))).size;
  `,
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) console.error(`FAIL  ${name}  (${detail})`);
};
const run = (code) => chrome.evaluate(`(() => { ${code} })()`);
const ready = (expression, ms) => chrome.waitFor(expression, ms);
const until = async (test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await sleep(50);
  }
  return false;
};
const open = async (path, there) => {
  await chrome.go(app.url + path);
  await ready(there, 30000);
  await sleep(1500);
};
const phone = (on) =>
  chrome.send('Emulation.setDeviceMetricsOverride', on ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const CARDS = `document.querySelectorAll('.mc-cards-page [data-item-key]').length > 2`;
/**
 * “No shift”: under 0.005. What is left on a cold load is the page's
 * placeholders settling by a few pixels (0.0002 on a Mac, about 0.0013 with
 * a Linux runner's fonts), not anything density does.
 */
const NONE = 0.005;
const density = (scope = '.mc-cards-page') => chrome.evaluate(`['cozy','compact','dense'].find((d) => document.querySelector('${scope}')?.classList.contains('mc-density-' + d))`);
const section = async (name, steps) => {
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

await section('defaults', async () => {
  await open('/everything?view=grid', CARDS);
  check('A desktop starts Compact', (await density()) === 'compact', await density());
  check('…in work mode', await chrome.evaluate(`$('.mc-cards-page').classList.contains('is-work')`));
  const compactColumns = await chrome.evaluate('$columns()');
  check('…with more columns than Cozy (at 1440)', compactColumns >= 4, compactColumns);
  check('First paint: no layout shift', (await chrome.evaluate('$cls()')) < NONE, await chrome.evaluate('$cls()'));
  await phone(true);
  await run(`localStorage.removeItem('memex.density')`);
  await open('/everything?view=grid', CARDS);
  check('A phone starts Compact too, two columns', (await density()) === 'compact' && (await chrome.evaluate('$columns()')) === 2, `${await density()} ${await chrome.evaluate('$columns()')}`);
  check('…and no shift on the first paint', (await chrome.evaluate('$cls()')) < NONE, await chrome.evaluate('$cls()'));
  await run(`localStorage.setItem('memex.density', 'cozy')`);
  await open('/everything?view=grid', CARDS);
  check('Phone Cozy: one column', (await chrome.evaluate('$columns()')) === 1, await chrome.evaluate('$columns()'));
  check('…and no shift on the first paint', (await chrome.evaluate('$cls()')) < NONE, await chrome.evaluate('$cls()'));
  await phone(false);
  await run(`localStorage.removeItem('memex.density')`);
});

await section('switching', async () => {
  await open('/everything?view=grid', CARDS);
  await run(`$('[aria-label="View options"]').click()`);
  await ready(`$has('.mc-view-panel [role="radio"]', 'Cozy')`);
  await run(`$has('.mc-view-panel [role="radio"]', 'Cozy').click()`);
  await sleep(500);
  check('View panel: Cozy', (await density()) === 'cozy');
  check('…as it was: no work mode', await chrome.evaluate(`!$('.mc-cards-page').classList.contains('is-work')`));
  check('…three columns at 1440', (await chrome.evaluate('$columns()')) === 3, await chrome.evaluate('$columns()'));
  await chrome.escape();
  await run(`document.activeElement?.blur()`);
  const before = await chrome.evaluate('$cls()');
  await chrome.key('d', 68, 'd');
  await sleep(600);
  check('D: Cozy → Compact', (await density()) === 'compact');
  await chrome.key('d', 68, 'd');
  await sleep(600);
  check('D: Compact → Dense, the List', (await density()) === 'dense' && (await chrome.evaluate(`Boolean($('.mc-list .memex-row'))`)));
  const heights = await chrome.evaluate(`[...document.querySelectorAll('.mc-list .memex-row')].slice(0, 12).map((r) => Math.round(r.getBoundingClientRect().height))`);
  check('Dense rows are 32–36px', heights.length > 5 && heights.every((h) => h >= 32 && h <= 36), heights.join(','));
  check('…each with its space dot', await chrome.evaluate(`[...document.querySelectorAll('.mc-list .memex-row-dot')].some((d) => getComputedStyle(d).display === 'block')`));
  check('Switching shifts nothing on its own (CLS without input)', (await chrome.evaluate('$cls()')) - before < NONE, (await chrome.evaluate('$cls()')) - before);
  await open('/everything?view=grid', CARDS);
  check('Kept on this device across a reload', (await density()) === 'dense');
  check('…and painted Dense from the first frame', (await chrome.evaluate('$cls()')) < NONE, await chrome.evaluate('$cls()'));
  await run(`localStorage.setItem('memex.density', 'cozy')`);
});

await section('saved view', async () => {
  await open('/everything?view=grid', CARDS);
  await run(`$('[aria-label="View options"]').click()`);
  await ready(`$has('.mc-view-panel a', 'mx dense view')`);
  await run(`$has('.mc-view-panel a', 'mx dense view').click()`);
  await sleep(800);
  check('A saved view’s own density applies when it’s opened', (await density()) === 'dense', await density());
  await run(`localStorage.setItem('memex.density', 'cozy')`);
});

await section('work mode', async () => {
  await run(`localStorage.setItem('memex.density', 'compact')`);
  await open('/everything?view=grid', CARDS);
  await run(`window.__sounds = 0`);
  await run(`const f = $('#mc-ev-field'); f.focus(); $fill(f, 'a quiet thought mxquiet')`);
  await sleep(100);
  await run(`$('#mc-ev-field').closest('form').requestSubmit()`);
  await ready(`document.querySelector('dialog[open] #mc-capture-text')`);
  await run(`document.querySelector('#mc-capture-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await ready(`$has('.mc-grid [data-item-key]', 'mxquiet')`, 8000);
  const card = `$has('.mc-grid [data-item-key]', 'mxquiet')`;
  check('Work mode: a new card doesn’t drop in', await chrome.evaluate(`getComputedStyle(${card}).animationName === 'none'`), await chrome.evaluate(`getComputedStyle(${card}).animationName`));
  await sleep(500);
  check('…and makes no sound', (await chrome.evaluate('window.__sounds')) === 0, await chrome.evaluate('window.__sounds'));
  check('…and cards don’t lift on hover', await chrome.evaluate(`(() => { const c = document.querySelector('.mc-grid .mc-card'); return getComputedStyle(c).transform === 'none'; })()`));
  await run(`localStorage.setItem('memex.density', 'cozy')`);
  await open('/everything?view=grid', CARDS);
  await run(`window.__sounds = 0`);
  await run(`const f = $('#mc-ev-field'); f.focus(); $fill(f, 'a cozy thought mxcozy')`);
  await sleep(100);
  await run(`$('#mc-ev-field').closest('form').requestSubmit()`);
  await ready(`document.querySelector('dialog[open] #mc-capture-text')`);
  await run(`document.querySelector('#mc-capture-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await ready(`$has('.mc-grid [data-item-key]', 'mxcozy')`, 8000);
  check('Cozy as it was: the new card drops in', await chrome.evaluate(`getComputedStyle($has('.mc-grid [data-item-key]', 'mxcozy')).animationName !== 'none'`));
});

await section('deck', async () => {
  await run(`localStorage.setItem('memex.density', 'cozy')`);
  await open(`/decks/${DECK}`, `document.querySelectorAll('.mc-deck-row').length === 5`);
  check('A deck starts Dense on a desktop, whatever the device’s density, until it has its own', (await density('.mc-deck')) === 'dense', await density('.mc-deck'));
  for (const level of ['Dense', 'Compact', 'Cozy']) {
    await run(`$has('.mc-deck [role="radio"]', '${level}').click()`);
    await sleep(400);
    const row = await chrome.evaluate(`Math.round($('.mc-deck-row-link').getBoundingClientRect().height)`);
    check(`Deck page: ${level}`, (await density('.mc-deck')) === level.toLowerCase(), `${await density('.mc-deck')}, rows ${row}px`);
  }
  await run(`$has('.mc-deck [role="radio"]', 'Dense').click()`);
  check('…stored on the deck', await until(() => api.rows('decks').find((d) => d.id === DECK).layout?.density === 'dense'));
  check('…not on the device', (await chrome.evaluate(`localStorage.getItem('memex.density')`)) === 'cozy');
  await open(`/decks/${DECK}`, `document.querySelectorAll('.mc-deck-row').length === 5`);
  check('…and still Dense after a reload', (await density('.mc-deck')) === 'dense');
  check('…with no shift on the first paint', (await chrome.evaluate('$cls()')) < NONE, await chrome.evaluate('$cls()'));
  const rows = await chrome.evaluate(`[...document.querySelectorAll('.mc-deck-row-link')].map((r) => Math.round(r.getBoundingClientRect().height))`);
  check('Dense deck rows are 32–36px', rows.every((h) => h >= 32 && h <= 36), rows.join(','));
});

await section('public page', async () => {
  // Make a share as the app would, then open it signed out
  const res = await fetch(`${api.url}/deck-shares`, { method: 'POST', headers: { authorization: `Bearer ${api.session.access_token}`, 'content-type': 'application/json' }, body: JSON.stringify({ deckId: DECK }) });
  const { data } = await res.json();
  await run(`sessionStorage.setItem('__out', '1'); localStorage.clear(); localStorage.setItem('memex.density', 'compact')`);
  await open(`/d/${data.token}`, `document.querySelectorAll('.mc-deck-row').length === 5`);
  check('Public page: follows this device’s density', (await density('.mc-shared')) === 'compact');
  for (const level of ['Dense', 'Cozy']) {
    await run(`$has('.mc-shared-top [role="radio"]', '${level}').click()`);
    await sleep(300);
    check(`Public page: ${level}`, (await density('.mc-shared')) === level.toLowerCase());
  }
  check('…and changing it keeps nothing on the device', (await chrome.evaluate(`localStorage.getItem('memex.density')`)) === 'compact');
  await run(`sessionStorage.removeItem('__out')`);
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
