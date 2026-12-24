#!/usr/bin/env node
/* eslint-env node */
/*
 * Open all (docs/open-tabs.md), in the production bundle against the
 * stand-in Supabase, with window.open stubbed so a test can say which calls
 * the browser “blocked”:
 *
 *   - every link is called, in the deck's order, in ONE click handler
 *   - blocked calls are detected; the launch sheet opens with the first one
 *     left focused; Enter (a real key press) walks the rest; Skip; Done
 *   - the pop-up tip shows once, ever
 *   - Copy links / Copy as Markdown copy exactly the deck's links
 *   - more than 20 asks first, and opens nothing until you say so
 *   - a link that isn't http(s) is never opened, from Open all or its row
 *   - a deck with a rule opens what it shows now: its matches and what was
 *     added by hand, never a hidden card
 *   - Open all from Everything (the selection bar) and ⌘↵ in ⌘K
 *
 *   node scripts/check-open-all.mjs        NO_BUILD=<dir> to reuse a build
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

/** ⌘ on a Mac, Ctrl elsewhere (DevTools modifier bits: Ctrl 2, Meta 4), as the app reads them. */
const MOD = process.platform === 'darwin' ? 4 : 2;
const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = api.rows('decks')[0].user_id;
const LIBRARY = api.rows('projects')[0].id;
const at = new Date().toISOString();
// A deck of 25, and one with a link that must never open
api.rows('decks').push(
  { id: id(10, 50), user_id: USER, name: 'mx big deck', space_id: null, kind: 'manual', query: null, layout: {}, position: 50, last_opened_at: null, created_at: at, updated_at: at },
  { id: id(10, 51), user_id: USER, name: 'mx odd deck', space_id: null, kind: 'manual', query: null, layout: {}, position: 51, last_opened_at: null, created_at: at, updated_at: at },
);
api.rows('links').push({ ...api.rows('links')[0], id: id(1, 9001), url: 'javascript:alert(1)', title: 'mx not a web page', project_id: LIBRARY });
for (let n = 1; n <= 25; n++) api.rows('deck_links').push({ id: id(14, n), user_id: USER, deck_id: id(10, 50), link_id: id(1, 30 + n), position: n, section: null, created_at: at });
[[id(1, 40), 1], [id(1, 9001), 2], [id(1, 41), 3]].forEach(([link, position], i) => api.rows('deck_links').push({ id: id(15, i + 1), user_id: USER, deck_id: id(10, 51), link_id: link, position, section: null, created_at: at }));

// A deck with a rule (every link from one made-up site: 20 of them), one more added by hand, one match hidden
api.rows('decks').push({ id: id(10, 52), user_id: USER, name: 'mx rule deck', space_id: null, kind: 'smart', query: { sites: ['site7.example.com'] }, color: null, layout: {}, position: 52, last_opened_at: null, created_at: at, updated_at: at });
api.rows('deck_links').push(
  { id: id(17, 1), user_id: USER, deck_id: id(10, 52), link_id: id(1, 1), position: 1, hidden: false, section: null, created_at: at },
  { id: id(17, 2), user_id: USER, deck_id: id(10, 52), link_id: id(1, 8), position: 2, hidden: true, section: null, created_at: at },
);

const DECK = id(10, 1);
const urlsOf = (deck) => api.rows('deck_links').filter((r) => r.deck_id === deck).sort((a, b) => a.position - b.position).map((r) => api.rows('links').find((l) => l.id === r.link_id)).filter((l) => /^https?:/.test(l.url));

await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.__opened = []; window.__allow = Infinity; window.__copied = null; window.__behind = []; window.__closed = 0;
    // A tab opened behind this one: an anchor clicked with ⌘/Ctrl (openUrlInBackgroundTab); recorded, not followed
    document.addEventListener('click', (e) => { const a = e.target; if (a instanceof HTMLAnchorElement && a.target === '_blank' && a.hidden) { window.__behind.push(a.href); e.preventDefault(); } }, true);
    // The browser's pop-up blocker, played by the test: calls past __allow return null
    window.open = (url, target) => { window.__opened.push({ url, target }); return window.__opened.length <= window.__allow ? { opener: {}, close: () => { window.__closed += 1; } } : null; };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text) => { window.__copied = text; return Promise.resolve(); } } });
    window.$ = (sel) => document.querySelector(sel);
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text));
  `,
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) console.error(`FAIL  ${name}  (${detail})`);
};
const run = (code) => chrome.evaluate(`(() => { ${code} })()`);
const ready = (expression, ms) => chrome.waitFor(expression, ms);
const open = async (path, there) => {
  await chrome.go(app.url + path);
  await ready(there, 30000);
  await sleep(800);
};
const reset = (allow = 'Infinity') => run(`window.__opened = []; window.__allow = ${allow}; window.__copied = null; window.__behind = []; window.__closed = 0`);
const until = async (test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await sleep(50);
  }
  return false;
};
const section = async (name, steps) => {
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

await section('all open', async () => {
  await open(`/decks/${DECK}`, `document.querySelectorAll('.mc-deck-row').length === 5`);
  await reset();
  // Called inside the click, before anything else happens: read right after it, in the same task
  const calls = await run(`$('.mc-deck-open').click(); return window.__opened.map((c) => c.url + ' ' + c.target)`);
  const want = urlsOf(DECK).map((l) => `${l.url} _blank`);
  check('Every link, in the deck’s order, in one click', JSON.stringify(calls) === JSON.stringify(want), `${calls.length} calls`);
  check('All opened: a toast says so', await ready(`/Opened 5 tabs\\./.test($('.mc-toast')?.textContent ?? '')`, 4000));
  check('…and no sheet', await chrome.evaluate(`!document.querySelector('dialog.mc-oa-sheet[open]')`));
  check('…and the deck knows it was opened', await until(() => Date.now() - Date.parse(api.rows('decks').find((d) => d.id === DECK).last_opened_at) < 60000));
});

await section('blocked', async () => {
  // A computer (fine pointer, hover) opens the rest behind memex; a touch screen (and a headless
  // Linux Chrome, which reports neither) opens each in front. Whichever this browser is, that's checked.
  const behind = await chrome.evaluate(`matchMedia('(hover: hover) and (pointer: fine)').matches`);
  const opened = behind ? 'window.__behind' : 'window.__opened.slice(5).map((c) => c.url)';
  console.log(`(launch sheet: ${behind ? 'tabs behind memex, as on a computer' : 'tabs in front, as on a phone'})`);
  await reset(1);
  // A real click focuses the button first (the dialog gives focus back to it)
  const calls = await run(`$('.mc-deck-open').focus(); $('.mc-deck-open').click(); return window.__opened.length`);
  check('Blocked: every call was tried', calls === 5, calls);
  const first = behind ? 0 : 1;
  if (behind) {
    check('…the one that got through is closed again (the list starts from the top)', (await chrome.evaluate('window.__closed')) === 1);
    check('…the launch sheet says so', await ready(`$has('dialog[open] h2', 'Open 5 tabs') && /blocked the tabs/.test($('dialog[open] .mc-sheet-lede').textContent)`, 4000));
  } else {
    check('…the one that got through stays open', (await chrome.evaluate('window.__closed')) === 0);
    check('…the launch sheet says so', await ready(`$has('dialog[open] h2', 'Opened 1 of 5.') && /blocked the rest/.test($('dialog[open] .mc-sheet-lede').textContent)`, 4000));
  }
  check('…the first link left is focused', await chrome.evaluate(`document.activeElement?.matches('.mc-oa-row.is-next') && document.activeElement.textContent.includes(${JSON.stringify(urlsOf(DECK)[first].title)})`));
  check('…and the pop-up tip shows', await chrome.evaluate(`Boolean($('.mc-oa-tip'))`));
  await run(`window.__allow = Infinity`);
  await chrome.enter();
  await sleep(200);
  check('Enter opens it', await chrome.evaluate(`JSON.stringify(${opened}) === ${JSON.stringify(JSON.stringify([urlsOf(DECK)[first].url]))}`), await chrome.evaluate(`JSON.stringify(${opened})`));
  check('…and the count follows', await chrome.evaluate(`/${first + 1} of 5 open/.test($('.mc-oa-progress').textContent)`));
  check('…and focus moves to the next', await chrome.evaluate(`document.activeElement?.matches('.mc-oa-row.is-next') && document.activeElement.textContent.includes(${JSON.stringify(urlsOf(DECK)[first + 1].title)})`));
  await run(`$has('dialog[open] button', 'Skip').click()`);
  await sleep(150);
  check('Skip passes one by', await chrome.evaluate(`${opened}.length === 1 && document.activeElement?.textContent.includes(${JSON.stringify(urlsOf(DECK)[first + 2].title)})`));
  for (let i = first + 2; i < 5; i++) {
    await chrome.enter();
    await sleep(200);
  }
  const want = [first, ...Array.from({ length: 5 - (first + 2) }, (_, i) => first + 2 + i)].map((i) => urlsOf(DECK)[i].url);
  check('…until none are left, each in the deck’s order', await chrome.evaluate(`JSON.stringify(${opened}) === ${JSON.stringify(JSON.stringify(want))} && /4 of 5 open/.test($('.mc-oa-progress').textContent) && Boolean($has('dialog[open] p', 'skipped'))`), await chrome.evaluate(`JSON.stringify(${opened}) + ' ' + $('.mc-oa-progress').textContent`));
  await run(`$has('dialog[open] button', 'Copy links').click()`);
  await sleep(100);
  check('Copy links: exactly the links, one per line', (await chrome.evaluate('window.__copied')) === urlsOf(DECK).map((l) => l.url).join('\n'));
  await run(`$has('dialog[open] button', 'Copy as Markdown').click()`);
  await sleep(100);
  check('Copy as Markdown: a line each', (await chrome.evaluate('window.__copied')) === urlsOf(DECK).map((l) => `- [${l.title.replace(/([\\[\]])/g, '\\$1')}](${l.url})`).join('\n'));
  await run(`$has('dialog[open] button', 'Done').click()`);
  await sleep(300);
  check('Done closes it, and focus goes back', await chrome.evaluate(`!document.querySelector('dialog[open]') && document.activeElement?.matches('.mc-deck-open')`));
  await reset(1);
  await run(`$('.mc-deck-open').click()`);
  await ready(`$has('dialog[open] h2', 'Open 5 tabs') || $has('dialog[open] h2', 'Opened 1 of 5.')`, 4000);
  check('The tip shows once, ever', await chrome.evaluate(`!$('.mc-oa-tip')`));
  await chrome.escape();
  await sleep(300);
  check('Esc closes the sheet', await chrome.evaluate(`!document.querySelector('dialog[open]')`));
});

await section('more than 20', async () => {
  await open(`/decks/${id(10, 50)}`, `document.querySelectorAll('.mc-deck-row').length === 25`);
  await reset();
  await run(`$('.mc-deck-open').click()`);
  check('More than 20: asks first', await ready(`$has('dialog[open] h2', 'Open 25 tabs?')`, 4000));
  check('…and opens nothing yet', (await chrome.evaluate('window.__opened.length')) === 0);
  const calls = await run(`$has('dialog[open] .mc-btn.is-primary', 'Open 25 tabs').click(); return window.__opened.length`);
  check('…then opens all 25 from its own button', calls === 25, calls);
});

await section('never javascript:', async () => {
  await open(`/decks/${id(10, 51)}`, `document.querySelectorAll('.mc-deck-row').length === 3`);
  await reset();
  const calls = await run(`$('.mc-deck-open').click(); return window.__opened.map((c) => c.url)`);
  check('Open all skips a link that isn’t http(s)', calls.length === 2 && calls.every((u) => /^https?:/.test(u)), calls.join(' '));
  await reset();
  const before = await chrome.evaluate('location.href');
  await run(`$has('.mc-deck-row-link', 'mx not a web page').click()`);
  await sleep(300);
  check('…and its row opens nothing, and goes nowhere', (await chrome.evaluate('window.__opened.length')) === 0 && (await chrome.evaluate('location.href')) === before);
  check('…its row has no href at all', await chrome.evaluate(`!$has('.mc-deck-row-link', 'mx not a web page').hasAttribute('href')`));
});

await section('a deck with a rule', async () => {
  await open(`/decks/${id(10, 52)}`, `document.querySelectorAll('.mc-deck-row').length === 20`);
  check('A rule deck shows its matches, the one added by hand, and not the hidden one', await chrome.evaluate(`/^Follows site7\\.example\\.com · 1 added · 1 hidden$/.test($('.mc-deck-summary').textContent)`), await chrome.evaluate(`$('.mc-deck-summary')?.textContent`));
  await reset();
  const shown = await run(`return [...document.querySelectorAll('.mc-deck-row a.mc-deck-row-link')].map((a) => a.href)`);
  const calls = await run(`$('.mc-deck-open').click(); return window.__opened.map((c) => c.url)`);
  const hidden = api.rows('links').find((l) => l.id === id(1, 8)).url;
  const matches = api.rows('links').filter((l) => l.url.startsWith('https://site7.example.com/') && l.url !== hidden).map((l) => l.url);
  check('Open all on a rule deck opens what it shows now, in its order', calls.length === 20 && JSON.stringify(calls) === JSON.stringify(shown), `${calls.length} calls, ${shown.length} rows`);
  check('…every match and the one added by hand', matches.every((url) => calls.includes(url)) && calls.includes(api.rows('links').find((l) => l.id === id(1, 1)).url));
  check('…and never the hidden one', !calls.includes(hidden));
});

await section('cards and goto', async () => {
  await open('/everything?view=grid', `document.querySelectorAll('[data-item-key^="link:"]').length > 2`);
  const keys = await run(`return [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].slice(0, 3).map((el) => el.dataset.itemKey)`);
  for (const key of keys) await run(`document.querySelector('[data-item-key="${key}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, ctrlKey: true }))`);
  await ready(`$has('.hg-tray-foot button', 'Open 3')`, 4000);
  await reset();
  const calls = await run(`$has('.hg-tray-foot button', 'Open 3').click(); return window.__opened.map((c) => c.url)`);
  // Only the web links among them (the javascript: one never opens)
  const want = keys.map((key) => api.rows('links').find((l) => `link:${l.id}` === key).url).filter((url) => /^https?:/.test(url));
  check('Everything: Open all for the staged cards, in the order staged', JSON.stringify(calls) === JSON.stringify(want), `${calls.length}: ${calls.join(' ')} want ${want.join(' ')} keys ${keys.join(' ')}`);
  await chrome.escape();
  await sleep(200);
  await reset();
  await chrome.key('k', 75, '', MOD); // ⌘K (Ctrl+K off a Mac)
  await ready(`document.querySelector('dialog.mc-goto[open] input')`);
  await chrome.paste('Reading this');
  await ready(`$has('.mc-goto-row.is-active', 'Reading this week')`);
  await chrome.key('Enter', 13, '\r', MOD); // ⌘↵ (Ctrl+↵ off a Mac)
  await sleep(300);
  check('⌘K: ⌘↵ on a deck opens its tabs', (await chrome.evaluate('window.__opened.length')) === 5 && (await chrome.evaluate(`!document.querySelector('dialog.mc-goto[open]')`)));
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
