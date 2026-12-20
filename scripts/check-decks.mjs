#!/usr/bin/env node
/* eslint-env node */
/*
 * Decks (docs/decks.md), end to end in the production bundle against the
 * stand-in Supabase (scripts/lib/fake-supabase.mjs), like check-instant.mjs:
 *
 *   - make a deck by hand, rename it; S on a search makes a deck that
 *     follows it (name prefilled, nothing copied in); S on a selection makes
 *     a hand-picked one; the toast's Open, Open tabs and Undo; A (Add to
 *     deck…) filters, adds, creates and says “Already in”; Add to deck… from
 *     an open card; reorder by keyboard and by drag; take a link out and
 *     Undo; delete a deck and Undo, then for good
 *   - a deck with a rule: its header words (Follows … · N added · N hidden),
 *     hide a match and Undo, put a hidden one back and Undo, take out one
 *     added by hand, Freeze (Hand-picked · N cards) and its Undo
 *   - each write shows within 50ms on a slow network, reaches the server
 *     once, and fetches no list again
 *   - a desktop and a phone both land on Everything; there is no Decks tab
 *     or strip (/decks lands on Everything, the bar is Everything · To-Read);
 *     the Decks filter shows a deck as context on the grid, with the Deck
 *     Builder open too, where a drag goes to the builder and opens no drop
 *     tray; the Deck Builder's Details opens a deck's page, whose
 *     “← Everything” returns;
 *     New deck from the builder; ⌘K finds a deck
 *   - a share link: made in the app, the public page works with no session,
 *     then Revoke makes it “This link isn't available.”
 *   - Back to top on a long deck's page: hidden at the top, shown a screen
 *     down with nothing over it (above the + on a phone), and back to the
 *     top with focus on the deck's name
 *
 *   node scripts/check-decks.mjs            (about two minutes)
 *   NO_BUILD=<dir> …   reuse a build (made with VITE_MEMEX_API_URL=http://localhost:5470)
 *   BUDGET=250 …       a slower machine (CI)
 *   ONLY=landing,make,rule deck,share,top …   some of it (a section's name)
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
    // Open tabs: recorded, never opened
    window.__opened = [];
    window.open = (url) => { window.__opened.push(url); return { opener: {}, close() {} }; };
    window.$summary = () => document.querySelector('.mc-deck-summary')?.textContent ?? '';
    window.$toast = () => document.querySelector('.mc-toast')?.textContent ?? '';
    window.$key = (el, key, more) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
    window.$ = (sel) => [...document.querySelectorAll(sel)].find((el) => !el.closest('.mc-stick, [inert]'));
    window.$has = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.textContent.includes(text) && !el.closest('.mc-stick, [inert]'));
    window.$card = (text) => [...document.querySelectorAll('.mc-grid [data-item-key]')].find((el) => el.textContent.includes(text));
    window.$deck = (text) => [...document.querySelectorAll('.mc-deck-item')].find((el) => el.textContent.includes(text));
    window.$titles = () => [...document.querySelectorAll('.mc-deck .mc-deck-row .mc-deck-title')].map((el) => el.textContent);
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
// A deck with a rule (every link from one made-up site: 20 of them), one more added by hand, one match hidden
const RULE = { id: id(10, 60), name: 'mx rule deck', site: 'site7.example.com', added: id(1, 1), hidden: id(1, 8) };
{
  const at = new Date().toISOString();
  const user = rows('decks')[0].user_id;
  rows('decks').push({ id: RULE.id, user_id: user, name: RULE.name, space_id: null, kind: 'smart', query: { sites: [RULE.site] }, color: '#d9534f', layout: {}, position: 60, last_opened_at: null, created_at: at, updated_at: at });
  rows('deck_links').push(
    { id: id(17, 1), user_id: user, deck_id: RULE.id, link_id: RULE.added, position: 1, hidden: false, section: null, created_at: at },
    { id: id(17, 2), user_id: user, deck_id: RULE.id, link_id: RULE.hidden, position: 2, hidden: true, section: null, created_at: at },
  );
}
const ruleRows = () => rows('deck_links').filter((r) => r.deck_id === RULE.id);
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

const only = process.env.ONLY?.split(',');
const section = async (name, steps) => {
  if (only && !only.includes(name)) return;
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

/* ---------- Landing ---------- */

const EVERYTHING = '/everything?view=grid';
const GRID = `document.querySelectorAll('.mc-grid [data-item-key]').length > 2`;
/** The Deck Builder open on Everything with a deck chosen (`?build=`), on whatever screen is set. */
const BUILDER = (deckId) => `/everything?view=grid&build=${encodeURIComponent(deckId)}`;
const builderShown = `document.querySelector('.mc-builder-panel, .mc-builder-tray')`;
const closeBuilder = async () => {
  await run(`document.querySelector('.mc-builder-close')?.click(); localStorage.removeItem('memex.builder.open'); localStorage.removeItem('memex.builder.deck')`);
  await sleep(200);
};

await section('landing', async () => {
  await open('/home', `location.pathname !== '/home'`);
  check('A desktop opens on Everything', (await chrome.evaluate('location.pathname')) === '/everything', await chrome.evaluate('location.pathname'));
  check('The top bar is Everything · To-Read: no Decks tab', await chrome.evaluate(`JSON.stringify([...document.querySelectorAll('.mc-top .mc-seg > *')].map((el) => el.textContent.trim())) === '["Everything","To-Read"]'`), await chrome.evaluate(`[...document.querySelectorAll('.mc-top .mc-seg > *')].map((el) => el.textContent.trim()).join(' · ')`));
  await phone(true);
  await open('/home', `location.pathname !== '/home'`);
  check('A phone opens on Everything too', (await chrome.evaluate('location.pathname')) === '/everything', await chrome.evaluate('location.pathname'));
  // The phone's way to a deck: the builder's tray, Open details
  await open(BUILDER(DECK.id), `document.querySelector('.mc-builder-tray')`);
  await press(`$('.mc-builder-tray-toggle').click()`, `document.querySelector('.mc-builder-tray .mc-builder-details')`);
  await press(`$('.mc-builder-tray .mc-builder-details').click()`, `document.querySelector('.mc-deck .mc-deck-title')`);
  check('On a phone, the builder’s Open details opens the deck as a page of its own, with “← Everything”', await chrome.evaluate(`location.pathname === '/decks/${DECK.id}' && Boolean($has('.mc-deck-back', 'Everything')) && $titles().length === 5`), await chrome.evaluate(`location.pathname + ' ' + ($('.mc-deck-back')?.textContent ?? 'no back')`));
  check('…and “← Everything” is a 44px target', await chrome.evaluate(`$('.mc-deck-back').getBoundingClientRect().height >= 44`), await chrome.evaluate(`$('.mc-deck-back').getBoundingClientRect().height`));
  await shot('phone-deck');
  await press(`$('.mc-deck-back').click()`, `location.pathname === '/everything'`);
  check('…“← Everything” returns to Everything, the builder still open', await ready(builderShown, 5000), await chrome.evaluate('location.href'));
  await closeBuilder();
  await phone(false);
});

await section('decks page', async () => {
  await open('/decks', `location.pathname === '/everything'`);
  check('/decks is Everything, with no deck strip', await chrome.evaluate(`location.pathname === '/everything' && !new URLSearchParams(location.search).has('show') && !document.querySelector('.hg-deck-strip')`), await chrome.evaluate('location.href'));
  await open('/everything?view=grid&show=decks', `location.pathname === '/everything'`);
  check('An old ?show=decks is dropped from the address', await ready(`!new URLSearchParams(location.search).has('show') && new URLSearchParams(location.search).get('view') === 'grid'`, 5000), await chrome.evaluate('location.href'));
  // A deck as context on the grid: the Decks filter
  await open(EVERYTHING, GRID);
  const all = await chrome.evaluate(`document.querySelectorAll('.mc-grid [data-item-key]').length`);
  await press(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks')).click()`, `$has('[role="menu"] [role="menuitemcheckbox"]', ${JSON.stringify(DECK.name)})`);
  await press(`$has('[role="menu"] [role="menuitemcheckbox"]', ${JSON.stringify(DECK.name)}).click()`, `new URLSearchParams(location.search).has('deck')`);
  // (Not Escape: on Everything it clears the filters, after closing the menu)
  await sleep(500);
  const narrowed = await chrome.evaluate(`document.querySelectorAll('.mc-grid [data-item-key]').length`);
  check('The Decks filter shows one deck as context on the grid', narrowed > 0 && narrowed < all && narrowed <= 6, `${all} → ${narrowed} ` + (await chrome.evaluate('location.search')));

  // Building a deck from an old one: with the Deck Builder open, the Decks
  // filter is still there, and dragging a card doesn't open the drop tray
  // (the builder is the drop target)
  await open(BUILDER(DECK.id), `document.querySelector('.mc-builder-panel') && ${GRID}`);
  const unfiltered = await chrome.evaluate(`document.querySelectorAll('.mc-grid [data-item-key]').length`);
  check('With the Deck Builder open, the Decks filter is still offered', await chrome.evaluate(`Boolean($has('.mc-ev-chips .mc-ev-facet', 'Decks'))`));
  await press(`$has('.mc-ev-chips .mc-ev-facet', 'Decks').click()`, `$has('[role="menu"] [role="menuitemcheckbox"]', ${JSON.stringify(RULE.name)})`);
  await press(`$has('[role="menu"] [role="menuitemcheckbox"]', ${JSON.stringify(RULE.name)}).click()`, `new URLSearchParams(location.search).get('deck')`);
  await sleep(500);
  const oldDeck = await chrome.evaluate(`document.querySelectorAll('.mc-grid [data-item-key]').length`);
  check('…and narrows the grid to an old deck, the builder still open', oldDeck > 0 && oldDeck < unfiltered && (await chrome.evaluate(`Boolean(${builderShown})`)), `${unfiltered} → ${oldDeck} ${await chrome.evaluate('location.search')}`);
  const inBuilt = new Set(rows('deck_links').filter((r) => r.deck_id === DECK.id && !r.hidden).map((r) => r.link_id));
  const candidates = JSON.stringify(rows('links').filter((l) => !inBuilt.has(l.id)).map((l) => `link:${l.id}`));
  const builtBefore = inBuilt.size;
  const dragged = await chrome.evaluate(`(() => {
    const ok = new Set(${candidates});
    const card = [...document.querySelectorAll('.mc-grid [data-item-key]')].find((el) => ok.has(el.dataset.itemKey));
    if (!card) return null;
    window.__dt = new DataTransfer();
    window.__dragged = card;
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
    return card.dataset.itemKey;
  })()`);
  const dragging = await ready(`document.documentElement.classList.contains('is-item-dragging')`, 3000);
  await sleep(400);
  check('A card dragged with the builder open starts a drag, and the drop tray stays shut', Boolean(dragged) && dragging && (await chrome.evaluate(`!document.querySelector('.mc-tray')`)), `${dragged} · dragging ${dragging} · tray ${await chrome.evaluate(`Boolean(document.querySelector('.mc-tray'))`)}`);
  await run(`
    const panel = document.querySelector('.mc-builder-panel[data-builder-drop]') ?? document.querySelector('.mc-builder-panel [data-builder-drop]');
    const r = panel.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: window.__dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    panel.dispatchEvent(new DragEvent('dragenter', at));
    panel.dispatchEvent(new DragEvent('dragover', at));
    panel.dispatchEvent(new DragEvent('drop', at));
    window.__dragged.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: window.__dt }));
  `);
  const added = await until(() => rows('deck_links').some((r) => r.deck_id === DECK.id && !r.hidden && `link:${r.link_id}` === dragged), 8000);
  check('…and dropping it on the builder puts it in the deck being built', added && rows('deck_links').filter((r) => r.deck_id === DECK.id && !r.hidden).length === builtBefore + 1, `${dragged} · ${builtBefore} → ${rows('deck_links').filter((r) => r.deck_id === DECK.id && !r.hidden).length}`);
  await synced();
  // Undo, so the sections after this one find the deck as it was
  await run(`$has('.mc-toast button', 'Undo')?.click()`);
  const undone = await until(() => !rows('deck_links').some((r) => r.deck_id === DECK.id && `link:${r.link_id}` === dragged), 8000);
  check('…and the toast’s Undo takes it out again', undone, `${rows('deck_links').filter((r) => r.deck_id === DECK.id && !r.hidden).length} in the deck`);
  await synced();
  // The same drag with the builder shut opens the tray, as ever
  await closeBuilder();
  await open(EVERYTHING, GRID);
  await run(`
    const card = document.querySelector('.mc-grid [data-item-key^="link:"]');
    window.__dt = new DataTransfer();
    window.__dragged = card;
    card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: window.__dt }));
  `);
  check('With the builder shut, a drag opens the drop tray', await ready(`document.querySelector('.mc-tray')`, 3000));
  await run(`window.__dragged.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: window.__dt }))`);
  await ready(`!document.querySelector('.mc-tray')`, 3000);
  // What a deck is, on its page
  await open(`/decks/${RULE.id}`, `$has('h1.mc-deck-name', ${JSON.stringify(RULE.name)})`);
  check('A deck with a rule says what it follows', await chrome.evaluate(`/Follows/.test($('.mc-deck-head')?.textContent ?? '')`), await chrome.evaluate(`$('.mc-deck-head')?.textContent`));
  await open(`/decks/${DECK.id}`, `$has('h1.mc-deck-name', ${JSON.stringify(DECK.name)})`);
  check('…and a hand-picked one says so', await chrome.evaluate(`/Hand-picked/.test($('.mc-deck-head')?.textContent ?? '')`), await chrome.evaluate(`$('.mc-deck-head')?.textContent`));
  check('A deck opened cold has “← Everything”, which goes to Everything', await chrome.evaluate(`$('.mc-deck-back')?.getAttribute('href') === '/everything' && $('.mc-deck-back').textContent.trim() === 'Everything'`), await chrome.evaluate(`$('.mc-deck-back')?.outerHTML.slice(0, 200)`));
  // Desktop: the builder's Details opens a deck, ← Everything comes back to the same Everything
  await open(BUILDER(DECK.id), `document.querySelector('.mc-builder-panel .mc-builder-details')`);
  await press(`$('.mc-builder-panel .mc-builder-details').click()`, `location.pathname === '/decks/${DECK.id}' && $has('h1.mc-deck-name', ${JSON.stringify(DECK.name)})`);
  check('The builder’s Details opens the deck’s page', await chrome.evaluate(`location.pathname === '/decks/${DECK.id}' && Boolean($has('.mc-deck-back', 'Everything'))`));
  await press(`$('.mc-deck-back').click()`, `location.pathname === '/everything'`);
  check('…and “← Everything” returns to Everything with the builder open', await ready(builderShown, 5000), await chrome.evaluate('location.href'));
  await closeBuilder();
});

/* ---------- Making and arranging ---------- */

await section('make', async () => {
  await open(BUILDER(DECK.id), `document.querySelector('.mc-builder-panel .mc-builder-pick-btn')`);
  await press(`$('.mc-builder-panel .mc-builder-pick-btn').click()`, item('New deck'));
  await action(
    'New deck',
    `${item('New deck')}.click()`,
    `$has('.mc-builder-panel .mc-builder-pick-btn', 'New deck')`,
    { server: () => rows('decks').some((d) => d.name === 'New deck'), table: 'decks' },
  );
  await press(`$('.mc-builder-panel .mc-builder-details').click()`, `$has('h1.mc-deck-name', 'New deck')`);
  await press(`$('.mc-deck-name-btn').click()`, `document.querySelector('input.mc-deck-name')`);
  await run(`$fill(document.querySelector('input.mc-deck-name'), 'mxdeck by hand')`);
  await action(
    'Rename a deck',
    `document.querySelector('input.mc-deck-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`,
    `$has('h1.mc-deck-name', 'mxdeck by hand')`,
    { server: () => rows('decks').some((d) => d.name === 'mxdeck by hand'), table: 'decks' },
  );
  await closeBuilder();
});

/** A plain letter key, with the cursor in no field. */
const letter = async (ch) => {
  await run(`document.activeElement?.blur()`);
  await chrome.key(ch, ch.toUpperCase().charCodeAt(0), ch);
};
const select = async (linkIds) => {
  for (const link of linkIds) {
    await run(`document.querySelector('[data-item-key="link:${link}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, ctrlKey: true }))`);
    await sleep(120);
  }
  await ready(`document.querySelector('.mc-selbar-count strong')?.textContent === '${linkIds.length}'`, 4000);
};
const firstLinks = (n, from = 0) => run(`return [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].slice(${from}, ${from + n}).map((el) => el.dataset.itemKey.slice(5))`);
const toastHas = (label) => chrome.evaluate(`Boolean($has('.mc-toast button', ${JSON.stringify(label)}))`);

await section('S on a search', async () => {
  await open(EVERYTHING, GRID);
  await run(`const f = $('#mc-ev-field'); f.focus(); $fill(f, 'copper')`);
  await sleep(700);
  check('S does nothing while you type in the field', await chrome.evaluate(`!document.querySelector('#mc-save-deck-name')`));
  await letter('s');
  check('S opens Save as deck', await ready(`document.querySelector('#mc-save-deck-name')`, 4000));
  check('…with the name prefilled from the search', (await chrome.evaluate(`document.querySelector('#mc-save-deck-name').value`)) === 'Copper', await chrome.evaluate(`document.querySelector('#mc-save-deck-name')?.value`));
  check('…and “Keep following this search” on', await chrome.evaluate(`document.querySelector('.mc-save-deck [role="switch"]')?.getAttribute('aria-checked') === 'true'`));
  await shot('save-as-deck-search');
  const from = api.log.length;
  await action(
    'S on a search: a deck that follows it',
    `document.querySelector('.mc-save-deck form').requestSubmit()`,
    `!document.querySelector('#mc-save-deck-name') && /^Deck “Copper” made · \\d/.test($toast().replace(/^\\s+/, ''))`,
    { server: () => rows('decks').some((d) => d.name === 'Copper' && JSON.stringify(d.query?.words) === '["copper"]'), table: 'decks' },
  );
  const made = rows('decks').find((d) => d.name === 'Copper');
  check('…nothing is copied into it (the rule finds its cards)', made && rows('deck_links').every((r) => r.deck_id !== made.id) && writesTo('deck_links', from).length === 0);
  check('…and you stay where you were, the search still on', await chrome.evaluate(`location.pathname === '/everything' && document.querySelector('#mc-ev-field').value === 'copper'`));
  check('The toast offers Open, Open tabs and Undo', (await toastHas('Open')) && (await toastHas('Open tabs')) && (await toastHas('Undo')), await chrome.evaluate('$toast()'));
  const said = Number((await chrome.evaluate('$toast()')).match(/made · ([\d,]+)/)?.[1].replace(/,/g, ''));
  await press(`[...document.querySelectorAll('.mc-toast button')].find((b) => b.textContent.trim() === 'Open').click()`, `location.pathname === '/decks/${made?.id}' && $titles().length > 0`);
  const shown = await chrome.evaluate(`document.querySelectorAll('.mc-deck-row').length`);
  check('Open goes to the deck, which shows what the toast counted', shown === said && shown > 0, `${shown} rows, toast said ${said}`);
  check('…and its header says what it follows', await chrome.evaluate(`/^Follows .*copper/.test($summary())`), await chrome.evaluate('$summary()'));

  // Undo takes the deck away again
  await open(EVERYTHING, GRID);
  await run(`const f = $('#mc-ev-field'); f.focus(); $fill(f, 'walnut')`);
  await sleep(700);
  await letter('s');
  await ready(`document.querySelector('#mc-save-deck-name')`, 4000);
  await run(`$fill(document.querySelector('#mc-save-deck-name'), 'mxdeck undone')`);
  await press(`document.querySelector('.mc-save-deck form').requestSubmit()`, `/mxdeck undone/.test($toast())`);
  await action('…and Undo takes the deck away', `$has('.mc-toast button', 'Undo').click()`, `!document.querySelector('.mc-toast:not(.is-exiting)')`, { server: () => !rows('decks').some((d) => d.name === 'mxdeck undone') });
  check('Undo: no deck left behind', !rows('decks').some((d) => d.name === 'mxdeck undone'));
});

await section('S on a selection', async () => {
  await open(EVERYTHING, GRID);
  const [a, b] = await firstLinks(2);
  await select([a, b]);
  check('Selected two cards', await chrome.evaluate(`document.querySelector('.mc-selbar-count strong')?.textContent === '2'`), await chrome.evaluate(`document.querySelector('.mc-selbar-count')?.textContent`));
  check('The selection bar: New deck, Add to deck…, Open 2, Copy, Delete', await chrome.evaluate(`['New deck', 'Add to deck', 'Open 2', 'Copy', 'Delete'].every((t) => $has('.mc-selbar button', t))`), await chrome.evaluate(`[...document.querySelectorAll('.mc-selbar button')].map((b) => b.textContent.trim()).join(' | ')`));
  await letter('s');
  check('S with a selection opens Save as deck', await ready(`document.querySelector('#mc-save-deck-name')`, 4000));
  check('…for a fixed set (nothing to follow)', await chrome.evaluate(`/A fixed set of the 2 links selected/.test(document.querySelector('.mc-save-deck').textContent)`), await chrome.evaluate(`document.querySelector('.mc-save-deck-follow')?.textContent`));
  await run(`$fill(document.querySelector('#mc-save-deck-name'), 'mxdeck picked')`);
  await shot('save-as-deck-selection');
  await action(
    'S on a selection: a hand-picked deck',
    `document.querySelector('.mc-save-deck form').requestSubmit()`,
    `!document.querySelector('#mc-save-deck-name') && /mxdeck picked” made · 2/.test($toast())`,
    {
      server: () => {
        const deck = rows('decks').find((d) => d.name === 'mxdeck picked');
        const inIt = deck && rows('deck_links').filter((r) => r.deck_id === deck.id).sort((x, y) => x.position - y.position).map((r) => r.link_id);
        return Boolean(inIt) && deck.query == null && inIt.join() === [a, b].join();
      },
      table: 'decks',
    },
  );
  const picked = rows('decks').find((d) => d.name === 'mxdeck picked');
  check('…with no rule and no home space', picked && picked.query == null && picked.space_id === null, JSON.stringify(picked?.query));
  await run(`window.__opened = []`);
  const opened = await run(`$has('.mc-toast button', 'Open tabs').click(); return window.__opened`);
  const want = [a, b].map((link) => rows('links').find((l) => l.id === link).url);
  check('Open tabs (on the toast) opens the deck’s links, in order', JSON.stringify(opened) === JSON.stringify(want), `${opened.length} opened`);
  await open(`/decks/${picked?.id}`, `$titles().length === 2`);
  check('A hand-picked deck’s header: Hand-picked · 2 cards', (await chrome.evaluate('$summary()')) === 'Hand-picked · 2 cards', await chrome.evaluate('$summary()'));
});

await section('A, the deck picker', async () => {
  await open(EVERYTHING, GRID);
  const [link] = await firstLinks(1, 4);
  await select([link]);
  await letter('a');
  check('A opens the picker', await ready(`document.querySelector('#mc-deck-picker-field')`, 4000));
  const all = await chrome.evaluate(`document.querySelectorAll('.mc-deck-pick [role="option"]').length`);
  await run(`$fill(document.querySelector('#mc-deck-picker-field'), 'morn')`);
  await sleep(150);
  const names = await chrome.evaluate(`[...document.querySelectorAll('.mc-deck-pick .mc-deck-pick-name')].map((e) => e.textContent)`);
  check('Typing filters the decks, and offers to create', all > 3 && names.length === 2 && names[0] === 'Morning tabs' && names[1] === 'Create “morn”', `${all} → ${names.join(' | ')}`);
  await shot('deck-picker');
  await action(
    'A, then Enter: added to the first match',
    `$key(document.querySelector('#mc-deck-picker-field'), 'Enter')`,
    `!document.querySelector('#mc-deck-picker-field') && /Added 1 link to “Morning tabs”/.test($toast())`,
    { server: () => rows('deck_links').some((r) => r.deck_id === id(10, 3) && r.link_id === link), table: 'deck_links' },
  );
  await action(
    '…and Undo takes it back out',
    `$has('.mc-toast button', 'Undo').click()`,
    `!document.querySelector('.mc-toast:not(.is-exiting)')`,
    { server: () => !rows('deck_links').some((r) => r.deck_id === id(10, 3) && r.link_id === link), table: 'deck_links' },
  );

  // One the deck holds already
  const held = rows('deck_links').find((r) => r.deck_id === id(10, 3)).link_id;
  await open(`${EVERYTHING}&link=${held}`, `document.querySelector('.mc-open-title')`);
  await press(`$('[aria-label="More actions"]').click()`, item('Add to deck…'));
  await press(`${item('Add to deck…')}.click()`, `document.querySelector('#mc-deck-picker-field')`);
  let from = api.log.length;
  await press(`$has('.mc-deck-pick-btn', 'Morning tabs').click()`, `/Already in “Morning tabs”/.test($toast())`);
  await sleep(600);
  check('A card the deck holds: “Already in…”, and nothing is written', (await chrome.evaluate(`/Already in “Morning tabs”/.test($toast())`)) && api.log.slice(from).every((r) => r.method === 'GET'), api.log.slice(from).map((r) => r.method).join(','));

  // Create “<what you typed>”
  await open(EVERYTHING, GRID);
  const [other] = await firstLinks(1, 5);
  await select([other]);
  await letter('a');
  await ready(`document.querySelector('#mc-deck-picker-field')`, 4000);
  await run(`$fill(document.querySelector('#mc-deck-picker-field'), 'mxdeck typed')`);
  await sleep(150);
  from = api.log.length;
  await action(
    'A, a new name, Enter: Create “…”',
    `$key(document.querySelector('#mc-deck-picker-field'), 'Enter')`,
    `!document.querySelector('#mc-deck-picker-field') && /Deck “mxdeck typed” made · 1/.test($toast())`,
    {
      server: () => {
        const deck = rows('decks').find((d) => d.name === 'mxdeck typed');
        return Boolean(deck) && rows('deck_links').some((r) => r.deck_id === deck.id && r.link_id === other);
      },
      table: 'decks',
    },
  );

  await open(`${EVERYTHING}&link=${id(1, 20)}`, `document.querySelector('.mc-open-title')`);
  await press(`$('[aria-label="More actions"]').click()`, item('Add to deck…'));
  await press(`${item('Add to deck…')}.click()`, `document.querySelector('.mc-deck-pick-btn')`);
  await action(
    'Add to deck… from an open card',
    `$has('.mc-deck-pick-btn', ${JSON.stringify(DECK.name)}).click()`,
    `/Reading this week/.test($toast())`,
    { server: () => rows('deck_links').some((r) => r.deck_id === DECK.id && r.link_id === id(1, 20)), table: 'deck_links' },
  );
  const added = rows('deck_links').find((r) => r.deck_id === DECK.id && r.link_id === id(1, 20));
  check('…at the end of the deck', added?.position === 6, added?.position);
  check('…and the open card names its deck', await ready(`$has('.mc-open-sheet a, dialog[open] a', ${JSON.stringify(DECK.name)})`, 3000));
});

/* ---------- A deck with a rule ---------- */

await section('rule deck', async () => {
  const RULE_ROWS = `document.querySelectorAll('.mc-deck-row').length`;
  await open(`/decks/${RULE.id}`, `${RULE_ROWS} === 20`);
  check('Header: Follows … · 1 added · 1 hidden', (await chrome.evaluate('$summary()')) === `Follows ${RULE.site} · 1 added · 1 hidden`, await chrome.evaluate('$summary()'));
  check('The hidden card isn’t among its rows', !(await chrome.evaluate('$titles()')).includes(rows('links').find((l) => l.id === RULE.hidden).title));
  await shot('rule-deck');

  // Hide a match
  const match = await run(`const b = [...document.querySelectorAll('.mc-deck-remove')].find((x) => x.getAttribute('aria-label').startsWith('Hide')); return b.closest('.mc-deck-row').querySelector('.mc-deck-title').textContent`);
  const matchId = rows('links').find((l) => l.title === match).id;
  const HIDE = `[...document.querySelectorAll('.mc-deck-row')].find((r) => r.querySelector('.mc-deck-title').textContent === ${JSON.stringify(match)}).querySelector('.mc-deck-remove')`;
  await action(
    'Hide a match',
    `${HIDE}.click()`,
    `!$titles().includes(${JSON.stringify(match)}) && /· 2 hidden$/.test($summary())`,
    { server: () => ruleRows().some((r) => r.link_id === matchId && r.hidden === true), table: 'deck_links' },
  );
  check('…the card itself stays in Everything', rows('links').some((l) => l.id === matchId));
  await action(
    '…and Undo',
    `$has('.mc-toast button', 'Undo').click()`,
    `$titles().includes(${JSON.stringify(match)}) && /· 1 hidden$/.test($summary())`,
    { server: () => !ruleRows().some((r) => r.link_id === matchId && r.hidden === true), table: 'deck_links' },
  );

  // Put the hidden one back
  const hiddenTitle = rows('links').find((l) => l.id === RULE.hidden).title;
  await press(`$has('.mc-deck-hidden button', 'hidden').click()`, `document.querySelector('.mc-deck-hidden-row')`);
  check('“1 hidden · Show” lists what was hidden', await chrome.evaluate(`document.querySelector('.mc-deck-hidden-row .mc-deck-title')?.textContent === ${JSON.stringify(hiddenTitle)}`));
  await action(
    'Put a hidden card back',
    `document.querySelector('.mc-deck-hidden-row button').click()`,
    `$titles().includes(${JSON.stringify(hiddenTitle)}) && $summary() === 'Follows ${RULE.site} · 1 added'`,
    { server: () => !ruleRows().some((r) => r.link_id === RULE.hidden && r.hidden === true), table: 'deck_links' },
  );
  await action(
    '…and Undo hides it again',
    `$has('.mc-toast button', 'Undo').click()`,
    `!$titles().includes(${JSON.stringify(hiddenTitle)}) && /· 1 hidden$/.test($summary())`,
    { server: () => ruleRows().some((r) => r.link_id === RULE.hidden && r.hidden === true), table: 'deck_links' },
  );

  // Take out the one added by hand
  const addedTitle = rows('links').find((l) => l.id === RULE.added).title;
  const TAKE = `[...document.querySelectorAll('.mc-deck-row')].find((r) => r.querySelector('.mc-deck-title').textContent === ${JSON.stringify(addedTitle)}).querySelector('.mc-deck-remove')`;
  check('A card added by hand offers “Take out”, a match “Hide”', await chrome.evaluate(`${TAKE}.getAttribute('aria-label').startsWith('Take') && ${HIDE}.getAttribute('aria-label').startsWith('Hide')`));
  await action(
    'Take out a card added by hand',
    `${TAKE}.click()`,
    `!$titles().includes(${JSON.stringify(addedTitle)}) && $summary() === 'Follows ${RULE.site} · 1 hidden'`,
    { server: () => !ruleRows().some((r) => r.link_id === RULE.added), table: 'deck_links' },
  );
  await action(
    '…and Undo',
    `$has('.mc-toast button', 'Undo').click()`,
    `$titles().includes(${JSON.stringify(addedTitle)}) && $summary() === 'Follows ${RULE.site} · 1 added · 1 hidden'`,
    { server: () => ruleRows().some((r) => r.link_id === RULE.added && !r.hidden), table: 'deck_links' },
  );

  // Freeze
  const order = await chrome.evaluate('$titles()');
  await press(`$('[aria-label="Deck actions"]').click()`, item('Freeze as a fixed set of 20'));
  check('Freeze says what it does', await chrome.evaluate(`/Freeze keeps these cards and stops following the search/.test(document.querySelector('[role="menu"]').textContent)`));
  await action(
    'Freeze',
    `${item('Freeze as a fixed set of 20')}.click()`,
    `$summary() === 'Hand-picked · 20 cards' && $titles().length === 20`,
    {
      server: () => {
        const deck = rows('decks').find((d) => d.id === RULE.id);
        const kept = ruleRows().filter((r) => !r.hidden).sort((x, y) => x.position - y.position).map((r) => rows('links').find((l) => l.id === r.link_id).title);
        return deck.query == null && JSON.stringify(kept) === JSON.stringify(order);
      },
      table: 'decks',
    },
  );
  check('Freeze keeps the same cards in the same order', JSON.stringify(await chrome.evaluate('$titles()')) === JSON.stringify(order));
  await action(
    '…and Undo follows the search again',
    `$has('.mc-toast button', 'Undo').click()`,
    `$summary() === 'Follows ${RULE.site} · 1 added · 1 hidden' && $titles().length === 20`,
    { server: () => JSON.stringify(rows('decks').find((d) => d.id === RULE.id).query?.sites) === JSON.stringify([RULE.site]), table: 'decks' },
  );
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
  const made = rows('decks').find((d) => d.name === 'mxdeck by hand');
  await open(`/decks/${made?.id}`, `$has('h1.mc-deck-name', 'mxdeck by hand')`);
  await press(`$('[aria-label="Deck actions"]').click()`, item('Delete deck'));
  await action('Delete a deck', `${item('Delete deck')}.click()`, `!$has('h1.mc-deck-name', 'mxdeck by hand') && document.querySelector('.mc-deck-none .mc-deck-back')`);
  await action('…and Undo', `$has('.mc-toast button', 'Undo').click()`, `$has('h1.mc-deck-name', 'mxdeck by hand')`);
  check('Delete and Undo: nothing deleted', rows('decks').some((d) => d.name === 'mxdeck by hand'));
  await press(`$('[aria-label="Deck actions"]').click()`, item('Delete deck'));
  await press(`${item('Delete deck')}.click()`);
  check('Delete a deck: goes for good after the Undo time', await until(() => !rows('decks').some((d) => d.name === 'mxdeck by hand'), 12000));
});

/* ---------- ⌘K ---------- */

await section('goto', async () => {
  await open(EVERYTHING, GRID);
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

/* ---------- Back to top on a deck's page ---------- */

await section('top', async () => {
  // A long deck: every link from ten made-up sites (about 200 cards)
  const LONG = { id: id(10, 70), name: 'mx long deck' };
  const user = rows('decks')[0].user_id;
  const at = new Date().toISOString();
  rows('decks').push({ id: LONG.id, user_id: user, name: LONG.name, space_id: null, kind: 'smart', query: { sites: Array.from({ length: 10 }, (_, i) => `site${i}.example.com`) }, color: null, layout: {}, position: 70, last_opened_at: null, created_at: at, updated_at: at });
  const SCROLLER = `document.querySelector('.mc-shell-main')`;
  const button = () =>
    chrome.evaluate(`(() => {
      const el = document.querySelector('.mc-back-top');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const hits = [...document.querySelectorAll('.mc-phone-plus, .mc-selbar, .mc-top')].filter((o) => {
        const s = getComputedStyle(o);
        const b = o.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && b.width && b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom;
      }).map((o) => o.className.split(' ')[0]);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { shown: el.classList.contains('is-shown'), visible: getComputedStyle(el).visibility === 'visible', inert: el.inert, w: Math.round(r.width), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), onTop: Boolean(top?.closest('.mc-back-top')), hits };
    })()`);
  const say = (b) => (b ? `shown ${b.shown} visible ${b.visible} ${b.w}px right ${b.right} bottom ${b.bottom} onTop ${b.onTop} hits [${b.hits}]` : 'no button');
  const longDeck = `$has('h1.mc-deck-name', ${JSON.stringify(LONG.name)}) && document.querySelectorAll('.mc-deck [data-item-key]').length > 40`;

  await open(`/decks/${LONG.id}`, longDeck);
  let b = await button();
  check('A deck’s page: Back to top is hidden at the top', b && !b.shown && !b.visible && b.inert, say(b));
  await run(`${SCROLLER}.scrollTop = 1500`);
  await sleep(250);
  b = await button();
  check('…shows a screen down, bottom right, nothing over it', b?.shown && b.visible && b.onTop && b.hits.length === 0 && b.w >= 40, say(b));
  await run(`document.querySelector('.mc-back-top').click()`);
  const up = await until(() => chrome.evaluate(`${SCROLLER}.scrollTop === 0`), 4000);
  check('…and takes the deck back to the top, focus on its name', up && (await chrome.evaluate(`document.activeElement?.matches('h1.mc-deck-name')`)), await chrome.evaluate(`document.activeElement?.outerHTML.slice(0, 80)`));

  await phone(true);
  await open(`/decks/${LONG.id}`, longDeck);
  await run(`${SCROLLER}.scrollTop = 1500`);
  await sleep(250);
  b = await button();
  check('Phone: on a deck’s page it sits above the +, 44px, nothing over it', b?.shown && b.visible && b.onTop && b.hits.length === 0 && b.w >= 44, say(b));
  await shot('back-to-top-deck-phone');
  await phone(false);
  rows('decks').splice(rows('decks').findIndex((d) => d.id === LONG.id), 1);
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
