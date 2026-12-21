# HyperGarden

memex is now **HyperGarden**: a hyperlink, hypertext garden. Two things at once: the speed and scale of digital information, and the warmth of tending your own small garden of links, thoughts and findings. Every word a person reads says HyperGarden; package names (`@memex/core`), storage keys, API paths, the domain and the deployment keep `memex`, so nothing saved or linked breaks.

It grew from the speed explorations ([`design/explorations/speed-combined`](../explorations/speed-combined/README.md)): Combined's cards, hairlines, corners and type, retuned to cool e-ink paper, with a wordmark in royal blue, one layout and a reading list.

## Principles

- **As little design as possible** (Dieter Rams). Chrome recedes; your links, notes and reading list are the hero. Every pixel earns its place.
- **One accent.** Royal blue is the only colour that means "press me", "on" or "focus". Everything else is a cool grey ramp. Spaces' and decks' own colours stay on label strips, pills, dots and fills, never a band along a card's edge.
- **Paper, not glass.** Low-glare e-ink grounds, white-ish cards with one hairline edge, no blur, no frosted bars, no hard offset shadows, no bottom ledges.
- **Crisp type.** Inter for words, Geist Mono for values (counts, hosts, dates, save state).

## Files

| File | What |
| --- | --- |
| [`src/styles/hypergarden/tokens.css`](../../src/styles/hypergarden/tokens.css) | `--sc-*` palette and rules, mapped onto every `--mc-*` token the app reads |
| [`tokens.ts`](../../src/styles/hypergarden/tokens.ts), [`tokens.test.ts`](../../src/styles/hypergarden/tokens.test.ts) | The palette as data; the test fails if it drifts from the CSS, a text pair drops under WCAG AA, or a corner is written by hand |
| [`canvas-eink.css`](../../src/styles/hypergarden/canvas-eink.css) | The default canvas: bare paper |
| [`breath.css`](../../src/styles/hypergarden/breath.css), [`src/components/ui/Breath.tsx`](../../src/components/ui/Breath.tsx), [`src/utils/dither.ts`](../../src/utils/dither.ts) | The dithered light on it, and its breathing |
| [`skin.css`](../../src/styles/hypergarden/skin.css), [`options.css`](../../src/styles/hypergarden/options.css) | Component rules a token can't express; the + inside the search field |
| [`eink.css`](../../src/styles/hypergarden/eink.css), [`src/utils/eink.ts`](../../src/utils/eink.ts) | The e-ink transition system |
| [`brand.css`](../../src/styles/hypergarden/brand.css), [`src/components/ui/Wordmark.tsx`](../../src/components/ui/Wordmark.tsx), [`src/constants/brand.ts`](../../src/constants/brand.ts) | The wordmark, the name, page titles, the HG monogram for icons |
| [`unified.css`](../../src/styles/hypergarden/unified.css), [`toread.css`](../../src/styles/hypergarden/toread.css), [`notes.css`](../../src/styles/hypergarden/notes.css) | One layout, To-Read, the Notes editor |

Everything is scoped to `html[data-hg]`, which [`index.html`](../../index.html) sets so the first frame wears it. `data-sc-plus="filled"` there puts the + inside the search field.

## Colour

| | Light | Dark |
| --- | --- | --- |
| Ground (e-ink) | `#eff1f4` | `#111318` |
| Card surface (paper) | `#fafbfd` | `#181b21` |
| Well, pressed | `#e7e9ee` | `#1f2229` |
| Ink | `#111318` | `#eceef2` |
| Second ink | `#4e5565` | `#a9b0bd` |
| Third ink | `#5d6473` | `#9aa1b0` |
| Royal blue (fill, white words) | `#0135e1` | `#2f5ff5` |
| Hover / pressed | `#002fcc` / `#0027a8` | `#2753e0` / `#1f47c9` |
| Blue as words, focus line | `#0135e1` | `#7d9bff` |
| "On" tint | `#e8edfe` | `#142554` |

Every text pair is at least 4.5:1 on the ground and on a card, in both themes (`tokens.test.ts` checks it): ink 17.9:1, second ink 7.2:1, blue words 7.8:1 on paper; white on the dark fill 5.15:1. Hover makes a fill darker, so contrast rises. Hairlines are alpha (`#14171c1f` light, `#ffffff1c` dark), so one line reads the same on the ground and on a card.

**Corners** nest: 4px holds (card, field, panel, sheet), 3px stands alone (button, chip), 2px sits inside (picture, menu row, the + key), 1px marks (dots). **One card edge** (`--sc-edge`) is worn by every card-like surface: cards, deck tiles, a deck, the builder, To-Read, a note.

## Canvas

Bare e-ink paper with **dithered light** on it: soft pools of royal blue off the top right corner, low right and left of centre, printed the way an e-ink panel or a Risograph prints them. Every pixel is inked or bare, never a shade between; where the light is stronger, more of them are inked. (Until 2026-12-20 it was a 1px dot screen on a 4px grid over smooth gradients.)

- **The screen** is an ordered 8×8 Bayer matrix ([`dither.ts`](../../src/utils/dither.ts)): an even weave that opens up as the light falls off. Blue noise was tried beside it and read as TV static at this size. At most half the pixels are ever inked (a clean checkerboard; past that the paper becomes the dots), and a small toe is taken off everywhere, so a pool ends in bare paper instead of trailing a sparse dot grid across the page.
- **One dither pixel is about one CSS pixel** and always a whole number of the screen's own (2 on a Retina screen, 1 at 1× and 1.25×, 2 at 1.5×), scaled with `image-rendering: pixelated`, so it is never blurred.
- **Light:** royal blue `#0135e1` at 15%, and a second plate of warm paper white (`#ffe9c7` at 60%) low on the left and faintly at the top, its dots in the blue's gaps. **Dark:** one ink, midnight royal `#4468f5` at 19%, no warm plate: a pale dot on ink turns chalky long before a blue one on paper does.
- **Contrast is held at the worst pixel**, not the average ([`dither.test.ts`](../../src/utils/dither.test.ts)): on a fully inked one the second ink is 5.10:1 in light and 7.05:1 in dark, the wordmark 5.52:1 and 5.86:1. The third ink is 4.05:1 on an inked pixel in light, so the few labels that sat on bare canvas in it (list label and count, the hero's superscript, the Inbox column heads) use the second.

**It breathes**, slowly and in place. `Breath.tsx` draws three canvases: the light at rest, and two that hold only the pixels a breath adds around it. Those two fade between 10% and 100% on their own loops (24 and 31s, alternating, so they never line up), so the light grows and draws back and no pixel ever moves. `prefers-reduced-motion: reduce` holds both at half; `prefers-contrast: more` and forced colours get plain paper.

**Cost.** One fixed, `pointer-events: none` layer under every card and control, drawn once (about 20 ms at 1440×900, 5 on a phone) and again only when the window's size, the zoom or the theme changes. Scrolling repaints nothing; only `opacity` animates, on the compositor. The layer is as tall as a phone's page can get (`100lvh`), so its address bar coming and going redraws nothing. The desktop search head shows its own copy of the canvas (cards pass under it): it copies the pixels already drawn, and every copy is on the document's clock, so the two never part at the head's edge. The lab's `?bg=` versions replace all of it in dev.

## Name and wordmark

**HyperGarden**, one word: **Hyper** in Inter bold (700) and **Garden** in Inter regular (400), no space, set tight, in the signature royal blue: `#0135e1` on light paper (7.1:1 on the ground), `#7d9bff` on dark (7.1:1). It's text, not a picture, so it reads as the name. There is no pictorial mark: the pixel sprout of the first cut was scrapped.

**Icons** (favicon, PWA icons, apple-touch-icon, the link preview) use an **HG** monogram in the same voice: a bold H and a regular-weight G in royal blue on e-ink paper, drawn as geometry (`MONOGRAM` in `src/constants/brand.ts`) so it is crisp without a webfont. The same drawing is `public/favicon.svg` (with a dark variant), the runtime favicon (`src/utils/favicon.ts`), and the PNGs, `favicon.ico` and OG image in `public/`.

## Motion: the e-ink transition

Speed **and** grace, in two beats:

1. **A hard layout snap.** What appears or goes takes or gives its room in one frame. No width, height or position is ever animated; nothing springs or slides.
2. **A soft settle, ~140ms.** The new state refreshes like an e-ink panel: opacity in four visible steps (`steps(4, jump-end)`), and on larger surfaces a 2px dither screen that clears over it.

`.hg-eink` settles an element as it mounts (re-key it to replay); `.hg-eink-dither` adds the clearing screen; `useEinkSettle(ref, key)` replays it on an element that stays mounted. Only opacity moves, on the compositor, and a new settle cancels the one running. `prefers-reduced-motion: reduce` keeps the snap and drops the settle. Used on: layout switches (the stream body re-keys by layout), the builder panel and tray, To-Read, a deck and its ← Everything, the Notes editor, a search or chip narrowing the grid, a card's picture arriving, and a saved link's preview arriving live (`data-preview-arrived`).

## One layout

One page, Everything, on a desktop and a phone. The top bar is **Everything · To-Read**: Everything is a link home (it also clears what's shown); To-Read is a toggle (`aria-pressed`) that turns the canvas into the reading list, in the URL as `?show=read`.

- **Everything / Timeline**: the canvas, with the search bar and its inline +.
- **Decks have no tab.** A deck is seen as context right on the grid: the **In a deck** filter (a chip, `?deck=` / `?in=deck`). The **Deck Builder** opens on the right on a desktop (a tray on a phone); its **Details** (Open details on a phone) opens the deck's page, `/decks/:id`, and remembers the Everything it came from. The filter (now **Decks**, with No deck) stays while the builder is open, to build a deck from an old one, and a drag then goes to the builder: no drop tray opens (2026-12-19; the either/or rule is gone).
- **A deck's details** (`/decks/:id`): **← Everything** on top (Lucide ArrowLeft, with the e-ink settle) returns to the exact Everything you left (the browser's Back, so filters and scroll come back); opened cold, it goes to Everything.
- **To-Read**: the reading list in the canvas (below).

Old addresses never break: `/decks` → `/everything` (an old `?show=decks` is dropped from any address), `/read` → `/everything?show=read`, `/decks/:id` is the deck. ⌘K has every deck, In a deck and To-Read.

## To-Read

The signed-in reading list, drawn as a shared deck is (`SharedDeckPage`): a head with the count, Open N tabs, Copy links, Copy as Markdown and density, then numbered rows (favicon, title, host). Each row has Details (opens the card), mark read (✓, Undo) and take off (✕, Undo). Read links stay below under **Read** until taken off. The search bar and chips filter it. No count of what's waiting appears anywhere outside the list itself (Humane by default).

A link is on the list while `links.to_read_at` is set and `read_at` isn't, and under **Read** once both are (core [`toRead.ts`](../../packages/core/src/toRead.ts), the contract in [`docs/to-read.md`](../../docs/to-read.md)). The two columns come from an additive migration (`20261217120000_add_to_read.sql`) that is not applied to production; until it is, To-Read writes drop just those fields and every other save still works. Writes go through the change log (`src/data/toRead.ts`), so they are instant and work with made-up data; Undo puts both fields back exactly. The open list runs oldest addition first, so #1 is what you added first. Put links on it from a card's sheet (**To-Read**) or a selection (**To-Read** in the selection bar).

## Notes

Editorial calm: one column of paper, 68 characters wide. A quiet bar: ← back (named for where it returns), where the note lives as a 6px square and a name, the save state as a word and a dot in mono (`Saved`, `Saving…` with a blue dot, `Kept on this device`, `Couldn't save · Retry`), and •••. Title in Inter 620 at 34px; metadata in mono under a hairline; body at 17px with 1.7 leading. The one blue is a 2px line at the left of whatever has the focus, and the caret.

## Choices the owner can reverse

- The HG monogram for icons (no pictorial mark).
- No Decks tab: the In a deck filter and the Deck Builder's Details are the way to decks.
- To-Read as a toggle in the top bar, not a tab; Everything clears it.
- To-Read's order: oldest addition first, a queue (#1 is what you added first); read links kept below, newest read first, until taken off.
- The breathing: how far it fades and its pace (`breath.css`: 10 to 100%, 24 and 31s).
- The dithered light: its inks and strengths (`LIGHT_PLATES`, `DARK_PLATES`), where the pools are (`REST`, `BREATHS`), and the Bayer screen itself, all in `src/utils/dither.ts`; the warm plate in light mode.
- The deck page keeps its own address (`/decks/:id`) rather than opening inside Everything.
