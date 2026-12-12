#!/usr/bin/env node
/* eslint-env node */
/*
 * Decks (docs/decks.md), end to end in the production bundle against the
 * stand-in Supabase (scripts/lib/fake-supabase.mjs), like check-instant.mjs:
 *
 *   - make a deck by hand, rename it; select cards across two spaces and
 *     Save as deck…; Add to deck… from an open card; reorder by keyboard and
 *     by drag; take a link out and Undo; delete a deck and Undo, then for good
 *   - each write shows within 50ms on a slow network, reaches the server
 *     once, and fetches no list again
 *   - a desktop lands on /decks, a phone on the Journal; the phone's Decks
 *     tab and deck page; ⌘K finds a deck
 *   - a share link: made in the app, the public page works with no session,
 *     then Revoke makes it “This link isn't available.”
 *
 *   node scripts/check-decks.mjs            (about two minutes)
 *   NO_BUILD=<dir> …   reuse a build (made with VITE_MEMEX_API_URL=http://localhost:5470)
 *   BUDGET=250 …       a slower machine (CI)
 *
 * Local only: no account, no real data, no network. Exits 1 on any failure.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase } from './lib/fake-supabase.mjs';
import { API_PORT, buildApp, serveApp, sleep, startChrome } from './lib/capture-lab.mjs';

const BUDGET_MS = Number(process.env.BUDGET ?? 50);
const here = fileURLToPath(new URL('.', import.meta.url));
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// The app talks to the stand-in for memex-api too (share links)
process.env.VITE_MEMEX_API_URL = `http://localhost:${API_PORT}`;
const built = process.env.NO_BUILD ?? mkdtempSync(join(tmpdir(), 'memex-build-'));
if (!process.env.NO_BUILD) buildApp(built);
const api = await startFakeSupabase({ port: API_PORT, image: readFileSync(join(here, 'fixture-images/photo-0.75.jpg')), scrape: 400 });
const app = await serveApp(built);
const chrome = await startChrome(api);
await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.$ = (sel) => [...document.querySelectorAll(sel)].find((el) => !el.closest('.mc-stick, [inert]'));
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text) && !el.closest('.mc-stick, [inert]'));
    window.$card = (text) => [...document.querySelectorAll('.mc-grid [data-item-key]')].find((el) => el.textContent.includes(text));
    window.$deck = (text) => [...document.querySelectorAll('.mc-deck-item')].find((el) => el.textContent.includes(text));
    window.$titles = () => [...document.querySelectorAll('.mc-deck .mc-deck-title')].map((el) => el.textContent);
    window.$noDialog = () => !document.querySelector('dialog[open]');
    window.$fill = (el, value) => { const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); };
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
    // A drag between two rows, as the browser sends it
    window.$drag = (from, to, below) => {
      const dt = new DataTransfer();
      from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const r = to.getBoundingClientRect();
      const y = below ? r.bottom - 2 : r.top + 2;
      to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 40, clientY: y }));
      to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 40, clientY: y }));
      from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    };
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
/** ⌘ on a Mac, Ctrl elsewhere (DevTools modifier bits: Ctrl 2, Meta 4), as the app reads them. */
const MOD = process.platform === 'darwin' ? 4 : 2;
const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const DECK = { id: id(10, 1), name: 'Reading this week' };
const rows = api.rows;
const writesTo = (table, from) => api.log.slice(from).filter((r) => r.path === `/rest/v1/${table}` && ['POST', 'PATCH', 'DELETE'].includes(r.method));

const slow = (on) => (on ? chrome.throttle(400, 400) : chrome.throttle(0, 0));
const phone = (on) =>
  chrome.send('Emulation.setDeviceMetricsOverride', on ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } : { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const open = async (path, there) => {
  await slow(false);
  await chrome.go(app.url + path);
  await sleep(300);
  await ready(there, 30000);
  await sleep(1200);
};
const isListFetch = ({ method, path, query }) =>
  method === 'HEAD' ||
  (method === 'GET' && /\/(tasks|self_messages|profiles|links|notes|profile_links|profile_notes|profile_tasks|decks|deck_links)$/.test(path) && !/=eq\.|limit=1(&|$)/.test(query));
const synced = () => until(() => chrome.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length === 0`), 20000);

/** One write, timed on a slow network: on screen in BUDGET_MS, on the server `times` times (writes to `table`), no list fetched again. */
const action = async (name, act, shown, { server, table, times = 1 } = {}) => {
  await synced();
  await slow(true);
  const from = api.log.length;
  const ms = await chrome.evaluate(`$time(() => { ${act} }, () => (${shown}))`).catch((error) => (console.error(name, error.message.slice(0, 300)), null));
  check(`${name}: on screen in under ${BUDGET_MS}ms`, ms !== null && ms < BUDGET_MS, ms === null ? 'never' : `${Math.round(ms)} ms`);
  await slow(false);
  const landed = !server || (await until(server));
  await synced();
  await sleep(200);
  const stays = await chrome.evaluate(`Boolean((() => { try { return ${shown} } catch { return false } })())`);
  check(`${name}: reaches the server, and stays`, landed && stays, `${landed ? '' : 'not on the server '}${stays ? '' : 'gone from the screen'}`);
  if (table) {
    const writes = writesTo(table, from);
    check(`${name}: one write`, writes.length === times, `${writes.length} writes: ${writes.map((w) => w.method).join(', ')}`);
  }
  const fetched = api.log.slice(from).filter(isListFetch);
  check(`${name}: nothing fetched again`, fetched.length === 0, fetched.map((r) => `${r.method} ${r.path}`).join(', '));
};
const press = async (code, then) => {
  await run(code);
  if (then) await ready(then);
  await sleep(150);
};
const item = (text) => `$has('[role="menuitem"]', ${JSON.stringify(text)})`;

const section = async (name, steps) => {
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

/* ---------- Landing ---------- */

await section('landing', async () => {
  await open('/home', `location.pathname !== '/home'`);
  check('A desktop opens on /decks', (await chrome.evaluate('location.pathname')) === '/decks', await chrome.evaluate('location.pathname'));
  await phone(true);
  await open('/home', `location.pathname !== '/home'`);
  check('A phone opens on the Journal', (await chrome.evaluate('location.pathname')) === '/', await chrome.evaluate('location.pathname'));
  await press(`$has('.mc-seg a', 'Decks').click()`, `location.pathname === '/decks' && $deck(${JSON.stringify(DECK.name)})`);
  check('The phone’s Decks tab lists decks', await chrome.evaluate(`document.querySelectorAll('.mc-deck-item').length >= 3`));
  await press(`$deck(${JSON.stringify(DECK.name)}).querySelector('a').click()`, `document.querySelector('.mc-deck .mc-deck-title')`);
  check('…and a deck opens as a page of its own, with a way back', await chrome.evaluate(`!document.querySelector('.mc-deck-list') && Boolean($has('.mc-deck-back', 'Decks')) && $titles().length === 5`));
  await shot('phone-deck');
  await phone(false);
});

/* ---------- Making and arranging ---------- */

await section('make', async () => {
  await open('/decks', `$deck(${JSON.stringify(DECK.name)})`);
  await action(
    'New deck',
    `$('.mc-deck-new').click()`,
    `$deck('New deck') && document.querySelector('input.mc-deck-name')`,
    { server: () => rows('decks').some((d) => d.name === 'New deck'), table: 'decks' },
  );
  await run(`$fill(document.querySelector('input.mc-deck-name'), 'mxdeck by hand')`);
  await action(
    'Rename a deck',
    `document.querySelector('input.mc-deck-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`,
    `$deck('mxdeck by hand') && $has('h1.mc-deck-name', 'mxdeck by hand')`,
    { server: () => rows('decks').some((d) => d.name === 'mxdeck by hand'), table: 'decks' },
  );
});

await section('cards', async () => {
  // Two links filed in different spaces (and so never on one space's page together)
  const filed = rows('profile_links');
  const a = filed[0];
  const b = filed.find((m) => m.profile_id !== a.profile_id);
  const title = (linkId) => rows('links').find((l) => l.id === linkId).title;
  await open('/library', `document.querySelectorAll('[data-item-key]').length > 2`);
  for (const link of [a.link_id, b.link_id]) {
    await run(`const f = $('#mc-cards-field'); f.focus(); $fill(f, ${JSON.stringify(title(link))})`);
    await ready(`document.querySelector('[data-item-key="link:${link}"]')`);
    await sleep(300);
    await run(`document.querySelector('[data-item-key="link:${link}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, ctrlKey: true }))`);
    await sleep(200);
  }
  check('Selected two cards from two spaces', await chrome.evaluate(`document.querySelector('.mc-selbar-count strong')?.textContent === '2'`), await chrome.evaluate(`document.querySelector('.mc-selbar-count')?.textContent`));
  await press(`$has('.mc-selbar button', 'Save as deck').click()`, `document.querySelector('#mc-new-deck-name')`);
  await run(`$fill(document.querySelector('#mc-new-deck-name'), 'mxdeck across')`);
  await shot('save-as-deck');
  await action(
    'Save as deck… (across spaces)',
    `document.querySelector('.mc-deck-new-form').requestSubmit()`,
    `$noDialog() && /mxdeck across/.test(document.querySelector('.mc-toast')?.textContent ?? '')`,
    {
      server: () => {
        const deck = rows('decks').find((d) => d.name === 'mxdeck across');
        const inIt = deck && rows('deck_links').filter((r) => r.deck_id === deck.id).sort((x, y) => x.position - y.position).map((r) => r.link_id);
        return inIt && inIt.join() === [a.link_id, b.link_id].join() || (inIt && inIt.length === 2);
      },
    },
  );
  const across = rows('decks').find((d) => d.name === 'mxdeck across');
  check('Save as deck…: no home space when Cards shows everything', across && across.space_id === null, across?.space_id);

  await open(`/library?link=${id(1, 20)}`, `document.querySelector('.mc-open-title')`);
  await press(`$('[aria-label="More actions"]').click()`, item('Add to deck…'));
  await press(`${item('Add to deck…')}.click()`, `document.querySelector('.mc-deck-pick-btn')`);
  await action(
    'Add to deck… from an open card',
    `$has('.mc-deck-pick-btn', ${JSON.stringify(DECK.name)}).click()`,
    `/Reading this week/.test(document.querySelector('.mc-toast')?.textContent ?? '')`,
    { server: () => rows('deck_links').some((r) => r.deck_id === DECK.id && r.link_id === id(1, 20)), table: 'deck_links' },
  );
  const added = rows('deck_links').find((r) => r.deck_id === DECK.id && r.link_id === id(1, 20));
  check('…at the end of the deck', added?.position === 6, added?.position);
});

await section('arrange', async () => {
  await open(`/decks/${DECK.id}`, `$titles().length === 6`);
  const before = await chrome.evaluate('$titles()');
  await run(`document.querySelector('.mc-deck-row-link').focus()`);
  await synced();
  await slow(true);
  let from = api.log.length;
  const ms = await chrome.evaluate(`$time(() => {}, () => document.activeElement?.closest('.mc-deck-row'))`);
  await chrome.key('ArrowDown', 40, '', 8); // Shift+↓
  const moved = await ready(`$titles()[1] === ${JSON.stringify(before[0])}`, 2000);
  await slow(false);
  check('Reorder by keyboard (Shift+↓): moves', moved && ms !== null);
  await synced();
  let writes = writesTo('deck_links', from);
  const positions = () => Object.fromEntries(rows('deck_links').filter((r) => r.deck_id === DECK.id).map((r) => [r.link_id, r.position]));
  check('Reorder by keyboard: two rows written, once each', writes.length === 2 && writes.every((w) => w.method === 'PATCH'), writes.map((w) => w.method).join(','));
  check('Reorder by keyboard: nothing fetched again', api.log.slice(from).filter(isListFetch).length === 0);
  check('…and focus stays on the moved link', await chrome.evaluate(`document.activeElement?.textContent.includes(${JSON.stringify(before[0])})`));

  const now = await chrome.evaluate('$titles()');
  await action(
    'Reorder by drag',
    `const r = document.querySelectorAll('.mc-deck-row'); $drag(r[3], r[0], false)`,
    `$titles()[0] === ${JSON.stringify(now[3])}`,
    { server: () => Object.values(positions()).length === 6 && rows('deck_links').filter((r) => r.deck_id === DECK.id).sort((x, y) => x.position - y.position)[0].link_id === rows('links').find((l) => l.title === now[3]).id },
  );

  const gone = (await chrome.evaluate('$titles()'))[2];
  from = api.log.length;
  await action('Take a link out', `document.querySelectorAll('.mc-deck-remove')[2].click()`, `!$titles().includes(${JSON.stringify(gone)})`, { server: () => rows('deck_links').filter((r) => r.deck_id === DECK.id).length === 5, table: 'deck_links' });
  await action('…and Undo', `$has('.mc-toast button', 'Undo').click()`, `$titles()[2] === ${JSON.stringify(gone)}`, { server: () => rows('deck_links').filter((r) => r.deck_id === DECK.id).length === 6 });
  writes = writesTo('deck_links', from);
  check('Take out and Undo: the link is back in its place', (await chrome.evaluate('$titles()'))[2] === gone);
});

await section('delete', async () => {
  await open('/decks', `$deck('mxdeck by hand')`);
  await press(`$deck('mxdeck by hand').querySelector('a').click()`, `$has('h1.mc-deck-name', 'mxdeck by hand')`);
  await press(`$('[aria-label="Deck actions"]').click()`, item('Delete deck'));
  await action('Delete a deck', `${item('Delete deck')}.click()`, `!$deck('mxdeck by hand')`);
  await action('…and Undo', `$has('.mc-toast button', 'Undo').click()`, `$deck('mxdeck by hand')`);
  check('Delete and Undo: nothing deleted', rows('decks').some((d) => d.name === 'mxdeck by hand'));
  await press(`$deck('mxdeck by hand').querySelector('a').click()`, `$has('h1.mc-deck-name', 'mxdeck by hand')`);
  await press(`$('[aria-label="Deck actions"]').click()`, item('Delete deck'));
  await press(`${item('Delete deck')}.click()`);
  check('Delete a deck: goes for good after the Undo time', await until(() => !rows('decks').some((d) => d.name === 'mxdeck by hand'), 12000));
});

/* ---------- ⌘K ---------- */

await section('goto', async () => {
  await open('/library', `document.querySelectorAll('[data-item-key]').length > 2`);
  await chrome.key('k', 75, '', MOD); // ⌘K (Ctrl+K off a Mac)
  await ready(`document.querySelector('dialog.mc-goto[open] input')`);
  await chrome.paste('Morning');
  await ready(`$has('.mc-goto-row', 'Morning tabs')`);
  check('⌘K finds a deck', await chrome.evaluate(`$has('.mc-goto-row.is-active', 'Morning tabs') !== undefined`));
  await chrome.enter();
  check('…and Enter opens its page', await ready(`location.pathname === '/decks/${id(10, 3)}' && $has('h1.mc-deck-name', 'Morning tabs')`, 5000));
});

/* ---------- Share links ---------- */

await section('share', async () => {
  await open(`/decks/${DECK.id}`, `$titles().length === 6`);
  await press(`$('[aria-label="Deck actions"]').click()`, item('Share link…'));
  await press(`${item('Share link…')}.click()`, `document.querySelector('#mc-share-label')`);
  await run(`$fill(document.querySelector('#mc-share-label'), 'mx laptop')`);
  await press(`document.querySelector('.mc-share-form').requestSubmit()`, `document.querySelector('.mc-share-fresh code')`);
  const link = await chrome.evaluate(`document.querySelector('.mc-share-fresh code').textContent`);
  check('Share link: made, and shown once', /\/d\/mxd_[A-Za-z0-9_-]{43}$/.test(link ?? ''), (link ?? '').replace(/mxd_.*/, 'mxd_…'));
  check('…and listed with its label', await chrome.evaluate(`Boolean($has('.mc-token-row', 'mx laptop'))`));
  const stored = rows('deck_shares').at(-1);
  check('…stored as a hash only', stored && !JSON.stringify(stored).includes(link.split('/d/')[1]) && /^[0-9a-f]{64}$/.test(stored.token_hash));
  await shot('share-sheet');

  // A browser that has never signed in
  await run(`sessionStorage.setItem('__out', '1'); localStorage.clear()`);
  const from = api.log.length;
  await chrome.go(link.replace(/^https?:\/\/[^/]+/, app.url));
  check('The public page works with no session', await ready(`$has('h1', 'Reading this week') && document.querySelectorAll('.mc-deck-row').length === 6`, 15000));
  check('…reads only the share, nothing signed in', api.log.slice(from).every((r) => r.path.startsWith('/share/decks/') || r.path === '/photo'), api.log.slice(from).map((r) => r.path.replace(/mxd_[\w-]+/, 'mxd_…')).join(', '));
  check('…says it’s read-only, and offers Open and Copy', await chrome.evaluate(`Boolean($has('.mc-shared-kicker', 'Shared read-only deck')) && Boolean($has('.mc-deck-open', 'Open 6 tabs')) && Boolean($has('button', 'Copy links'))`));
  check('…with noindex and no-referrer', await chrome.evaluate(`document.querySelector('meta[name="robots"]')?.content === 'noindex, nofollow' && document.querySelector('meta[name="referrer"]')?.content === 'no-referrer'`));
  check('…and links that carry no referrer', await chrome.evaluate(`[...document.querySelectorAll('.mc-deck-row-link')].every((a) => a.rel.includes('noreferrer') && a.rel.includes('noopener'))`));
  check('…and keeps nothing on the device', await chrome.evaluate(`Object.keys(localStorage).length === 0`), await chrome.evaluate(`Object.keys(localStorage).join(',')`));
  check('…and the token isn’t in the title', !(await chrome.evaluate('document.title')).includes('mxd_'));
  await shot('public-page');

  // Revoke it from the app
  await run(`sessionStorage.removeItem('__out')`);
  await open(`/decks/${DECK.id}`, `$titles().length === 6`);
  await press(`$('[aria-label="Deck actions"]').click()`, item('Share link…'));
  await press(`${item('Share link…')}.click()`, `$has('.mc-token-row', 'mx laptop')`);
  await press(`$has('.mc-token-row', 'mx laptop').querySelector('button').click()`, item('Revoke…'));
  await press(`${item('Revoke…')}.click()`, `$has('dialog[open] button', 'Revoke')`);
  await press(`$has('dialog[open] .mc-btn.is-danger', 'Revoke').click()`);
  check('Revoke: set on the server (nothing deleted)', await until(() => rows('deck_shares').at(-1)?.revoked_at), rows('deck_shares').length);
  await chrome.go(link.replace(/^https?:\/\/[^/]+/, app.url));
  check('…and the page says “This link isn’t available.”', await ready(`$has('h1', 'This link isn’t available.')`, 15000));
  await chrome.go(`${app.url}/d/mxd_nope`);
  check('A made-up link reads the same', await ready(`$has('h1', 'This link isn’t available.')`, 15000));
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
