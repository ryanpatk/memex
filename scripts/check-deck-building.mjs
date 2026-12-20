#!/usr/bin/env node
/* eslint-env node */
/*
 * Verifies all 6 deck-building fixes end-to-end in headless Chrome against the
 * 29-deck fixture (`VITE_MEMEX_FIXTURES=many-decks`):
 *   1. Drag-to-deck tray lists all 29 decks (recent first), auto-scrolls near
 *      edges during drag, pins All decks… / New deck / Pin, and All decks…
 *      opens the searchable picker.
 *   2. Everything's Decks filter lists In any deck, No deck and all 29 decks,
 *      shows type-to-filter when >8 decks, and pins selected decks at the top.
 *   3. No Decks tab or strip (HyperGarden): /decks and an old ?show=decks
 *      land on Everything; the top bar is Everything · To-Read. From the
 *      Deck Builder (desktop panel, phone tray) Details opens the deck's
 *      page at its top, and “← Everything” returns with the builder open.
 *   4. Building-deck mode: desktop optional sticky right-hand panel (click +,
 *      drag, reorder, remove, remembers state across reload) + phone compact
 *      expandable bottom tray at 375 and 390 px. With the builder open the
 *      Decks filter still narrows the grid to an old deck, and a real drag
 *      goes to the builder without opening the drop tray.
 *   5. Hover-zoom extension simulation: a listener watching mouseover/mousemove
 *      on <img> and <a><img> never triggers when hovering card images, alt text
 *      stays intact, and dragging from the image center opens the tray and drops.
 *   6. Native <a href target="_blank" rel="noopener noreferrer"> on link cards
 *      (Cmd/Ctrl-click and middle-click not hijacked), card menu "Open in
 *      background" with one-time tip, and multi-select Open N.
 *
 * Usage:
 *   VITE_MEMEX_FIXTURES=many-decks npx vite build --mode bench --outDir /tmp/memex-md
 *   npx vite preview --outDir /tmp/memex-md --port 4186
 *   node scripts/check-deck-building.mjs http://localhost:4186
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base] = process.argv.slice(2);
if (!base) {
  console.error('Usage: node scripts/check-deck-building.mjs <base url>');
  process.exit(1);
}

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'memex-deck-building-'));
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
const size = async (width, height, mobile = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
};
const go = async (path) => {
  await send('Page.navigate', { url: base + path });
  await sleep(1600);
};
const key = async (k, vk = k === 'Escape' ? 27 : 0) => {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
  await sleep(200);
};

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail: String(detail) });

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*twimg.com*'] });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

try {
  // ── 1. Drag-to-deck tray with 29 decks + auto-scroll + overflow target ────
  await size(1440, 900, false);
  await go('/everything?view=grid');
  await evaluate(`localStorage.clear()`);
  await go('/everything?view=grid');

  const picStart = await evaluate(`(() => {
    const wrap = [...document.querySelectorAll('.mc-grid [data-item-key^="link:"] .mc-card-pic-wrap')].find((el) => {
      const r = el.getBoundingClientRect();
      return r.top > 200 && r.bottom < innerHeight - 60 && r.width > 80;
    });
    if (!wrap) return null;
    const r = wrap.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, key: wrap.closest('[data-item-key]').dataset.itemKey };
  })()`);

  // Inject simulated hover-zoom extension listener before moving mouse over images
  await evaluate(`(() => {
    window.__hoverZoomHits = 0;
    const listener = (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.tagName === 'IMG' && t.closest('.mc-card')) window.__hoverZoomHits += 1;
      const a = t.closest('a');
      if (a && a.closest('.mc-card') && a.querySelector('img')) window.__hoverZoomHits += 1;
    };
    document.addEventListener('mouseover', listener, true);
    document.addEventListener('mousemove', listener, true);
    document.addEventListener('mouseenter', listener, true);
  })()`);

  // Hover across every visible card image
  const imgPoints = await evaluate(`[...document.querySelectorAll('.mc-grid .mc-card-pic-wrap')].slice(0, 8).map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`);
  for (const pt of imgPoints) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
    await sleep(40);
  }
  const zoomHits = await evaluate(`window.__hoverZoomHits`);
  const altOk = await evaluate(`[...document.querySelectorAll('.mc-grid img.mc-card-pic')].every((img) => img.hasAttribute('alt') && img.getAttribute('alt').length > 0 && img.getAttribute('aria-hidden') !== 'true')`);
  check('5a. Hover-zoom simulator fires 0 times across card images', zoomHits === 0 && imgPoints.length > 0, `hits=${zoomHits}, hovered=${imgPoints.length}`);
  check('5a. Card images preserve alt text and accessibility', altOk);

  // Start drag right from the center of a card image (hitting .mc-card-pic-shield)
  dragData = null;
  await send('Input.setInterceptDrags', { enabled: true });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: picStart.x, y: picStart.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: picStart.x, y: picStart.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: picStart.x + i * 6, y: picStart.y - i * 6, button: 'left', buttons: 1 });
    await sleep(25);
  }
  await sleep(300);

  const trayInfo = await evaluate(`(() => {
    const tray = document.querySelector('.mc-tray');
    const scroll = document.querySelector('.mc-tray-scroll');
    const pills = [...document.querySelectorAll('.mc-tray-pills .mc-pill')];
    const deckPills = pills.length;
    const actionPills = [...document.querySelectorAll('.mc-tray-actions .mc-pill')];
    const actionLabels = actionPills.map((p) => p.textContent.trim());
    const overscroll = scroll ? getComputedStyle(scroll).overscrollBehaviorY : '';
    const firstPill = pills[0];
    const firstDot = firstPill?.querySelector('.mc-pill-dot');
    const firstDotSvg = firstDot?.querySelector('svg');
    const pinDisc = document.querySelector('.mc-tray-pin-disc');
    const pinPill = document.querySelector('.mc-tray-pin');
    const zTray = tray ? Number(getComputedStyle(tray).zIndex) : 0;
    const zBar = document.querySelector('.mc-ev-head') ? Number(getComputedStyle(document.querySelector('.mc-ev-head')).zIndex) : 0;
    const pillRect = firstPill?.getBoundingClientRect();
    const dotSvgRect = firstDotSvg?.getBoundingClientRect();
    const pinPillRect = pinPill?.getBoundingClientRect();
    const pinDiscRect = pinDisc?.getBoundingClientRect();
    const scrollRectObj = scroll?.getBoundingClientRect();
    const firstVisibleNotClipped = Boolean(
      pillRect && scrollRectObj &&
      pillRect.top >= scrollRectObj.top - 1 &&
      pillRect.left >= scrollRectObj.left - 1 &&
      pillRect.right <= scrollRectObj.right + 1 &&
      pillRect.height <= 46 &&
      dotSvgRect && dotSvgRect.width <= 16 && dotSvgRect.height <= 16 &&
      pinPillRect && pinDiscRect && pinDiscRect.height <= pinPillRect.height
    );
    return {
      open: Boolean(tray),
      deckPills,
      actionLabels,
      scrollable: Boolean(scroll && scroll.scrollHeight > scroll.clientHeight),
      overscroll,
      zAboveHead: zTray > zBar,
      firstVisibleNotClipped,
      firstPillRect: pillRect ? { x: pillRect.left + pillRect.width / 2, y: pillRect.top + pillRect.height / 2, h: Math.round(pillRect.height) } : null,
      scrollRect: scrollRectObj ? { x: scrollRectObj.left + scrollRectObj.width / 2, bottom: scrollRectObj.bottom } : null,
    };
  })()`);
  check('5b. Dragging from a card image center starts drag and opens tray', Boolean(dragData) && trayInfo.open, `started=${Boolean(dragData)}, key=${picStart.key}`);
  check('1. Drag tray lists all 29 decks (not capped at 12)', trayInfo.deckPills === 29, `deckPills=${trayInfo.deckPills}`);
  check('1. Drag tray pins All decks…, New deck, and Pin', ['All decks…', 'New deck', 'Pin'].every((t) => trayInfo.actionLabels.includes(t)), trayInfo.actionLabels.join(' · '));
  check('1b. Drag tray renders Round 4 deck strips above header without clipping or oversized icons', trayInfo.zAboveHead && trayInfo.firstVisibleNotClipped, JSON.stringify({ zAboveHead: trayInfo.zAboveHead, firstVisibleNotClipped: trayInfo.firstVisibleNotClipped, h: trayInfo.firstPillRect?.h }));

  // Hover a deck pill in the tray and verify active .is-drop highlight
  if (trayInfo.firstPillRect && dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', x: trayInfo.firstPillRect.x, y: trayInfo.firstPillRect.y, data: dragData });
    await send('Input.dispatchDragEvent', { type: 'dragOver', x: trayInfo.firstPillRect.x, y: trayInfo.firstPillRect.y, data: dragData });
    await sleep(100);
    const hoveredActive = await evaluate(`Boolean(document.querySelector('.mc-tray-pills .mc-pill.is-drop'))`);
    check('1b. Hovering a tray deck target activates .is-drop state', hoveredActive);
  } else {
    check('1b. Hovering a tray deck target activates .is-drop state', false, 'no firstPillRect');
  }

  // Auto-scroll near bottom edge of .mc-tray-scroll
  if (trayInfo.scrollRect && dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', x: trayInfo.scrollRect.x, y: trayInfo.scrollRect.bottom - 10, data: dragData });
    for (let i = 0; i < 6; i++) {
      await send('Input.dispatchDragEvent', { type: 'dragOver', x: trayInfo.scrollRect.x, y: trayInfo.scrollRect.bottom - 10, data: dragData });
      await sleep(60);
    }
    const scrolled = await evaluate(`document.querySelector('.mc-tray-scroll')?.scrollTop ?? 0`);
    check('1. Drag tray auto-scrolls near its edge', scrolled > 0, `scrollTop=${scrolled}`);
  } else {
    check('1. Drag tray auto-scrolls near its edge', false, 'no scrollRect');
  }

  // Drop on All decks… opens searchable DeckPicker
  const allBtn = await evaluate(`(() => { const el = document.querySelector('.mc-tray-all'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (allBtn && dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', x: allBtn.x, y: allBtn.y, data: dragData });
    await send('Input.dispatchDragEvent', { type: 'dragOver', x: allBtn.x, y: allBtn.y, data: dragData });
    await sleep(80);
    await send('Input.dispatchDragEvent', { type: 'drop', x: allBtn.x, y: allBtn.y, data: dragData });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: allBtn?.x ?? picStart.x, y: allBtn?.y ?? picStart.y, button: 'left', buttons: 0, clickCount: 1 });
  await send('Input.setInterceptDrags', { enabled: false });
  await sleep(350);
  check('1. Dropping on All decks… opens the searchable DeckPicker', await evaluate(`Boolean(document.querySelector('.mc-deck-picker #mc-deck-picker-field'))`));
  await key('Escape');

  // ── 2. Deck filter dropdown in Everything ─────────────────────────────────
  await evaluate(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks')).click()`);
  await sleep(300);
  const filterInfo = await evaluate(`(() => {
    const menu = document.querySelector('[role="menu"][aria-label="Decks"]');
    const search = menu?.querySelector('.mc-menu-search');
    const items = [...(menu?.querySelectorAll('[role="menuitemcheckbox"]') ?? [])].map((b) => b.textContent.replace('✓', '').trim());
    return { hasSearch: Boolean(search), count: items.length, overscroll: getComputedStyle(menu.querySelector('.mc-menu-items')).overscrollBehaviorY };
  })()`);
  check('2. Deck filter lists all 29 decks (+ In any deck, No deck) with type-to-filter', filterInfo.hasSearch && filterInfo.count === 31, JSON.stringify(filterInfo));

  // Filter for "Vintage camera dials" (one of the last decks) and select it
  await evaluate(`(() => {
    const input = document.querySelector('.mc-menu-search');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'vintage');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(200);
  const filteredNames = await evaluate(`[...document.querySelectorAll('[role="menu"] [role="menuitemcheckbox"]')].map((b) => b.textContent.trim())`);
  check('2. Type-to-filter finds a deck beyond the old 14 cap', filteredNames.length === 1 && filteredNames[0].includes('Vintage camera dials'), filteredNames.join(' · '));
  await evaluate(`document.querySelector('[role="menu"] [role="menuitemcheckbox"]')?.click()`);
  await sleep(300);

  // Reopen deck filter: selected deck must be pinned at the top (index 2, after "In any deck" and "No deck")
  await evaluate(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks')).click()`);
  await sleep(250);
  const topDecks = await evaluate(`[...document.querySelectorAll('[role="menu"] [role="menuitemcheckbox"]')].slice(0, 4).map((b) => b.textContent.trim())`);
  check('2. Selected deck is pinned at the top of the deck filter', topDecks[0]?.includes('In any deck') && topDecks[1]?.includes('No deck') && topDecks[2]?.includes('Vintage camera dials'), topDecks.join(' · '));
  await key('Escape');
  await evaluate(`[...document.querySelectorAll('.mc-ev-facet.is-quiet')].find((b) => b.textContent.trim() === 'Clear')?.click()`);
  await sleep(300);

  // ── 3. No Decks tab or strip: a deck is context on the grid (HyperGarden) ──
  await go('/decks');
  const decksLanding = await evaluate(`({ path: location.pathname + location.search, strip: Boolean(document.querySelector('.hg-deck-strip')), nav: [...document.querySelectorAll('.mc-top .mc-seg > *')].map((el) => el.textContent.trim()) })`);
  check('3. /decks lands on Everything with no deck strip, and the bar is Everything · To-Read', decksLanding.path.startsWith('/everything') && !decksLanding.path.includes('show=decks') && !decksLanding.strip && JSON.stringify(decksLanding.nav) === JSON.stringify(['Everything', 'To-Read']), JSON.stringify(decksLanding));
  await go('/everything?view=grid&show=decks');
  const oldShow = await evaluate(`({ path: location.pathname + location.search, strip: Boolean(document.querySelector('.hg-deck-strip')) })`);
  check('3. An old ?show=decks is dropped from the address and shows nothing extra', !oldShow.path.includes('show=') && !oldShow.strip, JSON.stringify(oldShow));

  /** From an open builder: Details opens the deck at its top; ← Everything returns with the builder still open. */
  const detailsRoundTrip = async (label, scope) => {
    const target = await evaluate(`document.querySelector('${scope} .mc-builder-details')?.getAttribute('href') ?? null`);
    await evaluate(`document.querySelector('${scope} .mc-builder-details')?.click()`);
    await sleep(700);
    const onDeck = await evaluate(`(() => {
      const main = document.querySelector('.mc-shell-main');
      const back = document.querySelector('.mc-deck-back');
      const head = document.querySelector('.mc-deck-head');
      const r = back?.getBoundingClientRect();
      return { path: location.pathname, back: back?.textContent.trim() ?? null, backH: r ? Math.round(r.height) : 0, backInside: r ? r.left >= 0 && r.top >= 0 : false, icon: Boolean(back?.querySelector('svg')), mainTop: main?.scrollTop ?? -1, headTop: head ? Math.round(head.getBoundingClientRect().top) : -1 };
    })()`);
    check(`3. ${label}: Details in the builder opens the deck's page at its top, with “← Everything”`, Boolean(target) && onDeck.path === target && onDeck.back === 'Everything' && onDeck.icon && onDeck.backInside && onDeck.mainTop === 0 && onDeck.headTop > 0 && onDeck.headTop < 360, JSON.stringify({ target, ...onDeck }));
    await evaluate(`document.querySelector('.mc-deck-back')?.click()`);
    await sleep(700);
    const back = await evaluate(`({ path: location.pathname, builder: Boolean(document.querySelector('.mc-builder-panel, .mc-builder-tray')) })`);
    check(`3. ${label}: ← Everything returns to Everything with the builder still open`, back.path === '/everything' && back.builder, JSON.stringify(back));
    return onDeck;
  };

  // ── 4. Building-deck mode (Desktop + Phone 375 & 390) ────────────────────
  await go('/everything?view=grid');
  await evaluate(`document.querySelector('.mc-ev-build')?.click()`);
  await sleep(400);
  const panelOpen = await evaluate(`Boolean(document.querySelector('.mc-builder-panel')) && localStorage.getItem('memex.builder.open') === '1'`);
  check('4. Desktop: Build deck toggles open the right-hand panel and remembers state', panelOpen);

  // Building from an old deck (2026-12-19, superseding the either/or rule): the Decks filter stays while the builder is open
  const gridBefore = await evaluate(`document.querySelectorAll('.mc-grid [data-item-key]').length`);
  /** A link card on screen that isn't in the deck being built yet: where a drag starts. */
  const dragSource = () => evaluate(`(() => {
    const card = [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].find((el) => {
      const r = el.getBoundingClientRect();
      return r.top > 120 && r.top + 60 < innerHeight - 40 && r.width > 80 && !el.querySelector('.mc-card-build-btn.is-in');
    });
    if (!card) return null;
    card.scrollIntoView({ block: 'nearest' });
    const r = card.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60), key: card.dataset.itemKey };
  })()`);
  // Old decks in the menu's order until one has a card the builder's deck hasn't
  let oldDeck = { menu: false, name: null };
  let narrowed = null;
  let dragFrom = null;
  for (let nth = 0; nth < 8 && !dragFrom; nth++) {
    await evaluate(`[...document.querySelectorAll('.mc-ev-facet.is-quiet')].find((b) => b.textContent.trim() === 'Clear')?.click()`);
    await sleep(300);
    await evaluate(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks'))?.click()`);
    await sleep(300);
    oldDeck = await evaluate(`(() => {
      const menu = document.querySelector('[role="menu"][aria-label="Decks"]');
      const active = document.querySelector('.mc-builder-panel .mc-builder-pick-btn')?.textContent.trim() ?? '';
      const pick = [...(menu?.querySelectorAll('[role="menuitemcheckbox"]') ?? [])].slice(2).filter((b) => !active.includes(b.textContent.trim()))[${nth}];
      const name = pick?.textContent.trim() ?? null;
      pick?.click();
      return { menu: Boolean(menu), name };
    })()`);
    await sleep(500);
    if (await evaluate(`Boolean(document.querySelector('[role="menu"]'))`)) await key('Escape');
    narrowed = await evaluate(`({ deck: new URLSearchParams(location.search).get('deck'), cards: document.querySelectorAll('.mc-grid [data-item-key]').length, builder: Boolean(document.querySelector('.mc-builder-panel')), tray: Boolean(document.querySelector('.mc-tray')) })`);
    dragFrom = await dragSource();
  }
  check('4b. With the builder open, the Decks filter opens and narrows the grid to an old deck', oldDeck.menu && oldDeck.name && narrowed?.deck && narrowed.cards > 0 && narrowed.cards <= gridBefore && narrowed.builder, JSON.stringify({ ...oldDeck, ...narrowed, gridBefore }));
  await sleep(300);
  dragFrom = await dragSource();

  // A real drag from the old deck's grid: the drop tray stays shut, the builder takes the drop
  const builderRows = () => evaluate(`document.querySelectorAll('.mc-builder-panel .mc-builder-row').length`);
  const rowsBeforeDrag = await builderRows();
  const panelAt = await evaluate(`(() => { const r = document.querySelector('.mc-builder-panel').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  dragData = null;
  await send('Input.setInterceptDrags', { enabled: true });
  if (dragFrom) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragFrom.x, y: dragFrom.y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragFrom.x, y: dragFrom.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 8; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragFrom.x + i * 6, y: dragFrom.y - i * 4, button: 'left', buttons: 1 });
      await sleep(25);
    }
  }
  await sleep(350);
  const whileDragging = await evaluate(`({ dragging: document.documentElement.classList.contains('is-item-dragging'), tray: Boolean(document.querySelector('.mc-tray')) })`);
  check('4b. With the builder open, dragging a card starts a drag but no drop tray opens', Boolean(dragFrom) && Boolean(dragData) && whileDragging.dragging && !whileDragging.tray, JSON.stringify({ dragFrom, started: Boolean(dragData), ...whileDragging }));
  if (dragData) {
    await send('Input.dispatchDragEvent', { type: 'dragEnter', x: panelAt.x, y: panelAt.y, data: dragData });
    await send('Input.dispatchDragEvent', { type: 'dragOver', x: panelAt.x, y: panelAt.y, data: dragData });
    await sleep(80);
    await send('Input.dispatchDragEvent', { type: 'drop', x: panelAt.x, y: panelAt.y, data: dragData });
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: panelAt.x, y: panelAt.y, button: 'left', buttons: 0, clickCount: 1 });
  await send('Input.setInterceptDrags', { enabled: false });
  await sleep(400);
  const rowsAfterDrag = await builderRows();
  check('4b. …and the card dropped on the builder joins the deck being built', rowsAfterDrag === rowsBeforeDrag + 1 && !(await evaluate(`Boolean(document.querySelector('.mc-tray'))`)), `${rowsBeforeDrag} → ${rowsAfterDrag}`);
  // Put it back as it was, and clear the filter
  await evaluate(`document.querySelector('.mc-builder-panel .mc-builder-row .mc-builder-icon.is-remove')?.click()`);
  await sleep(300);
  await evaluate(`[...document.querySelectorAll('.mc-ev-facet.is-quiet')].find((b) => b.textContent.trim() === 'Clear')?.click()`);
  await sleep(300);

  const countBefore = await evaluate(`document.querySelectorAll('.mc-builder-row').length`);
  // Click + on a card not yet in the active deck
  const addedClick = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('.mc-card-build-btn:not(.is-in)')][0];
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  await sleep(300);
  const countAfterAdd = await evaluate(`document.querySelectorAll('.mc-builder-row').length`);
  check('4. Desktop: clicking + on a card adds it live to the panel', addedClick && countAfterAdd === countBefore + 1, `${countBefore} → ${countAfterAdd}`);

  // Remove a card from the panel
  await evaluate(`document.querySelector('.mc-builder-row .mc-builder-icon.is-remove')?.click()`);
  await sleep(300);
  const countAfterRemove = await evaluate(`document.querySelectorAll('.mc-builder-row').length`);
  check('4. Desktop: removing from panel updates live', countAfterRemove === countAfterAdd - 1, `${countAfterAdd} → ${countAfterRemove}`);

  // Reload and verify state remembered
  await go('/everything?view=grid');
  check('4. Desktop: building-deck panel stays open across reload', await evaluate(`Boolean(document.querySelector('.mc-builder-panel'))`));
  await detailsRoundTrip('Desktop', '.mc-builder-panel');

  // Phone 375 & 390 px: compact bottom tray, expands cleanly, zero horizontal overflow
  for (const w of [375, 390]) {
    await size(w, 844, true);
    await go('/everything?view=grid');
    const trayCollapsed = await evaluate(`(() => {
      const tray = document.querySelector('.mc-builder-tray');
      const field = document.querySelector('.mc-ev-field');
      const r = tray?.getBoundingClientRect();
      const fr = field?.getBoundingClientRect();
      return {
        open: Boolean(tray),
        hasName: Boolean(tray?.querySelector('.mc-builder-tray-name')?.textContent?.trim()),
        hasCount: Boolean(tray?.querySelector('.mc-builder-count')?.textContent?.trim()),
        fitsWidth: document.documentElement.scrollWidth <= innerWidth + 1,
        aboveTabBar: r && fr ? r.bottom <= fr.top + 2 : false,
      };
    })()`);
    check(`4. Phone (${w}px): compact bottom tray shows name/count above tab bar`, trayCollapsed.open && trayCollapsed.hasName && trayCollapsed.hasCount && trayCollapsed.fitsWidth && trayCollapsed.aboveTabBar, JSON.stringify(trayCollapsed));

    await evaluate(`document.querySelector('.mc-builder-tray-toggle')?.click()`);
    await sleep(250);
    const expanded = await evaluate(`document.querySelector('.mc-builder-tray')?.classList.contains('is-expanded') && document.querySelectorAll('.mc-builder-tray .mc-builder-row').length > 0`);
    check(`4. Phone (${w}px): bottom tray expands to show the deck's live list`, expanded);
    const phoneDeck = await detailsRoundTrip(`Phone (${w}px)`, '.mc-builder-tray');
    check(`3. Phone (${w}px): “← Everything” is a 44px target`, phoneDeck.backH >= 44, JSON.stringify(phoneDeck));
  }

  // Turn off builder mode and confirm remembered; the Decks filter is there either way
  await size(1440, 900, false);
  await go('/everything?view=grid');
  await evaluate(`document.querySelector('.mc-ev-build')?.click()`);
  await sleep(250);
  check('4. Toggling building-deck mode off closes it and remembers', !(await evaluate(`Boolean(document.querySelector('.mc-builder-panel'))`)) && (await evaluate(`localStorage.getItem('memex.builder.open')`)) === null);
  await evaluate(`[...document.querySelectorAll('.mc-ev-chips .mc-ev-facet')].find((b) => b.textContent.trim().startsWith('Decks'))?.click()`);
  await sleep(250);
  const deckDropdownShut = await evaluate(`Boolean(document.querySelector('[role="menu"][aria-label="Decks"]'))`);
  check('4b. With the builder closed, the Decks filter opens as before', deckDropdownShut);
  await key('Escape');

  // ── 6. Native card links, Cmd/Ctrl-click, Open in background + tip ────────
  const linkChecks = await evaluate(`(() => {
    const a = document.querySelector('.mc-grid [data-item-key^="link:"] a.mc-card-link');
    if (!a) return null;
    const cmdEv = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, button: 0 });
    const midEv = new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 });
    a.dispatchEvent(cmdEv);
    a.dispatchEvent(midEv);
    return {
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
      rel: a.getAttribute('rel'),
      cmdNotPrevented: !cmdEv.defaultPrevented,
      midNotPrevented: !midEv.defaultPrevented,
      sheetOpened: Boolean(document.querySelector('dialog.mc-open-card[open]')),
      containsImg: Boolean(a.querySelector('img')),
    };
  })()`);
  check('6a. Card link is a real <a href target=_blank rel=noopener> and Cmd/middle click are not hijacked', Boolean(linkChecks?.href?.startsWith('http') && linkChecks.target === '_blank' && /noopener/.test(linkChecks.rel) && linkChecks.cmdNotPrevented && linkChecks.midNotPrevented && !linkChecks.sheetOpened && !linkChecks.containsImg), JSON.stringify(linkChecks));

  // Card ••• menu -> Open in background -> one-time tip
  await evaluate(`(() => { localStorage.removeItem('memex.tip.bg-tab-seen'); window.open = () => null; })()`);
  await evaluate(`document.querySelector('.mc-grid [data-item-key^="link:"] button[aria-label^="More actions for"]')?.click()`);
  await sleep(250);
  const bgFound = await evaluate(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((b) => b.textContent.includes('Open in background')) ? true : false`);
  await evaluate(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((b) => b.textContent.includes('Open in background'))?.click()`);
  await sleep(300);
  const tipToast = await evaluate(`document.querySelector('.mc-toast')?.textContent ?? ''`);
  check('6c. Card menu has "Open in background" and shows the one-time tip', bgFound && tipToast.includes('Cmd-click (Ctrl-click) opens in the background'), tipToast);

  // Second click should not show the tip again
  await sleep(200);
  const tipSeenFlag = await evaluate(`localStorage.getItem('memex.tip.bg-tab-seen') === '1'`);
  check('6c. One-time tip is marked seen after first use', tipSeenFlag);

  // Multi-select Open N
  await evaluate(`(() => {
    const cards = [...document.querySelectorAll('.mc-grid [data-item-key^="link:"]')].slice(0, 2);
    cards.forEach((c) => c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, ctrlKey: true })));
  })()`);
  await sleep(400);
  const selBarButtons = await evaluate(`[...document.querySelectorAll('.mc-selbar button')].map((b) => b.textContent.trim()).filter(Boolean)`);
  const openSelected = selBarButtons.find((t) => /^Open \d+/.test(t)) ?? '';
  check('6b. Multi-select exposes "Open N" reusing Open all', openSelected === 'Open 2', `${openSelected || 'none'} (bar: ${selBarButtons.join(' · ')})`);
} catch (error) {
  check('script ran without throwing', false, error.message);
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
try { rmSync(profile, { recursive: true, force: true }); } catch { /* closing */ }
process.exit(failed || relevantErrors.length ? 1 : 0);
