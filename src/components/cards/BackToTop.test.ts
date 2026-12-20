import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Back to top (BackToTop.tsx). Source checks, since the node test
 * environment has no DOM to render in; the rules themselves are in
 * backToTopRules.test.ts, and check-everything.mjs → top tries the real
 * thing in a browser (where it sits, Enter, reduced motion, the builder, a
 * phone's bars).
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const button = read('./BackToTop.tsx');
const shell = read('../MemexShell.tsx');
const deck = read('../decks/DeckView.tsx');
const layout = read('../../styles/cards/shell.css');
const look = read('../../styles/hypergarden/backtop.css');
const looks = read('../../styles/hypergarden/index.ts');

/** The rule for `selector` in `css` (its declarations), or '' if there's none. */
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
};
/** The body of the first `@media (query) {…}` block that holds `selector`. */
const mediaWith = (css: string, query: string, selector: string) =>
  css
    .split(`@media ${query} {`)
    .slice(1)
    .find((block) => block.includes(selector)) ?? '';

describe('Back to top, for everyone', () => {
  it('is named “Back to top”, its arrow hidden from screen readers', () => {
    expect(button).toContain('aria-label="Back to top"');
    expect(button).toContain('title="Back to top"');
    expect(button).toMatch(/import \{ ArrowUp \} from 'lucide-react'/);
    expect(button).toContain('<ArrowUp aria-hidden="true" />');
    expect(button).toContain('type="button"');
  });

  it('is out of the tab order and hidden from screen readers while it isn’t shown', () => {
    expect(button).toContain('inert={!shown}');
    expect(button).toContain('aria-hidden={shown ? undefined : true}');
    expect(button).toContain('tabIndex={shown ? undefined : -1}');
    // …and takes no clicks or space on the screen
    expect(rule(layout, '.mc-back-top')).toMatch(/visibility: hidden;[\s\S]*pointer-events: none;/);
    expect(rule(layout, '.mc-back-top.is-shown')).toMatch(/visibility: visible;[\s\S]*pointer-events: auto;/);
  });

  it('leaves focus at the top of the page: the heading, or the page itself', () => {
    expect(button).toContain(`querySelector<HTMLElement>('.mc-page h1[tabindex="-1"]')`);
    expect(button).toContain('(heading ?? el).focus({ preventScroll: true })');
    // A deck's page has a heading to land on too
    expect(deck).toMatch(/<h1 id=\{`deck-\$\{deck\.id\}`\} className="mc-deck-name" tabIndex=\{-1\}>/);
    // Going while it has focus doesn't drop focus on the floor
    expect(button).toContain('if (!next && document.activeElement === button.current) el.focus({ preventScroll: true });');
  });
});

describe('Back to top, for scrolling', () => {
  it('listens passively and reads the scroll once a frame', () => {
    expect(button).toContain(`el.addEventListener('scroll', schedule, { passive: true })`);
    expect(button).toContain(`window.addEventListener('scroll', schedule, { passive: true })`);
    expect(button).toContain(`window.addEventListener('resize', schedule, { passive: true })`);
    expect(button).toContain('if (!frame) frame = requestAnimationFrame(measure)');
    expect(button).toContain('cancelAnimationFrame(frame)');
    // React hears only when it shows or goes
    expect(button).toContain('if (next === shownRef.current) return;');
  });

  it('follows reduced motion, and from far away jumps before it glides', () => {
    expect(button).toContain(`'(prefers-reduced-motion: reduce)'`);
    expect(button).toContain('planBackToTop(scrollTopOf(el), viewport, window.matchMedia(REDUCED_MOTION).matches)');
    expect(button).toContain(`area.scrollTo({ top: plan.jumpTo, behavior: 'instant' })`);
    expect(button).toContain('area.scrollTo({ top: 0, behavior: plan.behavior })');
    // The settle plays only for those who don't ask for less motion; going is one frame for everyone
    expect(look).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*html:root\[data-hg\] \.mc-back-top\.is-shown \{\s*animation: hg-eink-settle/);
    expect(look.match(/animation:/g)).toHaveLength(1);
  });

  it('watches the shell’s scroll area, and the window', () => {
    expect(shell).toContain(`import BackToTop from './cards/BackToTop';`);
    expect(shell).toContain('<BackToTop scroller={mainRef} />');
    expect(button).toContain('document.scrollingElement');
  });
});

describe('Back to top, out of the way', () => {
  it('sits bottom right, under the bars and menus', () => {
    const base = rule(layout, '.mc-back-top');
    expect(base).toContain('position: fixed;');
    expect(base).toContain('right: calc(var(--mc-back-top-right) + env(safe-area-inset-right));');
    expect(base).toContain('bottom: calc(var(--mc-back-top-bottom) + env(safe-area-inset-bottom));');
    expect(base).toContain('z-index: calc(var(--mc-z-bar) - 1);');
  });

  it('keeps where it stands on the shell (inset and size), so the scroll rail above it keeps clear too', () => {
    // Its size, as backtop.css draws it: 40px, 44px on a phone
    expect(layout).toMatch(/\.mc-shell \{\s*--mc-back-top-right: 24px;\s*--mc-back-top-bottom: 24px;\s*--mc-back-top-size: 40px;\s*\}/);
    expect(layout).toMatch(/@media \(max-width: 760px\) \{\s*\.mc-shell \{\s*--mc-back-top-right: 16px;\s*--mc-back-top-bottom: 16px;\s*--mc-back-top-size: var\(--mc-hit\);/);
  });

  it('moves left of the Deck Builder’s panel, and above the selection bar, on a desktop', () => {
    const desktop = mediaWith(layout, '(min-width: 761px)', '.mc-shell:has(.mc-builder-panel) {');
    expect(rule(desktop, '.mc-shell:has(.mc-builder-panel)')).toContain('--mc-back-top-right: calc(48px + var(--mc-builder-w));');
    expect(rule(desktop, '.mc-shell:has(.mc-selbar)')).toContain('--mc-back-top-bottom: 84px;');
  });

  it('stays clear of a phone’s search field, the builder’s tray, the selection bar and the +', () => {
    const phone = mediaWith(layout, '(max-width: 760px)', '.mc-shell:has(.mc-phone-plus) {');
    expect(rule(phone, '.mc-shell:has(.mc-ev-page)')).toContain('calc(var(--mc-phone-bar) + 12px)');
    expect(rule(phone, '.mc-shell:has(.mc-ev-page .mc-builder-tray)')).toContain('calc(var(--mc-phone-bar) + var(--mc-builder-tray-h) + 16px)');
    expect(rule(phone, '.mc-shell:has(.mc-ev-page .mc-selbar)')).toContain('calc(var(--mc-phone-bar) + 66px)');
    expect(rule(phone, '.mc-shell:has(.mc-ev-page .mc-selbar):has(.mc-ev-page .mc-builder-tray)')).toContain('calc(var(--mc-phone-bar) + 142px)');
    expect(rule(phone, '.mc-shell:has(.mc-phone-plus)')).toContain('--mc-back-top-bottom: 78px;');
    const hidden = mediaWith(layout, '(max-width: 760px)', 'html.has-keyboard .mc-back-top.is-shown');
    expect(hidden).toMatch(/\.mc-shell:has\(\.mc-builder-tray\.is-expanded\) \.mc-back-top\.is-shown,\s*html\.has-keyboard \.mc-back-top\.is-shown \{\s*visibility: hidden;/);
  });

  it('has no Back to top in the Timeline, which scrolls its own feed', () => {
    expect(rule(layout, '.mc-shell:has(.mc-ev-page.is-timeline) .mc-back-top.is-shown')).toContain('visibility: hidden;');
  });
});

describe('Back to top, in the HyperGarden look', () => {
  it('is loaded with the rest of the look', () => {
    expect(looks).toContain(`import './backtop.css';`);
  });

  it('wears the shared hairline and a soft lift, never a hard offset shadow, and nothing moves on hover or press', () => {
    expect(rule(look, '  & .mc-rb.mc-back-top')).toContain('box-shadow: var(--mc-sh-pop);');
    expect(look).toContain('0 0 0 var(--sc-hair) var(--sc-line-3)');
    // A hard offset: a shadow moved sideways or down with no blur
    expect(look).not.toMatch(/box-shadow:[^;]*\b[1-9]\d*px [1-9]\d*px 0(px)? /);
    expect(look.match(/transform: none;/g)).toHaveLength(2);
    expect(look).toContain('transition: none;');
  });

  it('is 40px to a pointer and 44px to a finger, with the one focus ring', () => {
    expect(rule(look, '  & .mc-rb.mc-back-top')).toMatch(/width: 40px;\s*height: 40px;/);
    expect(look).toMatch(/@media \(max-width: 760px\) \{\s*& \.mc-rb\.mc-back-top \{\s*width: var\(--mc-hit\);\s*height: var\(--mc-hit\);/);
    expect(look).toMatch(/\.mc-rb\.mc-back-top:focus-visible \{\s*box-shadow:\s*0 0 0 1px var\(--sc-blue-line\)/);
  });
});
