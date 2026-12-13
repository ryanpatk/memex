#!/usr/bin/env node
/* eslint-env node */
/*
 * Link content (cards that say what was saved; docs/link-content.md), end
 * to end in the production bundle against the stand-in Supabase and scraper
 * (scripts/lib/fake-supabase.mjs with `posts: true`), like
 * check-everything.mjs:
 *
 *   - cards: a post's words lead in Cozy, Compact, Dense (the List) and the
 *     Timeline, on a phone and a desktop; an author's avatar is never the
 *     picture, on a new row or one saved before link content; a post with
 *     no picture is a text card on the normal surface with its label strip;
 *     a post's own photo and the post it quotes show; a page shows the first
 *     of its text; fetched text with <script> and HTML in it is plain text
 *   - sheet: the open card shows the whole text, the author and where the
 *     text came from; an address in it is tappable and never opened for you
 *   - search: a word only in an excerpt finds the card (the bar and ⌘K);
 *     from:@handle stacks a chip and filters the count, for old rows too;
 *     the Posts chip (type:post) filters the count, and a post is still a
 *     link; the address alone brings both back
 *   - save: a saved link is on screen within 50ms on a slow network; its
 *     words arrive later in one quiet change, with no layout shift and no
 *     list read again; the save carries `pending`, the change `done`
 *
 *   node scripts/check-link-content.mjs     (about a minute)
 *   NO_BUILD=<dir> …   reuse a build
 *   BUDGET=250 …       a slower machine (CI)
 *   ONLY=cards,sheet,search,save   some of it
 *
 * Local only: no account, no real data, no network (the one outside host a
 * card could ask, the avatars', is blocked). Exits 1 on any failure.
 * CHROME=<path> overrides the browser; SHOTS=<dir> saves screenshots.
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

const built = process.env.NO_BUILD ?? mkdtempSync(join(tmpdir(), 'memex-build-'));
if (!process.env.NO_BUILD) buildApp(built);
const api = await startFakeSupabase({ port: API_PORT, image: readFileSync(join(here, 'fixture-images/photo-0.75.jpg')), scrape: 600, posts: true });
const app = await serveApp(built);
const chrome = await startChrome(api);
// The avatars' host is made up here and never asked: an avatar falls back to the author's initial
await chrome.send('Network.setBlockedURLs', { urls: ['*pbs.twimg.com*', '*twimg.com*'] });
await chrome.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    window.$ = (sel) => document.querySelector(sel);
    window.$card = (id) => [...document.querySelectorAll('[data-item-key="link:' + id + '"]')].find((el) => !el.closest('dialog'));
    window.$count = () => { const el = [...document.querySelectorAll('.mc-ev-count strong, .mc-ev-count-inline strong')].find((e) => e.getBoundingClientRect().width > 0); return el ? Number(el.textContent.replace(/\\D/g, '')) : null; };
    window.$chips = () => [...document.querySelectorAll('.mc-ev-chip')].map((el) => el.dataset.chip);
    window.$param = (name) => new URLSearchParams(location.search).get(name);
    // An avatar shown where a picture goes: a card's picture, a row's thumbnail, the open card's picture
    window.$avatarPictures = () => document.querySelectorAll('img.mc-card-pic[src*="profile_images"], .memex-row-thumb img[src*="profile_images"], img.mc-open-pic[src*="profile_images"], .jr-gallery img[src*="profile_images"], .memex-table-leading img[src*="profile_images"]').length;
    window.__shift = 0;
    try { new PerformanceObserver((list) => list.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__shift += e.value; })).observe({ type: 'layout-shift', buffered: true }); } catch {}
  `,
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) console.error(`FAIL  ${name}  (${detail})`);
};
const shot = async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), await chrome.shot()); };
const run = (code) => chrome.evaluate(`(() => { ${code} })()`);
const get = (expression) => chrome.evaluate(expression);
const ready = (expression, ms = 8000) => chrome.waitFor(expression, ms);
const MOD = process.platform === 'darwin' ? 4 : 2;
const id = (n) => `00000014-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [TEXT, OLD, PHOTO, QUOTE, HOSTILE, PAGE] = [1, 2, 3, 4, 5, 6].map(id);
const rows = api.rows;

const screen = async (width, height = 844) => {
  await chrome.send('Emulation.setDeviceMetricsOverride', width < 700 ? { width, height, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false });
  // A phone is touched: a finger's 44px targets (pointer: coarse)
  await chrome.send('Emulation.setTouchEmulationEnabled', { enabled: width < 700 });
  await chrome.send('Emulation.setEmitTouchEventsForMouse', { enabled: width < 700, configuration: width < 700 ? 'mobile' : 'desktop' });
};
const LOADED = `document.querySelector('.mc-ev-page') && (document.querySelectorAll('[data-item-key]').length > 2)`;
const open = async (path, there = LOADED) => {
  await chrome.throttle(0, 0);
  await chrome.go(app.url + path);
  await sleep(300);
  await ready(there, 30000);
  await sleep(1200);
};
/** The device's density (utils/density.ts), then the page again. */
const density = async (value, path) => {
  await run(`localStorage.setItem('memex.density', ${JSON.stringify(value)})`);
  await open(path);
};
const FIELD = `document.querySelector('#mc-ev-field')`;
const type = async (text) => {
  await run(`${FIELD}.focus()`);
  for (const ch of text) await chrome.key(ch, /[a-z0-9 ]/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : 0, ch);
  await sleep(120);
};
const count = () => get('$count()');
const chips = () => get('$chips()');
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
/** A fresh page: no words in the bar, no chips. */
const clearBar = () => open('/everything?view=grid');
const isListFetch = ({ method, path, query }) =>
  method === 'HEAD' ||
  (method === 'GET' && /\/(tasks|self_messages|profiles|links|notes|profile_links|profile_notes|profile_tasks|decks|deck_links)$/.test(path) && !/=eq\.|limit=1(&|$)/.test(query));
const text = (key, sel = '') => get(`($card(${JSON.stringify(key)})${sel ? `?.querySelector(${JSON.stringify(sel)})` : ''})?.textContent ?? null`);
const has = (key, sel) => get(`Boolean($card(${JSON.stringify(key)})?.querySelector(${JSON.stringify(sel)}))`);

const only = process.env.ONLY?.split(',');
const section = async (name, steps) => {
  if (only && !only.includes(name)) return;
  try {
    await steps();
  } catch (error) {
    check(`${name}: could be gone through`, false, error.message.slice(0, 300));
  }
};

/* ---------- Cards lead with the text ---------- */

await section('cards', async () => {
  for (const [device, width] of [['Phone', 390], ['Desktop', 1440]]) {
    await screen(width);
    await open('/everything?view=grid');
    for (const mode of ['cozy', 'compact']) {
      const where = `${device}, ${mode === 'cozy' ? 'Cozy' : 'Compact'}`;
      await density(mode, '/everything?view=grid');
      await ready(`$card('${TEXT}')`);
      check(`${where}: a post shows its words`, (await text(TEXT, '.mc-post-text'))?.includes('three thin coats'), await text(TEXT));
      check(`${where}: …under its author line (name, @handle, date)`, /Lee Sample/.test((await text(TEXT, '.mc-post-by')) ?? '') && (await has(TEXT, '.mc-post-by time')) && (device === 'Phone' && mode === 'compact' ? true : /@lee_sample/.test((await text(TEXT, '.mc-post-by')) ?? '')), await text(TEXT, '.mc-post-by'));
      check(`${where}: …with a round avatar that falls back to an initial`, await get(`(() => { const a = $card('${TEXT}')?.querySelector('.mc-avatar'); if (!a) return false; const r = a.getBoundingClientRect(); return Math.abs(r.width - r.height) < 0.5 && r.width >= 16 && (a.querySelector('img') || a.textContent.trim() === 'L'); })()`));
      check(`${where}: a post with no picture is a text card on the normal surface, with its label strip`, (await has(TEXT, '.mc-lb')) && !(await has(TEXT, '.mc-card-pic')) && (await get(`(() => { const c = $card('${TEXT}'); const page = $card('${PAGE}'); return c.classList.contains('is-post') && getComputedStyle(c).backgroundColor === getComputedStyle(page).backgroundColor; })()`)));
      check(`${where}: no colour edge down a side or band along the top`, await get(`(() => { const s = getComputedStyle($card('${TEXT}')); return ['borderLeftWidth', 'borderTopWidth', 'borderRightWidth'].every((k) => parseFloat(s[k]) === 0); })()`));
      check(`${where}: an avatar is never the picture`, (await get('$avatarPictures()')) === 0, `${await get('$avatarPictures()')} found`);
      check(`${where}: a row saved before link content shows its decoded words, and its avatar beside the author`, (await text(OLD, '.mc-post-text'))?.includes("An older save whose words sat in the description & don't show raw entities.") && !(await text(OLD, '.mc-post-text'))?.includes('&#x27;') && !(await has(OLD, '.mc-card-pic')) && (await has(OLD, '.mc-post-by .mc-avatar')) && /@old_sample/.test((await text(OLD, '.mc-post-by')) ?? ''), await text(OLD));
      check(`${where}: a post's own photo is its picture`, await get(`Boolean($card('${PHOTO}')?.querySelector('img.mc-card-pic[src*="/photo?n=post3"]'))`));
      check(`${where}: the quoted post is a framed block`, /Quoted/.test((await text(QUOTE, '.mc-post-quote')) ?? '') && /@dana_example/.test((await text(QUOTE, '.mc-post-quote')) ?? '') && (await get(`(() => { const s = getComputedStyle($card('${QUOTE}').querySelector('.mc-post-quote')); return [s.borderLeftWidth, s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth].every((w) => w === s.borderLeftWidth) && parseFloat(s.borderLeftWidth) > 0; })()`)), await text(QUOTE, '.mc-post-quote'));
      check(`${where}: fetched <script> and HTML are plain text`, (await text(HOSTILE, '.mc-post-text'))?.includes('<script>window.__pwned = 1</script>') && !(await has(HOSTILE, '.mc-post-text script, .mc-post-text b, .mc-post-text img')) && (await get('window.__pwned')) === undefined, await text(HOSTILE, '.mc-post-text'));
      check(`${where}: a page shows the first of its text under the title`, (await text(PAGE, '.mc-card-says'))?.includes('smallest possible amount') && (await text(PAGE, '.mc-card-title'))?.includes('Calm tools'), await text(PAGE));
      check(`${where}: no card is wider than its column`, await get(`[...document.querySelectorAll('.mc-grid [data-item-key]')].every((el) => el.scrollWidth <= el.clientWidth + 1)`));
      await shot(`cards-${device.toLowerCase()}-${mode}`);
    }

    // Dense is the List: one row a card
    await density('dense', '/everything?view=list');
    const row = `document.querySelector('.memex-row[data-item-key="link:${TEXT}"]')`;
    await ready(row);
    check(`${device}, Dense: a post is one row: the X mark, @handle, the words, the date`, await get(`(() => { const r = ${row}; return r.classList.contains('is-post') && Boolean(r.querySelector('.memex-row-leading .mc-xmark')) && r.querySelector('.memex-row-by').textContent === '@lee_sample' && r.querySelector('.memex-row-title').textContent.startsWith('Limewash wants') && r.querySelector('.memex-row-date').textContent.length > 0; })()`), await get(`${row}?.textContent`));
    const rowHeight = await get(`${row}.getBoundingClientRect().height`);
    check(`${device}, Dense: …${device === 'Phone' ? '44px for a finger' : '34px for a mouse'}, on one line`, device === 'Phone' ? rowHeight >= 44 && rowHeight <= 48 : rowHeight >= 34 && rowHeight <= 38, `${rowHeight}px`);
    check(`${device}, Dense: an avatar is never the thumbnail`, (await get('$avatarPictures()')) === 0);
    await shot(`cards-${device.toLowerCase()}-dense`);

    // The Timeline: like a message
    await density('compact', `/everything?view=timeline&from=lee_sample`);
    const entry = `document.querySelector('.jr-feed [data-item-key="link:${TEXT}"]')`;
    check(`${device}, Timeline: a post reads like a message (author line, its words)`, (await ready(entry, 8000)) && (await get(`${entry}.querySelector('.mc-post-text')?.textContent.includes('three thin coats') && Boolean(${entry}.querySelector('.mc-post-by'))`)), await get(`${entry}?.textContent`));
    check(`${device}, Timeline: …with the post it quotes framed`, await get(`Boolean(document.querySelector('.jr-feed [data-item-key="link:${QUOTE}"] .mc-post-quote'))`));
    await open('/everything?view=timeline&from=old_sample');
    check(`${device}, Timeline: an avatar is never the picture, and old entities decode cleanly`, (await ready(`document.querySelector('.jr-feed [data-item-key="link:${OLD}"] .mc-post-text')`, 8000)) && (await get(`document.querySelector('.jr-feed [data-item-key="link:${OLD}"] .mc-post-text')?.textContent.includes("don't show raw entities.")`)) && (await get('$avatarPictures()')) === 0);
    await shot(`cards-${device.toLowerCase()}-timeline`);
  }
  await run(`localStorage.removeItem('memex.density')`);
});

/* ---------- The open card ---------- */

await section('sheet', async () => {
  for (const [device, width] of [['Phone', 390], ['Desktop', 1440]]) {
    await screen(width);
    const sheet = `document.querySelector('dialog.mc-open-card[open]')`;
    await open(`/everything?view=grid&link=${TEXT}`, `${LOADED} && ${sheet}`);
    check(`${device}: the open card shows the post's whole text`, (await get(`${sheet}.querySelector('.mc-open-text')?.textContent`))?.endsWith('only in these words.'), await get(`${sheet}.querySelector('.mc-open-text')?.textContent`));
    check(`${device}: …its author`, await get(`/Lee Sample/.test(${sheet}.querySelector('.mc-open-by')?.textContent) && /@lee_sample/.test(${sheet}.querySelector('.mc-open-by')?.textContent)`), await get(`${sheet}.querySelector('.mc-open-by')?.textContent`));
    check(`${device}: …and where the text came from`, (await get(`${sheet}.querySelector('.mc-open-source')?.textContent`)) === 'Text from fxtwitter', await get(`${sheet}.querySelector('.mc-open-source')?.textContent`));
    check(`${device}: …inside the screen, Open in reach`, await get(`(() => { const d = ${sheet}.getBoundingClientRect(); const b = ${sheet}.querySelector('.mc-open-actions .mc-btn').getBoundingClientRect(); return d.left >= 0 && d.right <= innerWidth + 1 && b.bottom <= innerHeight && b.height >= 44; })()`));
    await shot(`sheet-${device.toLowerCase()}-post`);

    await open(`/everything?view=grid&link=${HOSTILE}`, `${LOADED} && ${sheet}`);
    const at = await get('location.href');
    check(`${device}: fetched <script> and HTML are plain text in the open card`, (await get(`${sheet}.querySelector('.mc-open-text').textContent.includes('<script>window.__pwned = 1</script>') && !${sheet}.querySelector('.mc-open-text script, .mc-open-text b, .mc-open-text img')`)) && (await get('window.__pwned')) === undefined);
    check(`${device}: an address in the text is tappable, in a new tab, and never opened for you`, (await get(`(() => { const a = ${sheet}.querySelector('.mc-open-text a'); return a && a.href === 'https://example.com/a-link' && a.target === '_blank' && /noopener/.test(a.rel) && ${sheet}.querySelectorAll('.mc-open-text a').length === 1; })()`)) && (await get('location.href')) === at, await get(`${sheet}.querySelector('.mc-open-text a')?.outerHTML`));

    await open(`/everything?view=grid&link=${PAGE}`, `${LOADED} && ${sheet}`);
    check(`${device}: a page's open card shows its text and “Text from the page”`, (await get(`${sheet}.querySelector('.mc-open-text')?.textContent.includes('smallest possible amount')`)) && (await get(`${sheet}.querySelector('.mc-open-source')?.textContent`)) === 'Text from the page', await get(`${sheet}.querySelector('.mc-open-source')?.textContent`));
    await shot(`sheet-${device.toLowerCase()}-page`);

    await open(`/everything?view=grid&link=${OLD}`, `${LOADED} && ${sheet}`);
    check(`${device}: an old row's open card shows its decoded words, and no avatar as the picture`, (await get(`${sheet}.querySelector('.mc-open-text')?.textContent.includes("An older save whose words sat in the description & don't show raw entities.")`)) && (await get('$avatarPictures()')) === 0 && !(await get(`Boolean(${sheet}.querySelector('.mc-open-source'))`)));
    await chrome.escape();
    await sleep(300);
  }
});

/* ---------- Search, from:@handle, Posts ---------- */

await section('search', async () => {
  for (const [device, width] of [['Phone', 390], ['Desktop', 1440]]) {
    await screen(width);
    await open('/everything?view=grid');
    const total = await settled();
    const posts = rows('links').filter((l) => /^https:\/\/(x|twitter)\.com\/[^/]+\/status\//.test(l.url)).length;

    await type('zanzibarine');
    const one = await settled();
    check(`${device}: a word only in an excerpt finds the card`, one === 1 && (await ready(`$card('${TEXT}')`, 3000)), `${one} of ${total}`);
    await clearBar();
    await type('quokkaphone');
    const page = await settled();
    check(`${device}: …a page's too`, page === 1 && (await ready(`$card('${PAGE}')`, 3000)), `${page}`);
    await shot(`search-${device.toLowerCase()}-excerpt`);
    await clearBar();

    await type('from:@lee_sample ');
    await sleep(300);
    const from = await settled();
    check(`${device}: from:@handle stacks a chip and filters the count`, (await chips()).includes('author:lee_sample') && from === 2 && (await get(`$param('from')`)) === 'lee_sample' && (await get(`${FIELD}.value`)) === '', `${(await chips()).join(', ')} · ${from} · ${await get('location.search')}`);
    check(`${device}: …the chip says From @lee_sample`, await get(`[...document.querySelectorAll('.mc-ev-chip-label')].some((el) => el.textContent === 'From @lee_sample')`), await get(`[...document.querySelectorAll('.mc-ev-chip-label')].map((el) => el.textContent).join(' · ')`));
    check(`${device}: …and nothing was saved`, !(await get(`Boolean(document.querySelector('dialog[open]'))`)));
    await shot(`search-${device.toLowerCase()}-from`);
    await clearBar();
    await type('from:OLD_SAMPLE ');
    await sleep(300);
    const old = await settled();
    check(`${device}: from: finds an older row by the handle in its address, whatever the case`, old === 1 && (await ready(`$card('${OLD}')`, 3000)), `${old}`);
    await clearBar();

    await run(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('All types')).click()`);
    await ready(`document.querySelector('[role="menu"]')`);
    const entries = await get(`[...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((b) => b.textContent.trim())`);
    check(`${device}: Posts sits beside Links and Notes in the type menu`, entries.indexOf('Posts') === entries.indexOf('Links') + 1 && entries.indexOf('Notes') === entries.indexOf('Posts') + 1, entries.join(' · '));
    await run(`[...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].find((b) => b.textContent.trim().startsWith('Posts')).click()`);
    await sleep(300);
    if (await get(`Boolean(document.querySelector('[role="menu"]'))`)) await chrome.escape();
    await sleep(200);
    const shown = await settled();
    check(`${device}: the Posts chip: type=post in the address, only posts counted`, (await get(`$param('type')`)) === 'post' && shown === posts && (await chips()).includes('kind:post'), `${await get('location.search')} · ${shown} of ${posts}`);
    check(`${device}: …and every card is a post`, await get(`[...document.querySelectorAll('.mc-grid [data-item-key]')].every((el) => el.classList.contains('is-post'))`));
    await shot(`search-${device.toLowerCase()}-posts`);
    await clearBar();
    await type('type:link');
    const links = await settled();
    check(`${device}: a post is still a link (type:link counts it)`, links === rows('links').length, `${links} of ${rows('links').length}`);
    await clearBar();

    await open('/everything?view=grid&from=lee_sample&type=post');
    check(`${device}: the address alone brings both chips and the cards back`, JSON.stringify((await chips()).sort()) === JSON.stringify(['author:lee_sample', 'kind:post']) && (await settled()) === 2, `${(await chips()).join(', ')} · ${await count()}`);
    check(`${device}: the chips fit the screen`, await get(`document.documentElement.scrollWidth <= innerWidth + 1`), await get('document.documentElement.scrollWidth'));
    await shot(`search-${device.toLowerCase()}-chips`);
  }

  // ⌘K shares the matcher
  await screen(1440);
  await open('/everything?view=grid');
  await run(`document.activeElement?.blur()`);
  await chrome.key('k', 75, '', MOD);
  await ready(`document.querySelector('dialog.mc-goto[open] input')`);
  await chrome.paste('zanzibarine');
  check('⌘K finds a post by a word only in its text, and names it by its words', await ready(`[...document.querySelectorAll('.mc-goto-row')].some((r) => r.textContent.includes('Limewash wants three thin coats') && r.textContent.includes('@lee_sample'))`, 4000), await get(`[...document.querySelectorAll('.mc-goto-row')].map((r) => r.textContent).join(' | ')`));
  await chrome.escape();
  await sleep(300);
});

/* ---------- Saving: at once, the words later, nothing moves ---------- */

await section('save', async () => {
  let n = 0;
  for (const [device, width, mode] of [['Phone', 390, 'cozy'], ['Phone', 390, 'compact'], ['Desktop', 1440, 'cozy'], ['Desktop', 1440, 'compact']]) {
    const where = `${device}, ${mode === 'cozy' ? 'Cozy' : 'Compact'}`;
    await screen(width);
    await open('/everything?view=grid');
    await density(mode, '/everything?view=grid');
    for (const kind of ['post', 'page']) {
      n += 1;
      const url = kind === 'post' ? `https://x.com/save_sample/status/18700000000000000${String(n).padStart(2, '0')}` : `https://pages.example.com/a-saved-page-${n}`;
      await chrome.throttle(400, 400);
      await run(`${FIELD}.focus()`);
      await chrome.paste(url);
      await sleep(150);
      await chrome.enter();
      await ready(`document.querySelector('dialog[open] #mc-capture-text')`, 4000);
      await sleep(350);
      const from = api.log.length;
      // From the key to the first frame that shows the card
      await run(`
        const had = new Set([...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].map((el) => el.dataset.itemKey));
        window.__save = null;
        let start = null;
        addEventListener('keydown', (e) => { if (e.key === 'Enter' && start === null) start = e.timeStamp; }, { capture: true, once: true });
        const look = () => {
          const card = [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].find((el) => !had.has(el.dataset.itemKey));
          if (card && start !== null) window.__save = { key: card.dataset.itemKey, ms: performance.now() - start };
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      `);
      await chrome.enter();
      const shown = await ready('window.__save', 8000);
      const saved = (await get('window.__save')) ?? {};
      const card = `document.querySelector('.mc-grid [data-item-key="${saved.key}"]')`;
      check(`${where}: a saved ${kind} is on screen in under ${BUDGET_MS}ms on a slow network`, shown && saved.ms < BUDGET_MS, `${Math.round(saved.ms)} ms`);
      check(`${where}: …waiting for its words, at the size it will keep`, await get(`${card}?.classList.contains('is-held') && Boolean(${card}.querySelector(${kind === 'post' ? `'.mc-post-text.is-waiting'` : `'.mc-card-says'`}))`), await get(`${card}?.className`));
      if (kind === 'post') check(`${where}: …already saying who wrote it (from the address)`, /@save_sample/.test((await get(`${card}?.querySelector('.mc-post-by')?.textContent`)) ?? ''));
      // Past the half second a browser forgives after a key: anything that moves from here on counts
      await sleep(560);
      const boxes = `JSON.stringify([...document.querySelectorAll('.mc-grid [data-item-key]')].slice(0, 12).map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.itemKey, Math.round(r.left), Math.round(r.top), Math.round(r.height)]; }))`;
      await run('window.__shift = 0');
      const was = await get(boxes);
      const arrived = await ready(kind === 'post' ? `${card}?.querySelector('.mc-post-text')?.textContent.includes('Scraped post')` : `${card}?.querySelector('.mc-card-says')?.textContent.includes('Scraped words')`, 12000);
      await sleep(600);
      check(`${where}: its words arrive a moment later`, arrived, await get(`${card}?.textContent`));
      const shift = await get('window.__shift');
      check(`${where}: …and nothing moves (layout shift ${shift.toFixed(4)}, every card where it was)`, shift <= 0.005 && (await get(boxes)) === was, `${shift} · ${was === (await get(boxes)) ? 'same boxes' : 'boxes moved'}`);
      if (kind === 'post') check(`${where}: …the author's avatar beside the name, never as the picture`, (await get(`Boolean(${card}.querySelector('.mc-post-by .mc-avatar')) && !${card}.querySelector('.mc-card-pic')`)) && (await get('$avatarPictures()')) === 0);
      await shot(`save-${device.toLowerCase()}-${mode}-${kind}`);

      await chrome.throttle(0, 0);
      await ready(`Object.keys(localStorage).filter((k) => k.startsWith('memex.change:')).length === 0`, 20000);
      await sleep(800);
      const since = api.log.slice(from);
      const refetched = since.filter(isListFetch);
      check(`${where}: no list or count is read again`, refetched.length === 0, refetched.map((r) => `${r.method} ${r.path}${r.query}`).join(', '));
      const made = since.filter((r) => r.method === 'POST' && r.path.endsWith('/links'));
      const changed = since.filter((r) => r.method === 'PATCH' && r.path.endsWith('/links'));
      const row = rows('links').find((l) => l.url === url);
      check(`${where}: the save carries “pending”; one quiet change stores the words as “done”`, made.length === 1 && (Array.isArray(made[0].body) ? made[0].body[0] : made[0].body).content_status === 'pending' && changed.length === 1 && changed[0].body.content_status === 'done' && !('updated_at' in changed[0].body) && row?.content_status === 'done' && row.excerpt?.startsWith('Scraped') && row.content_meta?.attempts === 1, `${made.length} POST, ${changed.length} PATCH · ${row?.content_status} · ${JSON.stringify(Object.keys(changed[0]?.body ?? {}))}`);
      if (kind === 'post') check(`${where}: …the avatar is in content_meta, not the preview image, and the post's words aren't your description`, row?.content_meta?.author?.avatar?.includes('profile_images') && !row.preview_image_url && !row.description, `${row?.preview_image_url} · ${row?.description}`);
    }
  }
  await run(`localStorage.removeItem('memex.density')`);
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
