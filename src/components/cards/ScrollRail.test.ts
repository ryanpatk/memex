import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RAIL_THUMB, RAIL_WIDTH } from './ScrollRail';

/*
 * The scroll rail (ScrollRail.tsx). Source checks, since the node test
 * environment has no DOM to render in; its arithmetic is tested in
 * scrollRailRules.test.ts, and check-everything.mjs → rail tries the real
 * thing in a browser (where it sits, hover, a press, a drag, the keys, light
 * and dark, a phone).
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const rail = read('./ScrollRail.tsx');
const feed = read('./scrollRailFeed.ts');
const shell = read('../MemexShell.tsx');
const stream = read('../../pages/StreamPage.tsx');
const masonry = read('../stream/MasonryLayout.tsx');
const deck = read('../decks/DeckView.tsx');
const toRead = read('../toread/ToReadView.tsx');
const layout = read('../../styles/cards/shell.css');
const look = read('../../styles/hypergarden/rail.css');
const looks = read('../../styles/hypergarden/index.ts');

/** The rule for `selector` in `css` (its declarations), or '' if there's none. */
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};

describe('the scroll rail, for everyone', () => {
  it('is a slider, named, with its value and the date read out', () => {
    expect(rail).toContain('role="slider"');
    expect(rail).toContain('aria-label="Scroll through the cards"');
    expect(rail).toContain('aria-orientation="vertical"');
    expect(rail).toContain('aria-valuemin={0}');
    expect(rail).toContain('aria-valuemax={100}');
    expect(rail).toContain(`track.setAttribute('aria-valuenow', String(now))`);
    expect(rail).toContain(`track.setAttribute('aria-valuetext', valueText)`);
    // What it draws is decoration to a screen reader: the value says it
    expect(rail).toContain('<ol ref={ticksRef} className="mc-rail-ticks" aria-hidden="true" />');
    expect(rail).toContain('<div ref={pillRef} className="mc-rail-pill" aria-hidden="true">');
  });

  it('works from the keyboard: arrows a period, Page Up/Down a screen, Home and End the ends', () => {
    for (const key of ['Home', 'End', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp']) expect(rail).toContain(`case '${key}':`);
    expect(rail).toContain('target = periodStep(1) ?? top + nudge;');
    expect(rail).toContain('target = periodStep(-1) ?? top - nudge;');
    expect(rail).toContain('event.preventDefault();');
  });

  it('is out of the tab order and hidden from screen readers while it isn’t shown', () => {
    expect(rail).toContain('inert={!shown}');
    expect(rail).toContain('aria-hidden={shown ? undefined : true}');
    expect(rail).toContain('tabIndex={shown ? 0 : -1}');
    expect(rule(layout, '.mc-rail')).toMatch(/visibility: hidden;\s*pointer-events: none;/);
    expect(rule(layout, '.mc-rail.is-shown')).toMatch(/visibility: visible;\s*pointer-events: auto;/);
  });
});

describe('the scroll rail, for scrolling 20,000 cards', () => {
  it('listens passively, works once a frame, and writes transforms, not React state', () => {
    expect(rail).toContain(`el.addEventListener('scroll', onScroll, { passive: true })`);
    expect(rail).toContain('if (!st.frame) st.frame = requestAnimationFrame(frame);');
    expect(rail).toContain('cancelAnimationFrame(st.frame)');
    expect(rail).toContain('thumb.style.transform = `translate3d(0, ');
    expect(rail).toContain('pill.style.transform = `translate3d(0, ');
    // React hears only when the rail comes or goes: the marks move with the scroll
    const paint = rail.slice(rail.indexOf('const focusLens = '), rail.indexOf('const frame = () => {'));
    expect(paint).not.toMatch(/set(Shown|Dated)\(/);
    expect(rail.match(/useState/g)).toHaveLength(3);
    // No element comes or goes, and no class changes, on a scroll's frame
    expect(paint.slice(0, paint.indexOf('const setAwake'))).not.toMatch(/createElement|append\(|remove\(|classList|className/);
    expect(paint).toContain('mark.li.style.opacity = markOpacity(y - thumbY).toFixed(3);');
    // Where a drag puts the page isn't read back from it (that would lay it out again)
    expect(rail).toContain('const top = (st.dragging ? scrub() : null) ?? el.scrollTop;');
  });

  it('works out the periods when the order changes, places ticks when the cards move (at most every 200ms), and finds the date by binary search', () => {
    expect(rail).toContain('railTimeline(order.count, order.dateAt, st.height, format)');
    expect(rail).toContain('const PLACE_EVERY_MS = 200;');
    // The same marks while it scrolls: others are chosen only at rest, or for another list
    expect(rail).toContain('if (st.marksDue && (!st.awake || ');
    expect(rail).toContain('if (st.placeTimer) return;');
    expect(rail).toContain('indexAt(order.count, place.topAt, top + st.lead - st.containerTop)');
  });

  it('jumps on a press, however quick, and scrubs a drag with the pointer held, selecting nothing', () => {
    expect(rail).toContain('track.setPointerCapture(event.pointerId);');
    expect(rail).toContain(`document.documentElement.classList.add('mc-rail-scrubbing');`);
    expect(rail).toMatch(/\/\/ The press jumps at once, however quick the click\s*scrub\(\);/);
    expect(rail).toMatch(/\/\/ A move still waiting for its frame lands first\s*if \(st\.shown\) scrub\(\);/);
    expect(layout).toMatch(/html\.mc-rail-scrubbing,\s*html\.mc-rail-scrubbing \* \{\s*-webkit-user-select: none;\s*user-select: none;/);
    // A finger takes the thumb or its pill only; the rest of the edge still scrolls the page
    expect(rail).toContain(`if (event.pointerType === 'touch' && hold === 'track') return;`);
  });

  it('takes its date pill as a handle: no jump at the grab, and nothing under it is pressed or clicked', () => {
    expect(rail).toContain(`const hold = target && pill.contains(target) ? 'pill' : target && thumb.contains(target) ? 'thumb' : 'track';`);
    expect(rail).toContain('st.grab = railGrab(hold, event.clientY - rect.top - thumbTop, RAIL_THUMB);');
    expect(rail).toMatch(/scrub\(\);\s*\} else \{[^}]*st\.pointerY = NaN;\s*engage\(\);/);
    expect(rail).toContain(`if (hold === 'pill') event.stopPropagation();`);
    expect(rail).toContain(`pill.addEventListener('click', swallow);`);
    expect(rail).toContain(`pill.removeEventListener('click', swallow);`);
  });

  it('is even until it is taken, then zooms in, and out again when let go', () => {
    // A press on the bare rail stays a press until it moves: nothing glides away from it
    expect(rail).toMatch(/st\.pressedAt = st\.pointerY;[^}]*st\.lens = \{ anchor: 0, strength: 0 \};/);
    expect(rail).toContain('if (Math.abs(y - st.pressedAt) < DRAG_FROM) return;');
    // The drag's own fisheye is whole from the first pixel; only what is drawn takes its time
    expect(rail).toContain('st.lens = { anchor: fractionOf(el.scrollTop, st.max), at: st.visual, strength: st.strength };');
    expect(rail).toContain('st.zoomMs = st.still ? 0 : zoomed ? ZOOM_IN_MS : ZOOM_OUT_MS;');
    expect(rail).toContain('zoomTo(false);');
    // The band and the pill's lift move by transform alone
    expect(rail).toContain('scaleY(${(height / BAND_HEIGHT).toFixed(4)})');
    expect(rail).toContain('const lift = st.still ? 0 : st.zoom;');
    expect(rule(look, '  & .mc-rail-band')).toMatch(/height: 100px;[^}]*transform-origin: 0 0;/);
    expect(rule(look, '  & .mc-rail-band')).toContain('opacity: 0;');
    expect(rail).toContain('const BAND_HEIGHT = 100;');
  });

  it('holds the fisheye still for a drag, through the same curve the marks are drawn by', () => {
    expect(rail).toContain('const top = scrollAt(visualToLinear(st.visual, st.lens.anchor, st.lens.strength, st.lens.at), st.max);');
    expect(rail).toContain('const goal = st.zoomed ? linearToVisual(mark.t, anchor, strength, at) : mark.t;');
    // Held, the notch and the pill are where the pointer is, whatever the page does
    expect(rail).toContain('st.visual = fractionAt(st.pointerY, st.height, RAIL_THUMB, st.grab);');
  });

  it('has the grid draw only the screen while it leaps, and the rest once it slows', () => {
    expect(rail).toContain('scrollRailFeed.scrubbing = true;');
    expect(rail.match(/scrollRailFeed\.scrubbing = false;/g)).toHaveLength(2);
    expect(masonry).toContain('const leaps = scrollRailFeed.scrubbing && prev.height > 0 && moved >= next.height;');
    expect(masonry).toContain('if (!onPrefetch || leaping || layout.y.length === 0) return;');
  });

  it('is published by Everything’s grid (dated by the sort), a deck (dated while it runs by date) and To-Read (position only)', () => {
    expect(masonry).toContain('onLayout?: (layout: MasonryResult, container: HTMLDivElement) => void;');
    expect(stream).toContain('onLayout={onGridLayout}');
    expect(stream).toContain('const railDate = railDating(sort);');
    expect(stream).toContain(`if (view !== 'grid' || readShown || openNoteItem) return null;`);
    expect(stream).toContain('if (!railDate) return { count: keys.length, dateAt: null };');
    expect(stream).toContain('tops ??= monotoneTops(layout.y);');
    expect(deck).toContain('dateAt: isChronological(times.length, dateAt) ? dateAt : null');
    expect(deck).toContain(`useScrollRailRows(listRef, ':scope > li', railOrder);`);
    expect(toRead).toContain('dateAt: null');
    expect(toRead).toContain(`useScrollRailRows(sectionRef, '.mc-deck-row', railOrder);`);
    // The latest page to publish leads; one with nothing to show can't clear another's
    expect(feed).toContain('for (const [key, entry] of pages) if (entry.order) found = key;');
  });

  it('lives in the shell beside Back to top', () => {
    expect(shell).toContain(`import ScrollRail from './cards/ScrollRail';`);
    expect(shell).toMatch(/<ScrollRail scroller=\{mainRef\} \/>\s*<BackToTop scroller=\{mainRef\} \/>/);
  });
});

describe('the scroll rail, out of the way', () => {
  it('runs from under the sticky head to above Back to top’s corner, whether or not the button shows', () => {
    const base = rule(layout, '.mc-rail');
    expect(base).toContain('position: fixed;');
    expect(base).toContain('top: var(--mc-rail-top, 16px);');
    expect(base).toContain('bottom: calc(var(--mc-back-top-bottom) + var(--mc-back-top-size) + 16px + env(safe-area-inset-bottom));');
    expect(base).toContain('z-index: calc(var(--mc-z-bar) - 1);');
    expect(rail).toContain(`const STICKY_HEADS = '.mc-ev-head';`);
  });

  it('stands in the gutter, 24px wide, or just left of the Deck Builder’s panel', () => {
    expect(RAIL_WIDTH).toBe(24);
    expect(RAIL_THUMB).toBe(24);
    expect(rule(layout, '.mc-rail')).toContain('width: var(--mc-rail-w, 24px);');
    expect(rail).toContain(`const BUILDER = '.mc-builder-panel';`);
    expect(rail).toContain(`root.style.setProperty('--mc-rail-x', `);
    expect(rule(look, '  & .mc-rail-thumb')).toContain('height: 24px;');
  });

  it('on a phone: on the very edge, only the thumb and its pill take a touch, and not over the keyboard or the opened tray', () => {
    expect(layout).toMatch(/\.mc-rail \{\s*left: auto;\s*right: calc\(2px \+ env\(safe-area-inset-right\)\);/);
    expect(layout).toMatch(/\.mc-rail\.is-shown\.is-active \.mc-rail-thumb,\s*\.mc-rail\.is-shown\.is-active \.mc-rail-pill \{\s*pointer-events: auto;/);
    expect(layout).toMatch(/\.mc-shell:has\(\.mc-builder-tray\.is-expanded\) \.mc-rail\.is-shown,\s*html\.has-keyboard \.mc-rail\.is-shown \{\s*visibility: hidden;/);
    // 44px to a finger
    expect(look).toContain('inset: -10px -2px -10px -40px;');
  });

  it('hides the system’s scrollbars only where they float over the page (no shift)', () => {
    expect(rail).toContain(`if (!el.classList.contains('has-rail')) st.overlay = el.offsetWidth - el.clientWidth === 0;`);
    expect(rail).toContain(`el.classList.toggle('has-rail', next && st.overlay);`);
    expect(rule(layout, '.mc-shell-main.has-rail')).toContain('scrollbar-width: none;');
  });
});

describe('the scroll rail, in the HyperGarden look', () => {
  it('is loaded with the rest of the look', () => {
    expect(looks).toContain(`import './rail.css';`);
  });

  it('is quiet at rest: no labels or pill, a faint blue notch', () => {
    expect(rule(look, '  & .mc-rail-label')).toMatch(/opacity: 0;\s*visibility: hidden;/);
    expect(rule(look, '  & .mc-rail-pill')).toMatch(/opacity: 0;\s*visibility: hidden;/);
    expect(rule(look, '  & .mc-rail-thumb')).toContain('background: var(--sc-blue-ink);');
    expect(rule(look, '  & .mc-rail-thumb')).toContain('opacity: 0.65;');
  });

  it('wakes into Geist Mono labels and a hairline pill with a soft lift, never a hard offset shadow', () => {
    expect(rule(look, '  & .mc-rail-label')).toContain('font: 400 10.5px / 1.2 var(--sc-mono);');
    expect(rule(look, '  & .mc-rail-pill')).toContain('font: 500 12px / 1 var(--sc-mono);');
    expect(look).toContain('0 0 0 var(--sc-hair) var(--sc-line-2),\n      var(--mc-sh-pop);');
    expect(look).not.toMatch(/box-shadow:[^;]*\b[1-9]\d*px [1-9]\d*px 0(px)? /);
    // Scrolling, only the pill speaks; the names come in hand, with no box or lift of their own
    expect(look).toMatch(/& \.mc-rail\.is-open \.mc-rail-label,\s*& \.mc-rail\.is-active \.mc-rail-pill \{\s*opacity: 1;\s*visibility: visible;/);
    expect(look).not.toMatch(/is-active \.mc-rail-label/);
    expect(rule(look, '  & .mc-rail-label')).not.toContain('box-shadow');
    expect(rule(look, '  & .mc-rail-label')).toContain('color: var(--sc-ink-3);');
  });

  it('makes the awake pill a handle: a grip, a hand to grab, the blue only under the pointer; at rest it takes nothing', () => {
    expect(rule(look, '  & .mc-rail-pill')).toContain('pointer-events: none;');
    expect(rule(look, '  & .mc-rail-pill')).toContain('--mc-rail-grip: var(--sc-ink-3);');
    expect(rule(look, '  & .mc-rail-pill::before')).toContain('radial-gradient(circle, var(--mc-rail-grip)');
    expect(look).toMatch(/& \.mc-rail\.is-active \.mc-rail-pill \{\s*pointer-events: auto;\s*touch-action: none;\s*cursor: grab;/);
    expect(look).toMatch(/& \.mc-rail\.is-active \.mc-rail-pill:hover,\s*& \.mc-rail\.is-dragging \.mc-rail-pill \{\s*--mc-rail-grip: var\(--sc-blue-ink\);/);
    expect(look).toMatch(/& \.mc-rail\.is-dragging \.mc-rail-pill \{\s*cursor: grabbing;/);
  });

  it('settles in the e-ink steps only for those who don’t ask for less motion; only opacity moves', () => {
    const motion = look.slice(look.indexOf('@media (prefers-reduced-motion: no-preference)'));
    expect(motion).toContain('opacity var(--hg-settle) var(--hg-settle-steps)');
    expect(look.slice(0, look.indexOf('@media (prefers-reduced-motion: no-preference)'))).not.toContain('transition');
    // Nothing that moves has a transition on it: it would trail the scroll, or step
    expect(look).not.toMatch(/transition:[^;]*\b(all|top|left|width|height|transform)\b/);
  });
});
