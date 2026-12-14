#!/usr/bin/env node
/* eslint-env node */
/*
 * Verifies the Round 4 details pass (Items 1–8) in headless Chrome against a
 * fixtures build (`VITE_MEMEX_FIXTURES=1`):
 *   1. Icon-only brand footers (no host text beside bundled brand icons; aria-label present; unknown sites keep host text).
 *   3. Phone (390 & 320 px) Cozy images fill their media box within 1 px (no empty band, natural ratios preserved) and Compact stays 1:1.
 *   4. Phone (320, 375, 390, 430 px) equal left/right gutters (<= 1 px diff) and zero horizontal overflow.
 *   5. Neutral note/jot background in light & dark (no butter yellow).
 *   6. Concentric nested corner radii (Pinned launcher 20 -> 14 -> 12 -> 6, segmented controls 10 -> 7).
 *   7. Desktop top edge fade: hidden at top, fades in on scroll, pointer-events: none, follows background hue, never overlaps builder pane.
 *   8. No flicker on live search: consecutive keystrokes with identical matches preserve exact card & <img> DOM instances, zero animations/opacity changes, zero image reloads; narrower/reordered queries still update correctly.
 *
 * Usage:
 *   VITE_MEMEX_FIXTURES=1 npx vite build --mode bench --outDir /tmp/memex-r4d
 *   npx vite preview --outDir /tmp/memex-r4d --port 4189
 *   node scripts/check-round4-details.mjs http://localhost:4189
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base] = process.argv.slice(2);
if (!base) {
  console.error('Usage: node scripts/check-round4-details.mjs <base url>');
  process.exit(1);
}

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'memex-r4-details-'));
const port = 9450 + Math.floor(Math.random() * 400);
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1440,900',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let targets;
for (let i = 0; i < 50; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    if (targets.length) break;
  } catch {
    /* starting */
  }
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));

let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++id;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text);
  return res.result?.result?.value;
};

await send('Page.enable');
await send('Runtime.enable');

const results = [];
const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });

const size = async (width, height, mobile = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
};
const go = async (path) => {
  await send('Page.navigate', { url: `${base}${path}` });
  await sleep(900);
};
const waitForCards = async () => {
  for (let i = 0; i < 40; i++) {
    const n = await evaluate(`document.querySelectorAll('.mc-grid .mc-card').length`);
    if (n > 0) return n;
    await sleep(100);
  }
  return 0;
};

try {
  // ── 1. Icon-only brand footers ───────────────────────────────────────────
  await size(1440, 900, false);
  await go('/everything?view=grid');
  await waitForCards();
  await evaluate(`localStorage.setItem('memex.density', 'cozy')`);
  await go('/everything?view=grid');
  await waitForCards();
  await sleep(400);

  const footerAudit = await evaluate(`(() => {
    const strips = [...document.querySelectorAll('.mc-grid .mc-card .mc-lb')];
    const branded = [];
    const unknown = [];
    const forbiddenNames = /\\b(x\\.com|twitter\\.com|pinterest\\.com|youtube\\.com|youtu\\.be|instagram\\.com|reddit\\.com|github\\.com|tiktok\\.com|bsky\\.app|Pinterest|YouTube|GitHub|Reddit|Instagram|TikTok|Bluesky)\\b/i;
    for (const lb of strips) {
      const icon = lb.querySelector('.mc-lb-site-icon');
      const metaEl = lb.querySelector('i');
      const metaText = (metaEl?.textContent ?? '').trim();
      if (icon) {
        branded.push({
          role: icon.getAttribute('role'),
          ariaLabel: icon.getAttribute('aria-label'),
          title: icon.getAttribute('title'),
          metaText,
          hasHostText: forbiddenNames.test(metaText),
          hasLeadingDot: metaText.startsWith('·'),
        });
      } else if (metaText && /\\.[a-z]{2,}/i.test(metaText)) {
        unknown.push(metaText);
      }
    }
    return { brandedCount: branded.length, unknownCount: unknown.length, branded, sampleUnknown: unknown.slice(0, 3) };
  })()`);
  const brandedClean =
    footerAudit.brandedCount >= 2 &&
    footerAudit.branded.every((b) => b.role === 'img' && Boolean(b.ariaLabel) && !b.hasHostText && !b.hasLeadingDot);
  check(
    '1. Brand favicons render icon-only without host text (accessible label present)',
    brandedClean,
    `branded=${footerAudit.brandedCount}, unknown=${footerAudit.unknownCount}, sample=${JSON.stringify(footerAudit.branded.slice(0, 3))}`,
  );
  check(
    '1b. Unknown sites keep plain host text in footer',
    footerAudit.unknownCount >= 1,
    `unknown=${footerAudit.unknownCount} (${footerAudit.sampleUnknown.join(', ')})`,
  );

  // ── 5. Neutral note/jot background ───────────────────────────────────────
  const noteColors = await evaluate(`(() => {
    const pick = () => {
      const note = document.querySelector('.mc-card.is-note, .mc-card.is-jot');
      const bg = note ? getComputedStyle(note).backgroundColor : null;
      const tok = getComputedStyle(document.documentElement).getPropertyValue('--mc-notep').trim();
      return { bg, tok };
    };
    const light = pick();
    document.documentElement.dataset.theme = 'dark';
    const dark = pick();
    delete document.documentElement.dataset.theme;
    return { light, dark };
  })()`);
  check(
    '5. Notes/jots use neutral paper tint (no butter yellow) in light and dark',
    noteColors.light.tok === '#f6f8fc' &&
      noteColors.dark.tok === '#232e46' &&
      noteColors.light.bg === 'rgb(246, 248, 252)' &&
      noteColors.dark.bg === 'rgb(35, 46, 70)',
    JSON.stringify(noteColors),
  );

  // ── 6. Concentric nested radii (Pinned launcher + segmented controls) ────
  await evaluate(`document.querySelector('.mc-pins-btn')?.click()`);
  await sleep(300);
  const pinRadii = await evaluate(`(() => {
    const panel = document.querySelector('.mc-launcher');
    const site = document.querySelector('.mc-launch-site');
    const icon = document.querySelector('.mc-launch-site .mc-rb.is-large');
    const fav = icon?.querySelector('img, span');
    if (!panel || !site || !icon) return null;
    const r = (el) => parseFloat(getComputedStyle(el).borderTopLeftRadius);
    return { panel: r(panel), site: r(site), icon: r(icon), fav: fav ? r(fav) : null };
  })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await sleep(200);
  check(
    '6. Pinned launcher uses strictly decreasing concentric radii (20 -> 14 -> 12 -> 6)',
    Boolean(pinRadii && pinRadii.panel === 20 && pinRadii.site === 14 && pinRadii.icon === 12 && (pinRadii.fav === null || pinRadii.fav === 6)),
    JSON.stringify(pinRadii),
  );

  // ── 7. Desktop top edge fade (scrolled, hue-reactive, no builder overlap) ─
  const fadeCheck = await evaluate(`(async () => {
    const main = document.querySelector('.mc-shell-main');
    const head = document.querySelector('.mc-ev-head');
    if (!main || !head) return null;
    main.scrollTop = 0;
    main.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 80));
    const atTop = {
      scrolled: main.classList.contains('is-scrolled'),
      opacity: getComputedStyle(head, '::after').opacity,
      pe: getComputedStyle(head, '::after').pointerEvents,
      height: parseFloat(getComputedStyle(head, '::after').height),
    };
    main.scrollTop = 320;
    main.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 200));
    const scrolledDefault = {
      scrolled: main.classList.contains('is-scrolled'),
      opacity: getComputedStyle(head, '::after').opacity,
      bg: getComputedStyle(head, '::after').backgroundImage,
      width: parseFloat(getComputedStyle(head, '::after').width),
      headWidth: head.getBoundingClientRect().width,
    };
    // Switch canvas hue and confirm gradient follows --mc-bg
    document.documentElement.style.setProperty('--mc-canvas-tint', 'rgb(255, 224, 228)');
    await new Promise((r) => setTimeout(r, 50));
    const scrolledTinted = getComputedStyle(head, '::after').backgroundImage;
    document.documentElement.style.removeProperty('--mc-canvas-tint');

    // Open builder panel and verify fade stops before builder panel
    document.querySelector('.mc-ev-build')?.click();
    await new Promise((r) => setTimeout(r, 250));
    const panel = document.querySelector('.mc-builder-panel');
    const headRect = head.getBoundingClientRect();
    const fadeW = parseFloat(getComputedStyle(head, '::after').width);
    const fadeRight = headRect.left + fadeW;
    const panelLeft = panel ? panel.getBoundingClientRect().left : null;
    // Close builder and restore scroll
    document.querySelector('.mc-ev-build')?.click();
    main.scrollTop = 0;
    main.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 150));

    return {
      atTop,
      scrolledDefault,
      hueChanged: scrolledTinted !== scrolledDefault.bg && scrolledTinted.includes('255, 224, 228'),
      fadeRight,
      panelLeft,
      noBuilderOverlap: panelLeft !== null && fadeRight <= panelLeft + 1,
    };
  })()`);
  check(
    '7. Desktop top edge fade hides at top, appears on scroll, follows hue, and avoids builder overlap',
    Boolean(
      fadeCheck &&
        !fadeCheck.atTop.scrolled &&
        fadeCheck.atTop.opacity === '0' &&
        fadeCheck.atTop.pe === 'none' &&
        fadeCheck.atTop.height === 28 &&
        fadeCheck.scrolledDefault.scrolled &&
        fadeCheck.scrolledDefault.opacity === '1' &&
        fadeCheck.hueChanged &&
        fadeCheck.noBuilderOverlap,
    ),
    JSON.stringify(fadeCheck),
  );

  // ── 8. No flicker on live search ─────────────────────────────────────────
  // Find a distinctive word in a card title so typing prefix, prefix+1, prefix+2
  // returns the exact same non-empty matching card set.
  const searchProbe = await evaluate(`(() => {
    const titles = [...document.querySelectorAll('.mc-grid .mc-card .mc-card-title')].map((el) => el.textContent.trim());
    // Pick a word >= 6 letters that appears in at least 1 card and whose 4-, 5-, 6-char prefixes match the exact same cards
    const words = titles.flatMap((t) => t.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 6);
    for (const w of words) {
      const p4 = w.slice(0, 4);
      const p5 = w.slice(0, 5);
      const p6 = w.slice(0, 6);
      const m4 = titles.filter((t) => t.toLowerCase().includes(p4)).length;
      const m5 = titles.filter((t) => t.toLowerCase().includes(p5)).length;
      const m6 = titles.filter((t) => t.toLowerCase().includes(p6)).length;
      if (m4 >= 1 && m4 === m5 && m5 === m6) return { p4, p5, p6, count: m4 };
    }
    return null;
  })()`);

  let flickerResult = null;
  if (searchProbe) {
    // Type the 4-char prefix first so results settle on the target set
    await evaluate(`(() => {
      const input = document.querySelector('.mc-ev-field input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      input.focus();
      setter.call(input, ${JSON.stringify(searchProbe.p4)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(300);

    // Record exact DOM node instances, <img> instances, and attach reload/animation spies
    await evaluate(`(() => {
      window.__r4Cards = new Map();
      window.__r4Imgs = new Map();
      window.__r4ImgReloads = 0;
      window.__r4MinOpacity = 1;
      window.__r4BodyAnims = 0;
      for (const card of document.querySelectorAll('.mc-grid .mc-card')) {
        const key = card.getAttribute('data-item-key');
        window.__r4Cards.set(key, card);
        const img = card.querySelector('img.mc-card-pic');
        if (img) {
          window.__r4Imgs.set(key, { el: img, src: img.getAttribute('src') });
          img.addEventListener('load', () => { window.__r4ImgReloads += 1; });
        }
      }
      const sample = () => {
        const body = document.querySelector('.mc-grid')?.parentElement;
        if (body) {
          const op = parseFloat(getComputedStyle(body).opacity);
          if (op < window.__r4MinOpacity) window.__r4MinOpacity = op;
          window.__r4BodyAnims += body.getAnimations().length;
        }
        for (const card of window.__r4Cards.values()) {
          const op = parseFloat(getComputedStyle(card).opacity);
          if (op < window.__r4MinOpacity) window.__r4MinOpacity = op;
        }
        if (window.__r4Sampling) requestAnimationFrame(sample);
      };
      window.__r4Sampling = true;
      requestAnimationFrame(sample);
    })()`);

    // Type the 5th and 6th letters where the matching set stays identical
    for (const nextVal of [searchProbe.p5, searchProbe.p6]) {
      await evaluate(`(() => {
        const input = document.querySelector('.mc-ev-field input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(nextVal)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(220);
    }

    flickerResult = await evaluate(`(() => {
      window.__r4Sampling = false;
      const cardsNow = [...document.querySelectorAll('.mc-grid .mc-card')];
      let sameCardNodes = cardsNow.length === window.__r4Cards.size && cardsNow.length > 0;
      let sameImgNodes = true;
      for (const card of cardsNow) {
        const key = card.getAttribute('data-item-key');
        if (window.__r4Cards.get(key) !== card) sameCardNodes = false;
        const prevImg = window.__r4Imgs.get(key);
        if (prevImg) {
          const img = card.querySelector('img.mc-card-pic');
          if (!img || img !== prevImg.el || img.getAttribute('src') !== prevImg.src || !img.complete) {
            sameImgNodes = false;
          }
        }
      }
      return {
        matched: cardsNow.length,
        sameCardNodes,
        sameImgNodes,
        imgReloads: window.__r4ImgReloads,
        minOpacity: window.__r4MinOpacity,
        bodyAnims: window.__r4BodyAnims,
      };
    })()`);

    // Clear search and verify cards restore & reorder properly
    await evaluate(`(() => {
      const input = document.querySelector('.mc-ev-field input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(300);
    const restoredCount = await evaluate(`document.querySelectorAll('.mc-grid .mc-card').length`);
    flickerResult.restored = restoredCount > flickerResult.matched;
  }

  check(
    '8. Live search with identical matches preserves card & img DOM nodes with zero flicker/animations/reloads',
    Boolean(
      flickerResult &&
        flickerResult.sameCardNodes &&
        flickerResult.sameImgNodes &&
        flickerResult.imgReloads === 0 &&
        flickerResult.minOpacity === 1 &&
        flickerResult.bodyAnims === 0 &&
        flickerResult.restored,
    ),
    JSON.stringify({ probe: searchProbe, ...flickerResult }),
  );

  // ── 3 & 4. Phone widths: image fill (390 & 320) + equal gutters (320, 375, 390, 430) ──
  await evaluate(`localStorage.setItem('memex.density', 'cozy')`);
  for (const w of [390, 320]) {
    await size(w, 844, true);
    await go('/everything?view=grid');
    await waitForCards();
    // Wait for images to decode
    await evaluate(`Promise.all([...document.querySelectorAll('.mc-card-pic')].map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })))`);
    await sleep(300);

    const imgCheck = await evaluate(`(async () => {
      const seen = new Map();
      const measure = async () => {
        await Promise.all([...document.querySelectorAll('.mc-card-pic')].map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
        for (const wrap of document.querySelectorAll('.mc-grid .mc-card-pic-wrap')) {
          const img = wrap.querySelector('img.mc-card-pic');
          if (!img || !img.naturalWidth) continue;
          const wr = wrap.getBoundingClientRect();
          const ir = img.getBoundingClientRect();
          if (wr.width < 10 || wr.height < 10) continue;
          const dh = Math.abs(wr.height - ir.height);
          const dw = Math.abs(wr.width - ir.width);
          seen.set(img.alt || img.src.slice(0, 40), {
            diff: Number(Math.max(dh, dw).toFixed(2)),
            ratio: Number((wr.height / wr.width).toFixed(2)),
            wrH: Math.round(wr.height),
            irH: Math.round(ir.height),
          });
        }
      };
      const main = document.querySelector('.mc-shell-main');
      await measure();
      if (main) {
        for (const y of [700, 1400, 2100]) {
          main.scrollTop = y;
          main.dispatchEvent(new Event('scroll'));
          await new Promise((r) => setTimeout(r, 150));
          await measure();
        }
        main.scrollTop = 0;
      }
      const entries = [...seen.values()];
      const maxDiff = entries.reduce((m, e) => Math.max(m, e.diff), 0);
      const distinctRatios = new Set(entries.map((e) => e.ratio)).size;
      const worst = entries.filter((e) => e.diff > 1);
      return { count: entries.length, maxDiff, distinctRatios, ratios: entries.map((e) => e.ratio).slice(0, 8), worst };
    })()`);
    check(
      `3. Phone (${w}px) Cozy: images fill media box within 1px & keep natural ratios`,
      imgCheck.count >= 4 && imgCheck.maxDiff <= 1 && imgCheck.distinctRatios >= 3,
      JSON.stringify(imgCheck),
    );
  }

  // Compact stays 1:1 on phone 390px
  await evaluate(`localStorage.setItem('memex.density', 'compact')`);
  await size(390, 844, true);
  await go('/everything?view=grid');
  await waitForCards();
  await sleep(300);
  const compactCheck = await evaluate(`(() => {
    const picWraps = [...document.querySelectorAll('.mc-grid .mc-card.is-picture .mc-card-pic-wrap')];
    const allWraps = [...document.querySelectorAll('.mc-grid .mc-card-pic-wrap')];
    let maxSquareDiff = 0;
    let maxFillDiff = 0;
    for (const wrap of picWraps) {
      const wr = wrap.getBoundingClientRect();
      maxSquareDiff = Math.max(maxSquareDiff, Math.abs(wr.width - wr.height));
    }
    for (const wrap of allWraps) {
      const img = wrap.querySelector('img.mc-card-pic');
      if (!img) continue;
      const wr = wrap.getBoundingClientRect();
      const ir = img.getBoundingClientRect();
      maxFillDiff = Math.max(maxFillDiff, Math.abs(wr.width - ir.width), Math.abs(wr.height - ir.height));
    }
    return { count: picWraps.length, allCount: allWraps.length, maxSquareDiff: Number(maxSquareDiff.toFixed(2)), maxFillDiff: Number(maxFillDiff.toFixed(2)) };
  })()`);
  check(
    '3b. Phone (390px) Compact: media boxes stay 1:1 square and images fill within 1px',
    compactCheck.count >= 3 && compactCheck.maxSquareDiff <= 1.5 && compactCheck.maxFillDiff <= 1,
    JSON.stringify(compactCheck),
  );

  // Item 4: Equal left/right gutters and zero horizontal overflow at 320, 375, 390, 430px
  for (const w of [320, 375, 390, 430]) {
    await size(w, 844, true);
    await go('/everything?view=grid');
    await waitForCards();
    await sleep(250);
    const gridGutter = await evaluate(`(() => {
      const vw = window.innerWidth;
      const overflow = document.documentElement.scrollWidth - vw;
      const main = document.querySelector('.mc-shell-main');
      const mainOverflow = main ? main.scrollWidth - main.clientWidth : 0;
      const grid = document.querySelector('.mc-grid');
      const r = grid.getBoundingClientRect();
      const left = r.left;
      const right = vw - r.right;
      return { left: Number(left.toFixed(2)), right: Number(right.toFixed(2)), diff: Number(Math.abs(left - right).toFixed(2)), overflow, mainOverflow };
    })()`);
    check(
      `4. Phone (${w}px) Grid: equal left/right gutters (<=1px) and zero horizontal overflow`,
      gridGutter.diff <= 1 && gridGutter.overflow <= 0 && gridGutter.mainOverflow <= 0,
      JSON.stringify(gridGutter),
    );

    await go('/everything?view=list');
    await sleep(400);
    const listGutter = await evaluate(`(() => {
      const vw = window.innerWidth;
      const overflow = document.documentElement.scrollWidth - vw;
      const list = document.querySelector('.mc-list');
      if (!list) return null;
      const r = list.getBoundingClientRect();
      const left = r.left;
      const right = vw - r.right;
      return { left: Number(left.toFixed(2)), right: Number(right.toFixed(2)), diff: Number(Math.abs(left - right).toFixed(2)), overflow };
    })()`);
    check(
      `4b. Phone (${w}px) List: equal left/right gutters (<=1px) and zero horizontal overflow`,
      Boolean(listGutter && listGutter.diff <= 1 && listGutter.overflow <= 0),
      JSON.stringify(listGutter),
    );
  }

  // ── 9. Journal/Timeline spacing matches Cozy (gutters & gaps within 1px at 390 and 1440) ──
  await evaluate(`localStorage.setItem('memex.density', 'cozy')`);
  for (const [w, h, mobile] of [
    [390, 844, true],
    [1440, 900, false],
  ]) {
    await size(w, h, mobile);
    await go('/everything?view=grid');
    await waitForCards();
    await sleep(250);
    const cozyMetrics = await evaluate(`(() => {
      const vw = window.innerWidth;
      const cells = [...document.querySelectorAll('.mc-grid .memex-masonry-cell')].map((c) => c.getBoundingClientRect());
      const left = Math.min(...cells.map((r) => r.left));
      const right = vw - Math.max(...cells.map((r) => r.right));
      const col0 = cells.filter((r) => Math.abs(r.left - left) < 2).sort((a, b) => a.top - b.top);
      const gap = col0.length > 1 ? col0[1].top - col0[0].bottom : null;
      return { left: Number(left.toFixed(2)), right: Number(right.toFixed(2)), gap: gap !== null ? Number(gap.toFixed(2)) : null };
    })()`);

    await go('/everything?view=timeline');
    await sleep(400);
    const timelineMetrics = await evaluate(`(() => {
      const vw = window.innerWidth;
      const main = document.querySelector('.mc-shell-main');
      const scroll = document.querySelector('.jr-scroll');
      const entries = [...document.querySelectorAll('.jr-feed > .jr-entry')];
      const cards = [...document.querySelectorAll('.jr-feed .mc-jr-card')];
      const entryRects = entries.map((e) => e.getBoundingClientRect());
      const cardRects = cards.map((c) => c.getBoundingClientRect());
      const left = Math.min(...entryRects.map((r) => r.left));
      const right = vw - Math.max(...entryRects.map((r) => r.right));
      const cardLeft = cardRects.length ? Math.min(...cardRects.map((r) => r.left)) : left;
      const cardRight = cardRects.length ? vw - Math.max(...cardRects.map((r) => r.right)) : right;
      const gaps = [];
      for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1];
        const curr = entries[i];
        if (curr.classList.contains('is-cont') || prev.nextElementSibling !== curr) continue;
        gaps.push(Number((curr.getBoundingClientRect().top - prev.getBoundingClientRect().bottom).toFixed(2)));
      }
      return {
        left: Number(left.toFixed(2)),
        right: Number(right.toFixed(2)),
        cardLeft: Number(cardLeft.toFixed(2)),
        cardRight: Number(cardRight.toFixed(2)),
        gap: gaps[0] ?? null,
        overflow: document.documentElement.scrollWidth - vw,
        outerScrollDiff: main ? main.scrollHeight - main.clientHeight : null,
        hasFadeMask: Boolean(scroll && getComputedStyle(scroll).maskImage.includes('linear-gradient')),
      };
    })()`);

    const leftOk = Math.abs(timelineMetrics.left - cozyMetrics.left) <= 1 && Math.abs(timelineMetrics.cardLeft - cozyMetrics.left) <= 1;
    const rightOk =
      Math.abs(timelineMetrics.right - cozyMetrics.right) <= 1 &&
      (!mobile || Math.abs(timelineMetrics.cardRight - cozyMetrics.right) <= 1);
    const gapOk =
      cozyMetrics.gap !== null &&
      timelineMetrics.gap !== null &&
      Math.abs(timelineMetrics.gap - cozyMetrics.gap) <= 1;
    check(
      `9. Journal/Timeline (${w}px): gutters and card gaps match Cozy within 1px`,
      leftOk && rightOk && gapOk && timelineMetrics.overflow <= 0 && timelineMetrics.outerScrollDiff <= 1 && timelineMetrics.hasFadeMask,
      JSON.stringify({ cozy: cozyMetrics, timeline: timelineMetrics }),
    );
  }

  // ── 10. Journal card footer matches Cozy card footer at 390px (height, padding, child order, deck labels) ──
  await size(390, 844, true);
  await evaluate(`localStorage.setItem('memex.density', 'cozy')`);
  await go('/everything?view=grid');
  await waitForCards();
  await sleep(250);
  const cozyFooter = await evaluate(`(() => {
    const lb = document.querySelector('.mc-grid .mc-card .mc-lb');
    const decked = document.querySelector('.mc-grid [data-item-key="link:ln-1"] .mc-lb');
    if (!lb) return null;
    const cs = getComputedStyle(lb);
    return {
      height: Number(lb.getBoundingClientRect().height.toFixed(2)),
      padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].join(' '),
      children: [...lb.children].map((c) => c.tagName.toLowerCase()),
      ln1Label: decked?.querySelector(':scope > span')?.textContent?.trim() ?? null,
    };
  })()`);

  await go('/everything?view=timeline');
  await sleep(400);
  const journalFooter = await evaluate(`(() => {
    const pick = (sel) => {
      const lb = document.querySelector(sel);
      if (!lb) return null;
      const cs = getComputedStyle(lb);
      return {
        height: Number(lb.getBoundingClientRect().height.toFixed(2)),
        padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].join(' '),
        children: [...lb.children].map((c) => c.tagName.toLowerCase()),
        label: lb.querySelector(':scope > span')?.textContent?.trim() ?? null,
      };
    };
    const link = pick('.jr-feed .jr-entry--picture .mc-lb, .jr-feed .jr-entry--link .mc-lb');
    const jot = pick('.jr-feed .jr-entry--jot:not(.is-held) .mc-lb');
    const task = pick('.jr-feed .jr-entry--task .mc-lb');
    const ln1 = pick('.jr-feed [data-item-key="link:ln-1"] .mc-lb');
    const danglingFiling = document.querySelectorAll('.jr-feed .jr-filing').length;
    return { link, jot, task, ln1, danglingFiling };
  })()`);

  const sameFooter = (a, b) =>
    Boolean(
      a &&
        b &&
        Math.abs(a.height - b.height) <= 0.5 &&
        a.padding === b.padding &&
        JSON.stringify(a.children) === JSON.stringify(b.children),
    );
  check(
    '10. Journal card footers (link, jot, task) match Cozy footer height, padding, child order & deck label at 390px',
    Boolean(
      cozyFooter &&
        sameFooter(cozyFooter, journalFooter.link) &&
        sameFooter(cozyFooter, journalFooter.jot) &&
        sameFooter(cozyFooter, journalFooter.task) &&
        journalFooter.danglingFiling === 0 &&
        (!cozyFooter.ln1Label || journalFooter.ln1?.label === cozyFooter.ln1Label),
    ),
    JSON.stringify({ cozy: cozyFooter, journal: journalFooter }),
  );

  // ── 11. Journal bottom input gap & bar height match Cozy within 1px at 390px (0px and 34px safe-area) ──
  await size(390, 844, true);
  await evaluate(`localStorage.setItem('memex.density', 'cozy')`);
  for (const safeBottom of [0, 34]) {
    await send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top: 0, left: 0, bottom: safeBottom, right: 0 },
    });
    const measureBottomBar = async (path, isTimeline) => {
      await go(path);
      if (isTimeline) await sleep(350);
      else {
        await waitForCards();
        await sleep(200);
      }
      return evaluate(`(() => {
        const vh = window.innerHeight;
        const bar = document.querySelector(${JSON.stringify(isTimeline ? '.mc-ev-timeline .mc-jr-composer' : '.mc-ev-page .mc-field.mc-ev-field')});
        const box = document.querySelector(${JSON.stringify(isTimeline ? '.mc-ev-timeline .jr-composer-field' : '.mc-ev-page .mc-ev-input-box')});
        if (!bar || !box) return null;
        const br = bar.getBoundingClientRect();
        const ir = box.getBoundingClientRect();
        return {
          barHeight: Number(br.height.toFixed(2)),
          barBottomGap: Number((vh - br.bottom).toFixed(2)),
          inputHeight: Number(ir.height.toFixed(2)),
          inputBottomGap: Number((vh - ir.bottom).toFixed(2)),
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          outerScrollY: Math.max(0, document.documentElement.scrollHeight - document.documentElement.clientHeight),
        };
      })()`);
    };
    const cozyBar = await measureBottomBar('/everything?view=grid', false);
    const journalBar = await measureBottomBar('/everything?view=timeline', true);
    const ok = Boolean(
      cozyBar &&
        journalBar &&
        Math.abs(journalBar.inputBottomGap - cozyBar.inputBottomGap) <= 1 &&
        Math.abs(journalBar.barBottomGap - cozyBar.barBottomGap) <= 1 &&
        Math.abs(journalBar.barHeight - cozyBar.barHeight) <= 1 &&
        journalBar.overflowX <= 0 &&
        journalBar.outerScrollY <= 1,
    );
    check(
      `11. Journal bottom input gap & bar height match Cozy at 390px (safe-area-bottom=${safeBottom}px)`,
      ok,
      JSON.stringify({ cozy: cozyBar, journal: journalBar }),
    );
  }
  await send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top: 0, left: 0, bottom: 0, right: 0 },
  });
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
try {
  rmSync(profile, { recursive: true, force: true });
} catch {
  /* closing */
}
process.exit(failed || relevantErrors.length ? 1 : 0);
