#!/usr/bin/env node
/* eslint-env node */
/*
 * Everything you do in memex shows at once (docs/instant-save.md). Like
 * check-capture.mjs (which covers saving links), it builds the web app for
 * production against a stand-in Supabase on this machine, slows the network,
 * and does every write the app has, checking each:
 *
 *   - shows within 50ms of the press, whatever the network is doing
 *   - reaches the server, once
 *   - fetches no list or count again
 *
 * then the ways it can go wrong: quick edits combined, the server down
 * through a reload, a flaky network, refusals (what you wrote stays, the
 * rest rolls back), and a note edited on two devices.
 *
 *   node scripts/check-instant.mjs              (about four minutes)
 *   NO_BUILD=<dir> node scripts/check-instant.mjs    reuse a build
 *   ONLY=cards,tasks,journal,inbox,quick,down,flaky,refused,devices   some of it (journal = the Timeline)
 *   BUDGET=250 …                                a slower machine (CI)
 *   NETWORK=ordinary …                          without the extra slowing (120ms an answer)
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
const only = process.env.ONLY?.split(',');
const part = (name) => !only || only.includes(name);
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
    window.$ = (sel) => [...document.querySelectorAll(sel)].find((el) => !el.closest('.mc-stick, .is-compact, [inert]'));
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text) && !el.closest('.mc-stick, .is-compact, [inert]'));
    window.$card = (text) => [...document.querySelectorAll('.mc-grid [data-item-key]')].find((el) => el.textContent.includes(text));
    window.$noDialog = () => !document.querySelector('dialog[open]');
    window.$row = (text) => [...document.querySelectorAll('[data-task-row]')].find((el) => el.textContent.includes(text));
    window.$entry = (text) => [...document.querySelectorAll('.jr-feed [data-item-key]')].find((el) => el.textContent.includes(text));
    window.$key = (el, key, more) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
    window.$fill = (el, value) => { const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
    // From the press to the first frame that shows it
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
const ready = (expression, ms) => chrome.waitFor(expression, ms);
const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EVERYTHING = '/everything?view=grid';
const MORNING = { id: id(10, 3), name: 'Morning tabs' };
const rows = api.rows;
const find = (table, text) => rows(table).filter((row) => JSON.stringify(row).includes(text));

const slow = (on) => (on && process.env.NETWORK !== 'ordinary' ? chrome.throttle(400, 400) : chrome.throttle(0, 0));
const open = async (path, there = `document.querySelectorAll('[data-item-key]').length > 2`) => {
  await slow(false);
  await chrome.go(app.url + path);
  await sleep(300);
  await ready(there, 30000);
  await sleep(1800);
};
const isListFetch = ({ method, path, query }) =>
  method === 'HEAD' || (method === 'GET' && (/\/(tasks|self_messages|profiles)$/.test(path) || /\/(links|notes|profile_links|profile_notes|profile_tasks)$/.test(path)) && !/=eq\.|limit=1(&|$)/.test(query));
const synced = () => until(() => chrome.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length === 0`), 20000);

/**
 * One action, timed on a slow network. `act` and `shown` are page code
 * (statements; an expression); `server` says it got there.
 */
const action = async (name, act, shown, server) => {
  await slow(true);
  const from = api.log.length;
  const ms = await chrome.evaluate(`$time(() => { ${act} }, () => (${shown}))`).catch((error) => (console.error(name, error.message.slice(0, 300)), null));
  check(`${name}: on screen in under ${BUDGET_MS}ms`, ms !== null && ms < BUDGET_MS, ms === null ? 'never' : `${Math.round(ms)} ms`);
  await slow(false);
  const landed = !server || (await until(server));
  await sleep(150);
  const stays = await chrome.evaluate(`Boolean((() => { try { return ${shown} } catch { return false } })())`);
  check(`${name}: reaches the server, and stays`, landed && stays, `${landed ? '' : 'not on the server '}${stays ? '' : 'gone from the screen'}`);
  const fetched = api.log.slice(from).filter(isListFetch);
  check(`${name}: nothing fetched again`, fetched.length === 0, fetched.map((r) => `${r.method} ${r.path}`).join(', '));
};
const press = async (code, then) => {
  await run(code);
  if (then) await ready(then);
  await sleep(120);
};
const menu = async (button, item) => press(`${button}.click()`, `$has('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]', ${JSON.stringify(item)})`);
const item = (text) => `$has('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]', ${JSON.stringify(text)})`;
const clickToast = (label) => `$has('.mc-toast button', ${JSON.stringify(label)}).click()`;

const openSheet = async (text) => {
  await run(`const f = $('#mc-ev-field'); f.focus(); $fill(f, ${JSON.stringify(text)})`);
  await sleep(60);
  await press(`$('#mc-ev-field').closest('form').requestSubmit()`, `document.querySelector('dialog[open] #mc-capture-text')`);
};
const ENTER = `$key(document.querySelector('#mc-capture-text'), 'Enter')`;

/** One part of the check. A step it can't take fails the part, not the run. */
const section = async (name, steps) => {
  if (!part(name)) return;
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
  api.options.failWrites = false;
  api.options.flaky = 0;
  // The lists kept on the device (for a fast first paint) are written a second behind a change.
  // A reload inside that second paints the older copy until the next refetch, so let it land
  // before the next part reloads. (Found here: a task deleted, then the page reloaded at once.)
  await sleep(1500);
};

/* ---------- Cards ---------- */

await section('cards', async () => {
  await open(EVERYTHING);
  await openSheet('a thought mxjot');
  await action('New jot', ENTER, `$noDialog() && $card('mxjot')`, () => find('self_messages', 'mxjot').length === 1);
  await openSheet('a note mxnote');
  await action('New note', `$key(document.querySelector('#mc-capture-text'), 'Enter', { metaKey: true })`, `$noDialog() && $card('mxnote')`, () => find('notes', 'mxnote').length === 1);
  await openSheet('[] a task mxtask');
  await action('New task', ENTER, `$noDialog() && $card('mxtask')`, () => find('tasks', 'mxtask').length === 1);

  await open(`/everything?view=grid&link=${id(1, 6)}`, `document.querySelector('.mc-open-title')`);
  await menu(`$('[aria-label="More actions"]')`, 'Edit…');
  await press(`${item('Edit…')}.click()`, `document.querySelector('#mc-edit-link-title')`);
  await run(`$fill(document.querySelector('#mc-edit-link-title'), 'Renamed mxlink')`);
  await action('Edit a link', `document.querySelector('#mc-edit-link').requestSubmit()`, `document.querySelector('.mc-open-title')?.textContent.includes('mxlink') && !document.querySelector('#mc-edit-link')`, () => find('links', 'mxlink').length === 1);
  await menu(`$('[aria-label="More actions"]')`, 'Pin');
  await action('Pin a link', `${item('Pin')}.click()`, `/, 5 sites/.test($('.mc-pins-btn').getAttribute('aria-label'))`, () => rows('links').find((l) => l.id === id(1, 6)).is_super_favorite === true);
  await menu(`$('[aria-label="More actions"]')`, 'Unpin');
  await action('Unpin a link', `${item('Unpin')}.click()`, `/, 4 sites/.test($('.mc-pins-btn').getAttribute('aria-label'))`, () => rows('links').find((l) => l.id === id(1, 6)).is_super_favorite === false);
  // Filing in a space left the interface (Milestone A): the open card adds to a deck instead
  await press(`$has('.mc-open-spaces button', 'Deck').click()`, `document.querySelector('#mc-deck-picker-field')`);
  const inDeck = () => rows('deck_links').some((m) => m.link_id === id(1, 6) && m.deck_id === MORNING.id);
  await action('Add to a deck', `$has('.mc-deck-pick-btn', '${MORNING.name}').click()`, `/Added 1 link to “${MORNING.name}”/.test(document.querySelector('.mc-toast')?.textContent ?? '')`, inDeck);
  await action('Undo adding to a deck', clickToast('Undo'), `!document.querySelector('.mc-toast:not(.is-exiting)')`, () => !inDeck());

  await open(`/everything?view=grid&link=${id(1, 3)}`, `document.querySelector('.mc-open-title')`);
  await menu(`$('[aria-label="More actions"]')`, 'Delete');
  const gone = `!document.querySelector('[data-item-key="link:${id(1, 3)}"]') && $noDialog()`;
  await action('Delete a link', `${item('Delete')}.click()`, gone);
  await action('Undo a delete', clickToast('Undo'), `document.querySelector('[data-item-key="link:${id(1, 3)}"]')`);
  check('Undo a delete: nothing was deleted', rows('links').some((l) => l.id === id(1, 3)));
  const before = Number(await chrome.evaluate(`document.querySelector('.mc-ev-count strong').textContent.replace(/\\D/g, '')`));
  await run(`document.querySelector('[data-item-key="link:${id(1, 3)}"]').click()`);
  await ready(`document.querySelector('.mc-open-title')`);
  await menu(`$('[aria-label="More actions"]')`, 'Delete');
  await press(`${item('Delete')}.click()`);
  const deleted = await until(() => !rows('links').some((l) => l.id === id(1, 3)), 12000);
  await sleep(400);
  const after = Number(await chrome.evaluate(`document.querySelector('.mc-ev-count strong').textContent.replace(/\\D/g, '')`));
  check('Delete a link: goes for good after the Undo time, and the count follows', deleted && after === before - 1, `${before} → ${after}`);

  await open(`/everything?view=grid&note=${id(2, 2)}`, `document.querySelector('.mc-note .cm-content')`);
  await run(`$fill($('.memex-note-title-input'), 'A title mxtitle')`);
  await action('Rename a note and close it', `$has('.mc-note .mc-rb', '') ; $('[aria-label^="Close note"]').click()`, `!document.querySelector('.mc-note') && $card('mxtitle')`, () => find('notes', 'mxtitle').length === 1);
  await press(`$card('mxtitle').click()`, `document.querySelector('.mc-note .cm-content')`);
  await run(`document.querySelector('.cm-content').focus()`);
  await chrome.paste('mxbody written here ');
  await ready(`document.querySelector('.mc-note-status').textContent === 'Saved'`, 5000);
  check('Write in a note: reaches the server', await until(() => find('notes', 'mxbody').length === 1));
  await run(`document.querySelector('.cm-content').focus()`);
  await chrome.paste('mxlast ');
  await chrome.go('about:blank');
  await sleep(300);
  await open(EVERYTHING);
  check('Write in a note: closing the tab mid-word loses nothing', await until(() => find('notes', 'mxlast').length === 1, 8000));

  await open('/everything?view=grid&type=note');
  await press(`$('[aria-label="View options"]').click()`, `$has('.mc-chip', 'Save view')`);
  await press(`$has('.mc-chip', 'Save view').click()`, `document.querySelector('#mc-view-name')`);
  await run(`$fill(document.querySelector('#mc-view-name'), 'Mxview')`);
  await action('Save a view', `document.querySelector('.mc-view-name').requestSubmit()`, `$has('.mc-view-saved', 'Mxview') && !document.querySelector('#mc-view-name')`, () => find('saved_views', 'Mxview').length === 1);
  await menu(`$('[aria-label="Mxview options"]')`, 'Rename…');
  await press(`${item('Rename…')}.click()`, `document.querySelector('#mc-view-name')`);
  await run(`$fill(document.querySelector('#mc-view-name'), 'Mxrenamed')`);
  await action('Rename a view', `document.querySelector('.mc-view-name').requestSubmit()`, `$has('.mc-view-saved', 'Mxrenamed')`, () => find('saved_views', 'Mxrenamed').length === 1);
  await menu(`$('[aria-label="Mxrenamed options"]')`, 'Delete view');
  await action('Delete a view', `${item('Delete view')}.click()`, `!$has('.mc-view-saved', 'Mxrenamed')`, () => find('saved_views', 'Mxrenamed').length === 0);

  await open(EVERYTHING);
  await press(`$('.mc-pins-btn').click()`, `document.querySelector('.mc-launch-site')`);
  await ready(`document.activeElement.matches('.mc-launch-site')`);
  const firstPin = await run(`return document.querySelector('.mc-launch-tile').dataset.pinId`);
  await action('Reorder pins', `$key(document.activeElement, 'ArrowRight', { shiftKey: true })`, `[...document.querySelectorAll('.mc-launch-tile')][1].dataset.pinId === '${firstPin}'`, () => rows('links').find((l) => l.id === firstPin).pin_position === 2);
  await run(`document.querySelector('[data-pin-id="${firstPin}"] .mc-launch-site').focus()`);
  await action('Unpin from the launcher', `$key(document.activeElement, 'Delete')`, `!document.querySelector('[data-pin-id="${firstPin}"]')`, () => rows('links').find((l) => l.id === firstPin).is_super_favorite === false);

  await open('/everything?view=list');
  const three = await run(`return [...document.querySelectorAll('.mc-list [data-item-key^="link:"]')].slice(4, 7).map((r) => r.dataset.itemKey)`);
  await run(`${JSON.stringify(three)}.forEach((k) => document.querySelector('[data-item-key="' + k + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })))`);
  await ready(`$has('.mc-selbar button', 'Add to deck')`);
  await press(`$has('.mc-selbar button', 'Add to deck').click()`, `document.querySelector('#mc-deck-picker-field')`);
  // (one the deck holds already stays as it is, so the toast may count fewer than three)
  await action('Add three cards to a deck at once', `$has('.mc-deck-pick-btn', '${MORNING.name}').click()`, `/Added \\d links? to “${MORNING.name}”/.test(document.querySelector('.mc-toast')?.textContent ?? '')`, () => three.every((k) => rows('deck_links').some((m) => m.link_id === k.slice(5) && m.deck_id === MORNING.id)));
  if (!(await chrome.evaluate(`Boolean(document.querySelector('.mc-selbar'))`))) {
    await run(`${JSON.stringify(three)}.forEach((k) => document.querySelector('[data-item-key="' + k + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })))`);
    await ready(`$has('.mc-selbar button', 'Delete')`);
  }
  await action('Delete three cards at once', `$has('.mc-selbar button', 'Delete').click()`, `${JSON.stringify(three)}.every((k) => !document.querySelector('[data-item-key="' + k + '"]'))`);
  check('Delete three cards at once: gone after the Undo time', await until(() => three.every((k) => !rows('links').some((l) => l.id === k.slice(5))), 14000));
});

/* ---------- Tasks ---------- */

await section('tasks', async () => {
  await open('/tasks', `document.querySelector('[data-task-row]')`);
  const FIELD = `document.querySelector('input[aria-label="Add a task"]')`;
  await run(`${FIELD}.focus(); $fill(${FIELD}, 'Ring the plumber mxplumb @Design ')`);
  await sleep(60);
  await action('Add a task, filed', `$key(${FIELD}, 'Enter')`, `$row('mxplumb')`, () => find('tasks', 'mxplumb').length === 1 && rows('profile_tasks').some((m) => m.task_id === find('tasks', 'mxplumb')[0].id));
  const done = () => find('tasks', 'mxplumb')[0].is_done;
  await action('Tick a task', `$row('mxplumb').querySelector('[data-col="check"]').click()`, `!$row('mxplumb') || $row('mxplumb').querySelector('[data-col="check"]').getAttribute('aria-checked') === 'true'`, done);
  await action('Undo a tick', clickToast('Undo'), `$row('mxplumb')?.querySelector('[data-col="check"]').getAttribute('aria-checked') === 'false'`, () => !done());
  await press(`$row('mxplumb').querySelector('[data-col="title"]').click()`, `document.querySelector('.mc-task-rename')`);
  await run(`$fill(document.querySelector('.mc-task-rename'), 'Ring the plumber again mxplumb')`);
  await action('Rename a task', `$key(document.querySelector('.mc-task-rename'), 'Enter')`, `$row('again mxplumb') && !document.querySelector('.mc-task-rename')`, () => find('tasks', 'again mxplumb').length === 1);
  await menu(`$row('mxplumb').querySelector('.mc-task-more')`, 'Today');
  await action('Set a due date', `${item('Today')}.click()`, `$row('mxplumb').querySelector('.mc-task-due').textContent.includes('Today')`, () => find('tasks', 'mxplumb')[0].due_date);
  await menu(`$row('mxplumb').querySelector('.mc-task-more')`, 'No due date');
  await action('Clear a due date', `${item('No due date')}.click()`, `$row('mxplumb').querySelector('.mc-task-due').classList.contains('is-empty')`, () => find('tasks', 'mxplumb')[0].due_date === null);
  await menu(`$row('mxplumb').querySelector('.mc-task-more')`, 'Delete');
  await action('Delete a task', `${item('Delete')}.click()`, `!$row('mxplumb')`);
  check('Delete a task: gone after the Undo time', await until(() => find('tasks', 'mxplumb').length === 0, 12000));
});

/* ---------- The Timeline (Everything's Timeline layout) ---------- */

await section('journal', async () => {
  await open('/everything?view=timeline', `document.querySelector('.jr-composer-input')`);
  const FIELD = `document.querySelector('.jr-composer-input')`;
  const type = async (text) => { await run(`${FIELD}.focus(); $fill(${FIELD}, ${JSON.stringify(text)})`); await sleep(60); };
  await type('a jot mxone');
  await action('Timeline: jot', `$key(${FIELD}, 'Enter')`, `$entry('mxone')`, () => find('self_messages', 'mxone').length === 1);
  await type('[] a task mxtwo');
  await action('Timeline: task', `$key(${FIELD}, 'Enter')`, `$entry('mxtwo')`, () => find('tasks', 'mxtwo').length === 1);
  await action('Timeline: tick a task', `$entry('mxtwo').querySelector('[role="checkbox"]').click()`, `$entry('mxtwo').querySelector('[role="checkbox"]').getAttribute('aria-checked') === 'true'`, () => find('tasks', 'mxtwo')[0].is_done);
  await type('a note mxthree');
  await action('Timeline: note', `$key(${FIELD}, 'Enter', { metaKey: true })`, `$entry('mxthree')`, () => find('notes', 'mxthree').length === 1);

  await press(`$entry('mxone').querySelector('.jr-bubble').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`, `document.querySelector('.jr-feed textarea')`);
  await run(`$fill(document.querySelector('.jr-feed textarea'), 'a jot mxone, edited')`);
  await action('Edit a jot', `$key(document.querySelector('.jr-feed textarea'), 'Enter')`, `$entry('mxone, edited') && !document.querySelector('.jr-feed textarea')`, () => find('self_messages', 'mxone, edited').length === 1);
  check('The Timeline offers no filing into a space', await chrome.evaluate(`!document.querySelector('.jr-feed [aria-label="File to…"]')`));
  await menu(`$entry('mxone').querySelector('[aria-label="Jot actions"]')`, 'Make a task');
  await action('Turn a jot into a task', `${item('Make a task')}.click()`, `$entry('mxone')?.dataset.itemKey.startsWith('task:')`, () => find('tasks', 'mxone').length === 1 && find('self_messages', 'mxone').length === 0);
  await type('going mxfour');
  await run(`$key(${FIELD}, 'Enter')`);
  await synced();
  await menu(`$entry('mxfour').querySelector('[aria-label="Jot actions"]')`, 'Delete');
  await action('Delete a jot', `${item('Delete')}.click()`, `!$entry('mxfour')`);
  check('Delete a jot: gone after the Undo time', await until(() => find('self_messages', 'mxfour').length === 0, 12000));
});

/* ---------- Inbox ---------- */

await section('inbox', async () => {
  await open('/inbox', `document.querySelector('.mc-proposal')`);
  await action('Approve an agent’s change', `$has('.mc-proposal', 'A clearer title').querySelector('.mc-btn.is-primary').click()`, `!$has('.mc-proposal', 'A clearer title')`, () => find('tasks', 'A clearer title').length === 1 && rows('inbox_proposals').find((p) => p.id === id(7, 1)).status === 'applied');
  await action('Reject an agent’s change', `$has('.mc-proposal button', 'Reject').click()`, `!document.querySelector('.mc-proposal')`, () => rows('inbox_proposals').find((p) => p.id === id(7, 2)).status === 'rejected');
  check('The Inbox suggests no space to file in', await chrome.evaluate(`!document.querySelector('.mc-suggestion')`));
});

/* ---------- Quick edits combine ---------- */

await section('quick', async () => {
  await open('/tasks', `document.querySelector('[data-task-row]')`);
  await synced();
  await slow(true);
  const from = api.log.length;
  const taskId = await run(`return document.querySelector('[data-task-row]').dataset.taskId`);
  for (let i = 0; i < 21; i++) await run(`document.querySelector('[data-task-id="${taskId}"] [data-col="check"]').click()`);
  await slow(false);
  const landed = await until(() => rows('tasks').find((t) => t.id === taskId).is_done === true && chrome.evaluate(`Object.keys(localStorage).every((k) => !k.startsWith('memex.change:'))`));
  const patches = api.log.slice(from).filter((r) => r.method === 'PATCH').length;
  check('Ticking 21 times quickly: ends ticked, in a few writes', landed && patches <= 4, `${patches} writes`);

  await open(EVERYTHING);
  await openSheet('mxquick first');
  await slow(true);
  await run(`$key(document.querySelector('#mc-capture-text'), 'Enter', { metaKey: true })`);
  await ready(`$card('mxquick')`);
  await press(`$card('mxquick').click()`, `document.querySelector('.memex-note-title-input')`);
  await run(`$fill($('.memex-note-title-input'), 'mxquick second')`);
  await press(`$('[aria-label^="Close note"]').click()`, `$card('mxquick second')`);
  await slow(false);
  check('Opening and renaming a note still being saved: one note, renamed', await until(() => find('notes', 'mxquick').length === 1 && find('notes', 'mxquick second').length === 1), find('notes', 'mxquick').length);
});

/* ---------- The server down, through a reload ---------- */

const pendingHere = () => chrome.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length`);

await section('down', async () => {
  await open(EVERYTHING);
  await synced();
  api.options.failWrites = true;
  await openSheet('mxdown jot');
  await run(ENTER);
  await openSheet('mxdown note');
  await run(`$key(document.querySelector('#mc-capture-text'), 'Enter', { metaKey: true })`);
  await openSheet('[] mxdown task');
  await run(ENTER);
  await ready(`$card('mxdown task')`);
  await sleep(1200);
  await shot('server-down');
  check('Server down: says what’s waiting, with Retry', await chrome.evaluate(`/not synced/.test(document.querySelector('.mc-sync')?.textContent ?? '')`), await chrome.evaluate(`document.querySelector('.mc-sync')?.textContent`));
  await open(EVERYTHING);
  await run(`document.querySelector('[data-item-key="link:${id(1, 8)}"]')`);
  check('Server down: everything is still there after a reload', await chrome.evaluate(`['mxdown jot', 'mxdown note', 'mxdown task'].every((t) => $card(t))`));
  check('Server down: nothing got there yet', find('self_messages', 'mxdown').length + find('notes', 'mxdown').length + find('tasks', 'mxdown').length === 0);
  // Rename the note, on top of it all
  await run(`$card('mxdown note').click()`);
  await press(``, `document.querySelector('.memex-note-title-input')`);
  await run(`$fill($('.memex-note-title-input'), 'mxdown note renamed')`);
  await press(`$('[aria-label^="Close note"]').click()`, `$card('mxdown note renamed')`);
  await sleep(300);
  api.options.failWrites = false;
  await run(`window.dispatchEvent(new Event('online'))`);
  await until(async () => (await pendingHere()) === 0, 40000);
  const note = find('notes', 'mxdown note');
  check('Server back: it all lands, once, in order', find('self_messages', 'mxdown').length === 1 && note.length === 1 && find('notes', 'mxdown note renamed').length === 1 && find('tasks', 'mxdown').length === 1, `${await pendingHere()} left`);
  await sleep(500);
  check('Server back: the line goes away', await chrome.evaluate(`!document.querySelector('.mc-sync')`));
});

/* ---------- A flaky network ---------- */

await section('flaky', async () => {
  await open('/tasks', `document.querySelector('[data-task-row]')`);
  await synced();
  api.options.flaky = 0.4;
  const FIELD = `document.querySelector('input[aria-label="Add a task"]')`;
  for (let i = 0; i < 12; i++) {
    await run(`${FIELD}.focus(); $fill(${FIELD}, 'mxflaky ${String(i).padStart(2, '0')} @Design ')`);
    await sleep(40);
    await run(`$key(${FIELD}, 'Enter')`);
    if (i % 3 === 0) await run(`$row('mxflaky ${String(i).padStart(2, '0')}').querySelector('[data-col="check"]').click()`);
    await sleep(120);
  }
  const ids = await run(`return Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length`);
  const landed = await until(async () => {
    if ((await pendingHere()) === 0) return true;
    await run(`window.dispatchEvent(new Event('online'))`);
    await sleep(400);
    return false;
  }, 90000);
  api.options.flaky = 0;
  const made = find('tasks', 'mxflaky');
  const filed = made.filter((t) => rows('profile_tasks').filter((m) => m.task_id === t.id).length === 1).length;
  check('Flaky network: twelve tasks land once each, filed, the right ones ticked', landed && made.length === 12 && filed === 12 && made.filter((t) => t.is_done).length === 4, `${made.length} made, ${filed} filed, ${made.filter((t) => t.is_done).length} ticked; ${ids} were waiting`);
});

/* ---------- The server says no ---------- */

await section('refused', async () => {
  await open('/tasks', `document.querySelector('[data-task-row]')`);
  await synced();
  api.options.failWrites = 'refused';
  const taskId = await run(`return document.querySelector('[data-task-row]').dataset.taskId`);
  const ROW = `document.querySelector('[data-task-id="${taskId}"]')`;
  await run(`${ROW}.querySelector('[data-col="check"]').click()`);
  const back = await ready(`${ROW}?.querySelector('[data-col="check"]').getAttribute('aria-checked') === 'false' && /back as it was/.test(document.body.textContent)`, 8000);
  check('Refused tick: unticks itself and says so', back);
  await sleep(1500);
  await menu(`${ROW}.querySelector('.mc-task-more')`, 'Delete');
  await run(`${item('Delete')}.click()`);
  await sleep(6600);
  check('Refused delete: the task comes back, and it says so', await ready(`${ROW} && /so it’s back/.test(document.body.textContent)`, 8000) && rows('tasks').some((t) => t.id === taskId));
  await press(`${ROW}.querySelector('[data-col="title"]').click()`, `document.querySelector('.mc-task-rename')`);
  await run(`$fill(document.querySelector('.mc-task-rename'), 'mxkept title'); $key(document.querySelector('.mc-task-rename'), 'Enter')`);
  await ready(`/didn’t save/.test(document.querySelector('.mc-sync')?.textContent ?? '')`, 8000);
  await shot('refused-edit');
  check('Refused edit: what you typed stays, with Retry', await chrome.evaluate(`Boolean($row('mxkept')) && Boolean($has('.mc-sync button', 'Retry'))`));
  await open('/tasks', `document.querySelector('[data-task-row]')`);
  check('Refused edit: still there after a reload', await chrome.evaluate(`Boolean($row('mxkept'))`));
  api.options.failWrites = false;
  await ready(`$has('.mc-sync button', 'Retry')`, 8000);
  await run(`$has('.mc-sync button', 'Retry')?.click()`);
  check('Refused edit, then Retry: saved', await until(() => find('tasks', 'mxkept').length === 1));

  api.options.failWrites = false;
});

/* ---------- The same note on two devices ---------- */

await section('devices', async () => {
  await open(`/everything?view=grid&note=${id(2, 5)}`, `document.querySelector('.mc-note .cm-content')`);
  await synced();
  api.options.failWrites = true;
  await run(`document.querySelector('.cm-content').focus()`);
  await chrome.paste('mxmine ');
  await sleep(2500);
  // Meanwhile, on the other device…
  const there = rows('notes').find((n) => n.id === id(2, 5));
  there.body = 'mxtheirs, written elsewhere';
  api.options.failWrites = false;
  await run(`window.dispatchEvent(new Event('online'))`);
  await until(async () => (await pendingHere()) === 0, 20000);
  const notes = rows('notes');
  check('Edited here offline and there: yours is the note, theirs is kept beside it', notes.find((n) => n.id === id(2, 5)).body.includes('mxmine') && notes.filter((n) => n.id !== id(2, 5) && n.body === 'mxtheirs, written elsewhere' && /another device/.test(n.title)).length === 1);
});

check('Nothing is left waiting on this device', (await pendingHere()) === 0, await pendingHere());
check('No errors in the page', chrome.errors.length === 0, chrome.errors.join(' | '));

await chrome.close();
app.close();
await api.close();
if (!process.env.NO_BUILD) rmSync(built, { recursive: true, force: true });
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
