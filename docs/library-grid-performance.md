# Library grid performance

The Library's grid view (Cards, `/library`, `StreamPage` → `components/stream/MasonryLayout.tsx`) as rebuilt on 2026-11-12 (in the classic look; Memory Cards uses the same grid) to stay smooth with thousands of cards: why it was choppy, how it works now, the numbers, and how to measure it again.

## Why it was choppy

Measured on 2,435 items (the `large` fixture Library, below) before any change:

1. **Every card was in the DOM.** 2,433 grid cards, 40.5k DOM nodes, and `StreamPage` rebuilt every card's element on any state change (a keystroke, a toast, a selection).
2. **Picture boxes had no size until the picture loaded.** Each lazy image that arrived changed its card's height. A `ResizeObserver` then re-laid out the whole masonry: 2,433 `offsetHeight` reads, ~2,300 transform writes and a React re-render of every cell. In 4.5s of scrolling that happened 41 times (≈94,000 card style writes). It also made cards jump, which the browser's CLS metric doesn't see because cards move by `transform`.
3. **`loading="lazy"` inside the scroll area** waited until a picture was inside the scroller's visible box, so pictures loaded and resized in view.
4. **Mounting cost.** A ~500ms task on first render (1.2s in dev). Filter toggles and keystrokes re-filtered and re-rendered everything synchronously.
5. **The empty state showed while the first load was pending**, and the pinned-sites row popped in after it, pushing the page down.

Not causes: scroll listeners (there were none on the grid), date or URL parsing (already cheap or memoized), and `backdrop-filter`. Idle and second-pass scrolling over already-loaded cards ran at 60fps even with 40k nodes.

## How it works now

- **Virtualized masonry** (`MasonryLayout`, geometry in `src/utils/masonry.ts`). Every card gets a position from its measured height, or an estimate until measured. Only cards within a window around the viewport are mounted: 1 screen behind and 1.5 ahead in the direction of travel, with 800/1,400px floors for short phone screens. A layout pass over 2,400 cards is plain arithmetic (well under a millisecond), so nothing off screen touches the DOM. The scroll handler is passive and re-renders at most every quarter screen.
- **Leaps.** Dragged by the scroll rail a screen or more a frame (`scrollRailFeed.scrubbing`), nothing drawn beyond the screen is ever scrolled to, so only the screen and 120px around it are mounted, and no pictures are warmed, until the leaps have stopped for 140ms; then the full window comes back. At 20,046 cards a 250px drag in two seconds went from 36–48 dropped frames to 2 (2026-12-20). A wheel or a finger scrolls ahead of the page, so it always gets the full window.
- **Measured heights** come from one `ResizeObserver` (border-box sizes, no forced layout). Since 2026-12-19 a measurement marks only its own card dirty (one within 0.5px of the drawn height is skipped) and one `requestAnimationFrame` re-lays out once per frame; the old `flushSync` per measurement caused re-render storms at 20,000 cards ([`scale-20k.md`](scale-20k.md)). Since 2026-12-20 they're kept in IndexedDB (`src/utils/gridHeights.ts`, database `hypergarden-grid-heights`), one set per density and pixel width (so switching density or opening the Deck Builder and back finds each set again), read back at start for the widths this device used last, so returning from a note, Back/Forward, a reload or a new tab lands on real sizes. `sessionStorage` held them before and silently stopped saving past a few thousand cards (its ~5 MB quota). Each height is tied to a hash of its size token (content version, picture ratio, caption mode), and a stale one falls back to the estimate.
- **Estimates** (`src/utils/cardEstimates.ts`) follow the card anatomy: title lines and excerpt lines from text length, or picture height from the aspect ratio. Text cards land within a line.
- **Pictures reserve their box before they load** (`src/utils/imageRatios.ts`, `hooks/useImageRatio.ts`, `hooks/useShownRatio.ts`):
  - the aspect ratio is remembered in `localStorage` once seen, and guessed by source before that (YouTube 16:9, Pinterest 1.4, most others the 1.91:1 og:image);
  - the real ratio is read from the image header (`naturalWidth`) rather than waiting for `load`, and pictures up to 4 screens ahead are warmed in the background (10 at a time) so they know their size before their card mounts;
  - **a card only changes size while it's below the viewport.** A picture whose size arrives while its card is on screen or above it crops to its box (`object-fit: cover`, as before) until the card is below the screen again. Masonry would otherwise carry the change into the cards on screen;
  - pictures fade in over the card's neutral fill once decoded (`img.decode()`, so the fade never runs over blank pixels), over 450ms with a slow start and soft landing (opacity only; off under reduced motion), and load when their card mounts (no `loading="lazy"`; the window is the lazy loading). `decoding="async"` stays.
- **The first screen settles before it shows.** On a first visit the grid waits up to 450ms for on-screen pictures to report their size, then fades in (200ms).
- **Stable while scrolling** (2026-12-20, `feat/masonry-stability`). Shortest-column masonry places each card by the heights above it, so a height that changed (a card measured, a picture's size learned, words arriving) used to re-deal every card after it, and cards on screen jumped to other columns: 899 column hops in three seconds of scrolling up after a leap into the middle of 20,000 cards. Now:
  - **A card keeps its column once the reader reaches it.** Every card up to the last one in the render window is pinned to the column it was placed in (`pins` in `layoutFromHeights`, `pinThrough`), before that window first paints. A height change then moves only the cards under it, in its own column, never across. Cards beyond the window still take the shortest column, so the columns stay balanced where new cards are placed. Pins start afresh on a new width, column count, density or query; a card saved or deleted keeps every other card's column (`carryPins`); a new sort starts afresh.
  - **Per-column anchoring.** A change above the screen is taken up by that column's offset (`shifts`): each column holds its first card on screen still (`columnAnchors`, `holdAnchors`), so nothing on screen moves. The offsets ease back to 0 in proportion as the reader scrolls up (`easeShifts`): a column moves a pixel or so in a frame against its neighbours while the page moves 100px, and every column starts at the top when the top shows. This replaced moving the scroll offset by the first card's change, which could hold one column and shove the others. The browser's own anchoring is off for the grid (`overflow-anchor: none`), since it can't see transforms.
  - **An unmounted card is estimated at the size it will mount at.** `layoutRatio` and the size token use the picture's known ratio first, as a mounting card does (`useShownRatio`); they used the ratio last shown, so a card coming back from above mounted at another height.
  - Checked by a simulation in `src/utils/masonry.test.ts` (a big list scrolled down, then a leap and back up: 0 hops, 0 moves on screen) and in the browser by `scripts/check-masonry-stability.mjs` (below).
- **Scroll memory** per query (filters, search and sort): a new query starts at the top, while returning to the grid (closing a note, another page, a reload) or Back/Forward lands where you were.
- **Rendering.** Cards are `memo` components with stable handlers (`hooks/useStableCallback.ts`). Search filters the grid on a 120ms-debounced, deferred value and the palette on a deferred one, so the input never waits. A new set of results fades in from 0.35 opacity (220ms, Web Animations, off under reduced motion) instead of snapping.
- **Keyboard and selection.** DOM order is item order, so Tab order is unchanged, and the focused card stays mounted while scrolled away. ⌘A and Shift-click ranges use the grid's full order, mounted or not.
- **Loading.** A card-shaped skeleton replaces the empty state while the first load is pending, in exactly the grid's columns (2026-12-20): `CardsSkeleton` is an element with the grid's classes in the grid's place and works its columns out with the grid's own hook (`useGridGeometry` → `masonryGeometry`, the minimum column width from core `gridMinColumn`). It was a fixed CSS grid of 3 columns at 1100px and up, so a desktop's Compact grid (4–7 columns) jumped when the cards came. Both reserve 1.2 screens of height before they know their width, so a system scrollbar that takes room is already there when they measure. The pinned-sites row keeps its height while loading if the last visit had one.

## Numbers

Production bundle, headless Chrome 2× DPR at 1280×800, fresh profile (cold caches), 2,435 items, pictures served with a 60–700ms delay. `scripts/bench-grid.mjs`, two runs each, 2026-11-12:

| | Before | After |
|---|---|---|
| Scroll down at 3,000px/s | 6fps, 163–166 dropped frames / 3s, worst frame 217–233ms | **60fps, 0 dropped**, worst 17ms |
| Scroll down at 8,400px/s | 5–7fps, 166–168 dropped, worst 233–267ms | **60fps, 0 dropped**, worst 17ms |
| Scroll back up at 6,000px/s | 6–10fps, 156–169 dropped, worst 167–283ms | **60fps, 0 dropped**, worst 17ms |
| Long tasks while scrolling | 17–31 per run, longest 164–285ms | **0** |
| Cards moving on screen while scrolling | 41 full re-layouts in 4.5s (dev count) | **0** (also cold, and after a jump back up) |
| Blank frames during scroll | 0 | 0 |
| DOM nodes | 40,503 | 815 at rest, ≤1,581 while scrolling |
| Mounted cards | 2,433 | 30 at rest, ≤78 while scrolling |
| Load: longest task / total blocking | 534–539ms / 650–659ms | 92–95ms / 42–72ms |
| Load CLS | 0.071 | 0.056 first visit (shell, see below), 0.0002 after |
| Filter toggle: worst frame / long tasks | up to 433ms / up to 244ms | 17–33ms / none |
| Search keystroke (Event Timing, worst) | 152–176ms, long tasks up to 122ms | 40–48ms, none |

The remaining first-visit CLS comes from the app shell, not the grid: the sidebar's Inbox row appears once proposals load (it only shows while something is waiting, by design) and, on a browser's very first visit, the pinned-sites row.

**2026-11-17, Memory Cards only** (the classic look retired; same bench, `large` fixture, one run): scrolling at 3,000, 8,400 and 6,000px/s all **60fps, 0 dropped frames**, worst frame 17ms, 0 long tasks, 0 cards moving, 0 blank frames; ≤28 cards mounted; load: one 78ms task, 28ms total blocking, CLS 0.0006, 277 DOM nodes at rest; pill toggles 15–30ms to paint, worst frame 17–33ms; search keystroke worst 48ms, no long tasks. The Memory Cards grid has bigger cards (340px minimum column), so fewer are mounted than in the classic numbers above.

**2026-12-20, 20,046 cards, stable columns** (`feat/masonry-stability`, `bench-grid.mjs` beside the same build of `main`): scrolling at 3,000, 8,400 and 6,000px/s all **60fps, 0 dropped frames**, worst frame 17ms, 0 long tasks, 0 cards moving, 0 blank frames, ≤75 cards mounted, the same as before. `check-masonry-stability.mjs`: column hops scrolling up after a leap 899 → 0, slow scroll up 139 → 0, fast scroll up 95 → 0; cards moving on screen 404 → 0 (only the 1–2px easing on the way up).

**2026-12-19, 20,046 cards** (`large:20000`; the whole comparison is in [`scale-20k.md`](scale-20k.md) → Numbers): scrolling at 3,000, 8,400 and 6,000px/s all **60fps, 0 dropped frames** (were 16, 11 and 41–43fps), worst frame 17ms, 0 long tasks, 0 cards moving; ≤75 cards mounted; load: 3 long tasks, longest 193–197ms, 254–277ms total blocking (was 2,424–2,454ms); Loose toggles 21–52ms to paint, no long tasks; search keystroke worst 32–48ms, no long tasks.

## Measuring again

```bash
# Dev, by eye: the whole app on 2,400 generated items (or large:5000)
VITE_MEMEX_FIXTURES=large npm run dev

# A production bundle on the same data (local only; deploys build in production mode and never use fixtures)
VITE_MEMEX_FIXTURES=large npx vite build --mode bench --outDir /tmp/memex-bench
npx vite preview --outDir /tmp/memex-bench --port 4173
node scripts/bench-grid.mjs http://localhost:4173/everything?view=grid

# 20,000 cards, and a first load's progress in slow pages (docs/scale-20k.md)
VITE_MEMEX_FIXTURES=large:20000 npx vite build --mode bench --outDir /tmp/memex-bench
VITE_MEMEX_FIXTURES=large:20000 VITE_MEMEX_FIXTURE_PAGE_MS=700 npm run dev
```

Stability and the placeholder (exits 1 on a column hop, a card moving on screen, or a placeholder whose columns differ from the grid's at 375–1728px in Compact and Cozy):

```bash
VITE_MEMEX_FIXTURES=large:20000 npx vite build --mode bench --outDir /tmp/memex-bench
npx vite preview --outDir /tmp/memex-bench --port 4173
VITE_MEMEX_FIXTURES=large:3000 VITE_MEMEX_FIXTURE_PAGE_MS=700 npx vite build --mode bench --outDir /tmp/memex-skel
npx vite preview --outDir /tmp/memex-skel --port 4175
SKELETON=http://localhost:4175 node scripts/check-masonry-stability.mjs http://localhost:4173
```

The bench also measures a hard refresh (the app's IndexedDB copy read back, then a delta); `HYDRATE=0` skips it.

The fixture photos live in `scripts/fixture-images/` and are served only by the dev and preview servers (`vite.config.ts`). Never point the benchmark at a signed-in production account.

## Choices Ryan can reverse

- **Cropping instead of moving.** A picture whose real size arrives while its card is on screen keeps its reserved box and crops until the card is next below the screen. The alternative is a visible jump. Storing image dimensions at capture (below) makes this rare.
- **The first-visit wait.** Up to 450ms of blank grid on a first visit, so the first screen appears settled. Remove `isPending` in `StreamPage` to show cards at once and let them settle in view.
- **Scrollbar gutter.** `scrollbar-gutter: stable` on the grid's scroller. Invisible with macOS overlay scrollbars; with always-on scrollbars it reserves the gutter even when the results fit.
- **Pinned columns** (2026-12-20). A card never changes column once reached; the price is columns that can end a little uneven where the estimates were far off, and a column easing a pixel or so a frame on the way up after a leap. To go back to free placement, stop passing `pins` to `layoutFromHeights` in `MasonryLayout`.
- **The placeholder and grid reserve 1.2 screens before measuring.** With always-on scrollbars a library shorter than a screen measures once with the scrollbar, then once without (one reflow); a big one measures right the first time.

## Next

- **Store picture dimensions at capture.** Adding `preview_image_width` / `preview_image_height` to `links` (additive), written by memex-scraper, would make every picture's box exact from the first frame on every device, so nothing would ever need to crop or settle. It needs a migration, a scraper deploy and (optionally) a backfill, which needs Ryan's go-ahead.
- ~~**Read past 1,000 rows.**~~ Done 2026-11-19. Every full-list read in `@memex/core/supabase` (links, notes, tasks, jots, space memberships) now pages with `.range()` through `selectAllPages` (`supabase/paging.ts`: exact count on the first page, then as many pages as it takes, whatever the server's `max_rows`). Tested against a fake PostgREST with a row cap (`supabase/paging.test.ts`).
- **The List layout isn't virtualized.** It still renders every row. Fine at hundreds of items; at thousands it wants the same treatment (rows are uniform, so it's simpler).
