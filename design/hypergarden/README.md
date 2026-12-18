# Hypergarden

memex is now **Hypergarden**: a hyperlink, hypertext garden. Two things at once: the speed and scale of digital information, and the warmth of tending your own small garden of links, thoughts and findings. Every word a person reads says Hypergarden; package names (`@memex/core`), storage keys, API paths, the domain and the deployment keep `memex`, so nothing saved or linked breaks.

It grew from the speed explorations ([`design/explorations/speed-combined`](../explorations/speed-combined/README.md)): Combined's cards, hairlines, corners and type, retuned to cool e-ink paper, with a new mark, one layout and a reading list.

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
| [`canvas-eink.css`](../../src/styles/hypergarden/canvas-eink.css) | The default canvas: paper, a 1px dot screen, one royal-blue focal light |
| [`skin.css`](../../src/styles/hypergarden/skin.css), [`options.css`](../../src/styles/hypergarden/options.css) | Component rules a token can't express; the + inside the search field |
| [`eink.css`](../../src/styles/hypergarden/eink.css), [`src/utils/eink.ts`](../../src/utils/eink.ts) | The e-ink transition system |
| [`brand.css`](../../src/styles/hypergarden/brand.css), [`src/components/ui/Wordmark.tsx`](../../src/components/ui/Wordmark.tsx), [`src/constants/brand.ts`](../../src/constants/brand.ts) | The mark and the wordmark, the name, page titles |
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

**Corners** nest: 4px holds (card, field, panel, sheet), 3px stands alone (button, chip), 2px sits inside (picture, menu row, the + key), 1px marks (dots). **One card edge** (`--sc-edge`) is worn by every card-like surface: cards, deck tiles, a deck, the builder, the deck strip, To-Read, a note.

## Canvas

Cool e-ink paper: the ground, a pixel screen of 1px dots on a 4px grid (the dither of an e-ink or LCD panel, too faint to compete with words), and one soft royal-blue focal light off the top-right corner, behind the mark. Three still gradients: no blur, animation or blend mode, so scrolling costs what a flat colour does. The lab's `?bg=` versions still apply over it in dev.

## Mark

A sprout drawn on a 7 × 7 pixel grid, growing out of a hyperlink's underline, with one royal-blue pixel for a bud: the link you are tending. It's the duality in one drawing: a botanical shape made of hard pixels. Ink is `currentColor`; the bud is the accent. Drawn with whole cells, so it stays crisp at 14, 21 and 28px. The same drawing is `public/favicon.svg`, the runtime favicon (`src/utils/favicon.ts`), and the PNG icons and OG image in `public/`.

## Motion: the e-ink transition

Speed **and** grace, in two beats:

1. **A hard layout snap.** What appears or goes takes or gives its room in one frame. No width, height or position is ever animated; nothing springs or slides.
2. **A soft settle, ~140ms.** The new state refreshes like an e-ink panel: opacity in four visible steps (`steps(4, jump-end)`), and on larger surfaces a 2px dither screen that clears over it.

`.hg-eink` settles an element as it mounts (re-key it to replay); `.hg-eink-dither` adds the clearing screen; `useEinkSettle(ref, key)` replays it on an element that stays mounted. Only opacity moves, on the compositor, and a new settle cancels the one running. `prefers-reduced-motion: reduce` keeps the snap and drops the settle. Used on: layout switches (the stream body re-keys by layout), the deck strip, the builder panel and tray, To-Read, a deck, the Notes editor, a search or chip narrowing the grid, and a card's picture arriving.

## One layout

One page, Everything, on a desktop and a phone. The top bar is **Everything · Decks · To-Read**: Everything is a link home (it also clears what's shown); Decks and To-Read are toggles (`aria-pressed`) that show or hide part of the page, in the URL as `?show=decks,read`.

- **Everything / Timeline**: the canvas, with the search bar and its inline +.
- **Decks**: the deck strip, a row of deck tiles across the top of the canvas (opened last first, a filter, + New deck, a drop target for dragged cards). A tile opens the deck's page, `/decks/:id`, which keeps the strip above the deck while `?show=decks` is on. The **Deck Builder** still opens on the right; the either/or rule holds: while it's open, the "In a deck" filter is not offered.
- **To-Read**: the reading list in the canvas (below).

Old addresses never break: `/decks` → `/everything?show=decks`, `/read` → `/everything?show=read`, `/decks/:id` is the deck. ⌘K has Decks and To-Read.

## To-Read

The signed-in reading list, drawn as a shared deck is (`SharedDeckPage`): a head with the count, Open N tabs, Copy links, Copy as Markdown and density, then numbered rows (favicon, title, host). Each row has Details (opens the card), mark read (✓, Undo) and take off (✕, Undo). Read links stay below under **Read** until taken off. The search bar and chips filter it. No count of what's waiting appears anywhere outside the list itself (Humane by default).

A link is on the list while `links.to_read_at` is set and `read_at` isn't, and under **Read** once both are (core [`toRead.ts`](../../packages/core/src/toRead.ts), the contract in [`docs/to-read.md`](../../docs/to-read.md)). The two columns come from an additive migration (`20261217120000_add_to_read.sql`) that is not applied to production; until it is, To-Read writes drop just those fields and every other save still works. Writes go through the change log (`src/data/toRead.ts`), so they are instant and work with made-up data; Undo puts both fields back exactly. The open list runs oldest addition first, so #1 is what you added first. Put links on it from a card's sheet (**To-Read**) or a selection (**To-Read** in the selection bar).

## Notes

Editorial calm: one column of paper, 68 characters wide. A quiet bar: ← back (named for where it returns), where the note lives as a 6px square and a name, the save state as a word and a dot in mono (`Saved`, `Saving…` with a blue dot, `Kept on this device`, `Couldn't save · Retry`), and •••. Title in Inter 620 at 34px; metadata in mono under a hairline; body at 17px with 1.7 leading. The one blue is a 2px line at the left of whatever has the focus, and the caret.

## Choices the owner can reverse

- The mark (a sprout on an underline, 7 × 7) and its blue bud.
- Decks and To-Read as toggles in the top bar, not tabs; Everything clears them.
- To-Read's order: newest saved first; read links kept below until taken off.
- The dot screen's strength (`--hg-dot`) and the focal light (`--hg-focal-a`).
- The deck page keeps its own address (`/decks/:id`) rather than opening inside Everything.
