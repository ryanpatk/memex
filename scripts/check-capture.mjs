#!/usr/bin/env node
/* eslint-env node */
/*
 * Saving a link is instant (docs/instant-save.md). Builds the web app for
 * production against a stand-in Supabase on this machine (made-up rows, a
 * delay on every answer; scripts/lib/fake-supabase.mjs), slows Chrome's
 * network on top of that, and checks with real key presses:
 *
 *   - speed: first Enter → the space step with the cursor in it, and second
 *     Enter → the card on screen, each under 50ms (Grid, List, Table, in a
 *     space; the Journal's one Enter too)
 *   - nothing is waited for or fetched again: no list, no count
 *   - the title arrives by itself; the server has the link once, in its space
 *   - ten links pasted as fast as the keys go: all there, in order, once
 *   - a refetch landing mid-save never makes a card disappear
 *   - offline, refused and lost-answer saves keep the link, offer Retry,
 *     survive a reload, and end up saved once
 *   - the cursor is back in the field, ready for the next paste
 *
 *   node scripts/check-capture.mjs            (a few minutes)
 *   NO_BUILD=<dir> node scripts/check-capture.mjs   reuse a build
 *   BUDGET=250 …                                   a slower machine (CI)
 *
 *   ONLY=speed,journal,ten,refetch,fail          some of it
 *
 * Local only: no account, no real data, no network. Exits 1 on any failure.
 * CHROME=<path> overrides the browser; SHOTS=<dir> saves screenshots.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from './lib/fake-supabase.mjs';
import { API_PORT, buildApp, serveApp, sleep, startChrome } from './lib/capture-lab.mjs';

const BUDGET_MS = Number(process.env.BUDGET ?? 50);
const SPACE = { id: '00000005-0000-4000-8000-000000000002', name: 'Design' };
const here = fileURLToPath(new URL('.', import.meta.url));
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const built = process.env.NO_BUILD ?? mkdtempSync(join(tmpdir(), 'memex-build-'));
if (!process.env.NO_BUILD) buildApp(built);
const api = await startFakeSupabase({ port: API_PORT, image: readFileSync(join(here, 'fixture-images/photo-0.75.jpg')) });
const app = await serveApp(built);
const chrome = await startChrome(api);

const only = process.env.ONLY?.split(',');
const part = (name) => !only || only.includes(name);
const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });
const round = (n) => (n == null ? '—' : Math.round(n));
let count = 0;
const newToken = () => `probe-${Date.now().toString(36)}-${String((count += 1)).padStart(3, '0')}`; // padded: no token is the start of another
const urlOf = (token) => `https://new.example.com/${token}`;
const lab = () => chrome.evaluate('JSON.parse(JSON.stringify(__lab))');
const serverLinks = (token) => api.rows('links').filter((row) => row.url.includes(token));
const FIELD = '#mc-cards-field';
const shot = async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), await chrome.shot()); };

const open = async (path) => {
  await chrome.go(app.url + path);
  await chrome.waitFor(`document.querySelectorAll('[data-item-key]').length > 3 && document.querySelector('#mc-cards-field, .jr-composer-input')`, 30000);
  await sleep(2500);
};
const watch = (tokens) => chrome.evaluate(`Object.assign(__lab, { watch: ${JSON.stringify(tokens)}, enters: [], sheetOpen: [], sheetShut: [], cards: {}, scraped: {}, longTasks: [], dupes: 0, vanished: 0 })`);
const focusField = (selector = FIELD) => chrome.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);

/** Paste, Enter, (a beat to see it), Enter; the two times and what the server was asked meanwhile. */
const saveOne = async () => {
  const token = newToken();
  await watch([token]);
  await chrome.paste(urlOf(token));
  await sleep(150);
  await chrome.enter();
  await chrome.waitFor('__lab.sheetOpen.length > 0');
  await sleep(350);
  const from = api.log.length;
  await chrome.enter();
  const shown = await chrome.waitFor(`'${token}' in __lab.cards`);
  const focus = await chrome.evaluate('document.activeElement?.id');
  await sleep(400);
  const { enters, sheetOpen, cards, dupes, vanished } = await lab();
  return { token, from, shown, focus, first: sheetOpen[0] - enters[0], second: cards[token] - enters[1], dupes, vanished };
};
const isListFetch = ({ method, path, query }) =>
  method === 'HEAD' || (method === 'GET' && (/\/(notes|tasks|self_messages|profiles|profile_notes|profile_tasks)$/.test(path) || (/\/(links|profile_links)$/.test(path) && !/=eq\./.test(query))));

/* ---------- Speed, on a slow network ---------- */

if (part('speed')) {
  await chrome.throttle(400, 400);
  for (const [where, path] of [['Grid', '/library'], ['Grid, in a space', `/library?space=${SPACE.id}`], ['List', '/library?view=list'], ['Table', '/library?view=table']]) {
    // The app itself loads at full speed; the saves run on the slow network
    await chrome.throttle(0, 0);
    await open(path);
    await chrome.throttle(400, 400);
    await focusField();
    const runs = [];
    for (let i = 0; i < 5; i++) {
      runs.push(await saveOne());
      await sleep(700);
    }
    const worst = (key) => Math.max(...runs.map((r) => r[key]));
    const all = (key) => runs.map((r) => round(r[key])).join(' ');
    check(`${where}: first Enter opens the space step in under ${BUDGET_MS}ms`, worst('first') < BUDGET_MS, `${all('first')} ms`);
    check(`${where}: second Enter shows the card in under ${BUDGET_MS}ms`, runs.every((r) => r.shown) && worst('second') < BUDGET_MS, `${all('second')} ms`);
    check(`${where}: the cursor is back in the field`, runs.every((r) => r.focus === FIELD.slice(1)), runs.map((r) => r.focus).join(' '));
    check(`${where}: one card each, always on screen`, runs.every((r) => r.dupes === 0 && r.vanished === 0));
    if (where === 'Grid') await shot('saved-slow-network');
    const last = runs.at(-1);
    await chrome.throttle(0, 0);
    await chrome.waitFor(`'${last.token}' in __lab.scraped`, 30000);
    await sleep(3500);
    const refetched = api.log.slice(runs[0].from).filter(isListFetch);
    check(`${where}: no list or count is fetched again`, refetched.length === 0, refetched.map((r) => `${r.method} ${r.path}`).join(', '));
    const rows = runs.map((r) => serverLinks(r.token));
    check(`${where}: each link is on the server once, with its title`, rows.every((r) => r.length === 1 && r[0].title?.startsWith('Scraped:')), rows.map((r) => r.length).join(' '));
    if (path.includes('space=')) {
      const filed = rows.flat().every((row) => api.rows('profile_links').some((m) => m.link_id === row.id && m.profile_id === SPACE.id));
      const label = await chrome.evaluate(`document.querySelector('[data-item-key="link:${rows.at(-1)[0]?.id}"]')?.textContent.includes('${SPACE.name}')`);
      check(`${where}: filed in ${SPACE.name}, and the card says so`, filed && label);
    }
  }
}

/* ---------- The Journal: one Enter ---------- */

if (part('journal')) {
  await open('/');
  await chrome.throttle(400, 400);
  await focusField('.jr-composer-input');
  const journal = [];
  for (let i = 0; i < 5; i++) {
    const token = newToken();
    await watch([token]);
    await chrome.paste(urlOf(token));
    await sleep(150);
    await chrome.enter();
    await chrome.waitFor(`'${token}' in __lab.cards`);
    const { enters, cards } = await lab();
    journal.push(cards[token] - enters[0]);
    await sleep(900);
  }
  check(`Journal: Enter shows the entry in under ${BUDGET_MS}ms`, Math.max(...journal) < BUDGET_MS, `${journal.map(round).join(' ')} ms`);
  await chrome.throttle(0, 0);
}

/* ---------- Ten in a row, as fast as the keys go ---------- */

if (part('ten')) {
  await open('/library');
  await focusField();
  const ten = Array.from({ length: 10 }, newToken);
  await watch(ten);
  const startedAt = Date.now();
  for (const token of ten) {
    await chrome.paste(urlOf(token));
    await chrome.enter();
    await chrome.enter();
  }
  const typed = Date.now() - startedAt;
  const allShown = await chrome.waitFor(`${JSON.stringify(ten)}.every((t) => t in __lab.cards)`, 5000);
  const orderOf = () => chrome.evaluate(`(() => { const cells = [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].map((c) => { const r = c.getBoundingClientRect(); return { r, text: c.textContent }; }).sort((a, b) => Math.round(a.r.top - b.r.top) || a.r.left - b.r.left); return cells.map((c) => c.text.match(/probe-[a-z0-9]+-\\d+/)?.[0]).filter(Boolean); })()`);
  // A masonry's reading order is its list order; the list's own order is what the server and the app sort by
  const newestFirst = [...ten].reverse();
  check('Ten quick pastes: every card shows up', allShown, `typed in ${typed} ms`);
  await shot('ten-quick-pastes');
  const first3 = (await orderOf()).slice(0, 3);
  check('Ten quick pastes: newest first on screen', first3.length === 3 && first3.every((t, i) => t === newestFirst[i]), first3.join(' '));
  await chrome.waitFor(`${JSON.stringify(ten)}.every((t) => t in __lab.scraped)`, 30000);
  for (let i = 0; i < 60 && !ten.every((t) => serverLinks(t)[0]?.title?.startsWith('Scraped:')); i++) await sleep(250);
  const landed = api.rows('links').filter((row) => ten.some((t) => row.url.endsWith(t)));
  check('Ten quick pastes: ten links on the server, in order', landed.map((row) => row.url).join() === ten.map(urlOf).join(), `${landed.length}`);
  const { dupes, vanished } = await lab();
  check('Ten quick pastes: never twice, never gone', dupes === 0 && vanished === 0, `${dupes} twice, ${vanished} gone`);
  await open('/library');
  const afterReload = (await orderOf()).slice(0, 3);
  check('Ten quick pastes: the same order after a reload', afterReload.every((t, i) => t === newestFirst[i]), afterReload.join(' '));

  /* ---------- The same link twice in one breath ---------- */

  await focusField();
  const twice = newToken();
  await watch([twice]);
  await chrome.paste(urlOf(twice));
  await chrome.enter();
  await Promise.all([chrome.enter(), chrome.paste('')]);
  await chrome.paste(urlOf(twice));
  await chrome.enter();
  await chrome.enter();
  await sleep(4000);
  check('The same link saved twice at once is one link', serverLinks(twice).length === 1, serverLinks(twice).length);
}

/* ---------- Back from another tab: everything refetching while you save ---------- */

if (part('refetch')) {
  await open('/library');
  await sleep(29000); // the lists count as fresh for 30s
  await focusField();
  api.options.latency = 900;
  await chrome.evaluate(`window.dispatchEvent(new Event('visibilitychange'))`);
  const raced = [];
  for (let i = 0; i < 4; i++) {
    await sleep(200);
    raced.push(await saveOne());
  }
  await watch(raced.map((r) => r.token));
  await sleep(6000);
  const race = await lab();
  check('Refetching while you save: every card stays', raced.every((r) => r.shown && r.vanished === 0) && race.vanished === 0 && race.dupes === 0, `${raced.map((r) => round(r.second)).join(' ')} ms; gone in ${race.vanished} frames`);
  check(`Refetching while you save: still under ${BUDGET_MS}ms`, Math.max(...raced.map((r) => r.second)) < BUDGET_MS);
  api.options.latency = 120;
}

/* ---------- When saving fails ---------- */

if (part('fail')) {
  const cardText = (token) => chrome.evaluate(`[...document.querySelectorAll('[data-item-key^="link:"]')].find((c) => c.textContent.includes('${token}'))?.textContent ?? ''`);
  const pressRetry = (token) => chrome.evaluate(`[...[...document.querySelectorAll('[data-item-key^="link:"]')].find((c) => c.textContent.includes('${token}')).querySelectorAll('button')].find((b) => b.textContent.includes('Retry')).click()`);

  await open('/library');
  await focusField();
  api.options.failWrites = 'refused';
  const refused = await saveOne();
  await sleep(1500);
  check('Refused: the card stays and offers Retry', (await cardText(refused.token)).includes('Retry'), await cardText(refused.token));
  await shot('refused');
  api.options.failWrites = false;
  await pressRetry(refused.token);
  await sleep(2500);
  check('Refused, then Retry: saved once', serverLinks(refused.token).length === 1 && !(await cardText(refused.token)).includes('Retry'));

  api.options.failWrites = true;
  const broken = await saveOne();
  await sleep(1500);
  check('Server down: the card stays and offers Retry', (await cardText(broken.token)).includes('Retry'));
  await open('/library');
  check('Server down: the link survives a reload', (await cardText(broken.token)).includes(broken.token) || (await cardText('Scraped')).includes(broken.token));
  api.options.failWrites = false;
  for (let i = 0; i < 80 && serverLinks(broken.token).length === 0; i++) await sleep(250);
  await sleep(2500);
  check('Server back: it saves by itself, once', serverLinks(broken.token).length === 1 && !(await cardText(broken.token)).includes('Retry'), serverLinks(broken.token).length);

  await focusField();
  await chrome.offline(true);
  const away = await saveOne();
  await sleep(800);
  check('Offline: the card stays and offers Retry', (await cardText(away.token)).includes('Retry'), `${round(away.second)} ms`);
  await shot('offline');
  await chrome.offline(false);
  await chrome.evaluate(`window.dispatchEvent(new Event('online'))`);
  for (let i = 0; i < 60 && serverLinks(away.token).length === 0; i++) await sleep(250);
  await sleep(2500);
  check('Back online: it saves by itself, once', serverLinks(away.token).length === 1 && !(await cardText(away.token)).includes('Retry'));

  api.options.dropResponses = 1;
  const lost = await saveOne();
  for (let i = 0; i < 60 && (await cardText(lost.token)).includes('Retry'); i++) await sleep(250);
  await sleep(9000);
  check('Answer lost on the way back: saved once, not twice', serverLinks(lost.token).length === 1 && !(await cardText(lost.token)).includes('Retry'), serverLinks(lost.token).length);
  check('Nothing is left waiting on this device', (await chrome.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('memex.link-')).length`)) === 0, await chrome.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('memex.link-')).join(' ')`));
}

check('No errors in the page', chrome.errors.length === 0, chrome.errors.join(' | '));

await chrome.close();
app.close();
await api.close();
if (!process.env.NO_BUILD) rmSync(built, { recursive: true, force: true });
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
