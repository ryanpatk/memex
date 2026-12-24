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
| [`breath.css`](../../src/styles/hypergarden/breath.css), [`src/components/ui/Breath.tsx`](../../src/components/ui/Breath.tsx), [`fluidCanvas.ts`](../../src/components/ui/fluidCanvas.ts), [`src/utils/fluid.ts`](../../src/utils/fluid.ts) | The fluid light on it, and how it answers scrolling, the pointer and actions |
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
| The signal (fill, white words): royal blue / visited-link purple | `#0135e1` | `#8a2bd6` |
| Hover / pressed | `#002fcc` / `#0027a8` | `#7a22c2` / `#6a1bab` |
| The signal as words, focus line | `#0135e1` | `#c88aff` |
| "On" tint | `#e8edfe` | `#2e1846` |
| A visited link | `#6a31b8` | `#bf9fd9` |

**The signal is royal blue on paper and visited-link purple on ink** (the owner, 2026-12-23: “the dark mode can swap all instances of blue in the app to purple (like the ‘already visited link’ purple)”). The purple is the classic visited link, `#551a8b` / `#681da8`, lifted for a dark ground: a rich `#8a2bd6` fill and a luminous `#c88aff` for words, lines and the wordmark. The tokens keep their `--sc-blue-*` names, so every rule that wears the signal (the wordmark, the active tab, the + key and filled buttons, pins, checkboxes, focus rings, links, active chips and decks, the scroll rail's notch, grip and band, selection, the toast's action, the favicon, the canvas' light) follows. Colours people choose for their own decks keep their colour, blue ones included. The dark neutrals keep their faint cool cast (OKLCH chroma under 0.02): it reads as grey, not as a blue signal.

Every text pair is at least 4.5:1 on the ground and on a card, in both themes (`tokens.test.ts` checks it): ink 17.9:1, second ink 7.2:1, blue words 7.8:1 on paper; purple words 7.6:1 on the dark ground, 7.0:1 on a dark card, 6.5:1 in a well; white on the dark fill 6.2:1. Hover makes a fill darker, so contrast rises. Hairlines are alpha (`#14171c1f` light, `#ffffff1c` dark), so one line reads the same on the ground and on a card.

**Corners** nest: 4px holds (card, field, panel, sheet), 3px stands alone (button, chip), 2px sits inside (picture, menu row, the + key), 1px marks (dots). **One card edge** (`--sc-edge`) is worn by every card-like surface: cards, deck tiles, a deck, the builder, To-Read, a note.

## Canvas

Bare e-ink paper with **fluid light** on it: smooth currents of royal blue and a warm second colour that swirl, stretch and fold across the page like ink diffusing in water, and answer what you do. It is shaded continuously, like light through frosted glass: no dots, no grain, no pixel grid. (Until 2026-12-20 it was a 1px dot screen on a 4px grid over smooth gradients; on 2026-12-20 a still dithered print that faded; on 2026-12-23 a flowing dithered print; since the owner's review the same evening, smooth.)

- **The field** ([`fluid.ts`](../../src/utils/fluid.ts)) is five soft pools, three blue and two of the second colour, each wandering on its own Lissajous path, read through four layers of sine currents (`WARPS`) that bend each axis by the other in turn, so the light swirls and folds instead of sliding as blobs. Down the page every layer turns a whole number of times a screen, so the whole field repeats every screen with no seam and can flow with the content for ever. Each colour fades in and out on a smooth ramp (`SHAPE`), so there is never an edge or a flat plateau, and the second colour gives way where the blue is strong, so the two meet as two colours and never muddy. At rest it moves about a thirtieth of a screen a second: alive, never busy (slowed by about 0.62× on 2026-12-23, the owner: “slow it down a little bit”).
- **Smooth, never banded.** The shader writes a canvas at half the screen's resolution (one canvas pixel per CSS pixel on a Retina screen, at most one per CSS pixel on a phone) and the browser scales it up bilinearly; the light has no edges to lose. A triangular noise of ±1/255, below what a screen can show, keeps 8-bit output from banding.
- **Light: white and blue only** (the owner, 2026-12-23: “remove the yellow and just make it white and blue”). Royal blue `#0135e1` (up to 21% over the paper) off the top right and low right, and currents of clean white (`#ffffff`, up to 90%) low on the left and along the top that brighten the paper where the blue isn't. Nothing warm. **Dark: visited-link purple, no blue.** Luminous violet `#8034d6` brightening to `#9e56f0` (up to 28%) over deep plum `#3e1660` to `#541e7c` (up to 52%) currents.
- **Contrast is held where the light is strongest**, not on average ([`fluid.test.ts`](../../src/utils/fluid.test.ts), over every mix of the two colours). Stirring only spreads the light, never makes it stronger than full, so these hold at peak scroll. At its strongest: the first ink 11.4:1 light, 11.5:1 dark; the second ink 4.58:1 light, 6.12:1 dark; the wordmark 4.95:1 light, 5.42:1 dark; the count beside the search bar 6.3:1 and 9.7:1. The third ink is 3.64:1 at the strongest blue in light, so labels that sit on bare canvas (list label and count, the hero's superscript, the Inbox column heads) use the second. A disabled button keeps an opaque face so its label never sits on the light.

**It flows and it answers.** A WebGL fragment shader ([`fluidCanvas.ts`](../../src/components/ui/fluidCanvas.ts)) draws it every frame from a small motion state; every input reaches it through a spring or a smoothing, so nothing jumps or jitters:

- **Scrolling** any of the app's real scroll areas (heard passively, in the capture phase; nothing is prevented) drags the field along with the page at about a third of its speed, on a critically damped spring that coasts to rest. While it moves, the middle of the page is dragged ahead of its edges (a hand through water), the field stretches along the scroll, the currents turn up to 2.3 times faster and the light spreads from the edge the content comes in from; all of it coasts back over about four seconds. A leap (the rail, Back to top) is capped at a screen and a half, so it never whips.
- **Taking the scroll rail** and **switching view or layout** (Everything, To-Read, a deck, Grid · List · Table · Timeline) stir it and send a soft wave down the page.
- **The pointer** (mouse only) leaves a gentle wake: the fluid near it is drawn along as it moves and settles when it stops. The main blue pool leans toward it over a few seconds.

**Cost.** One fixed, `pointer-events: none` layer under every card and control, `100lvh` tall so a phone's address bar redraws nothing. The shader is one full-screen triangle with no textures; the main thread only sets a few uniforms a frame (about 0.1 ms, 0.4 ms at worst). It draws every frame while it moves and 30 times a second when calm, and stops when the tab is hidden. The desktop search head shows a second copy, drawn from the same state in the same frame, so the two never part at the head's edge. **Without WebGL** the same field is drawn once on the CPU at an eighth of the size and scaled up smoothly: a still, soft gradient. **`prefers-reduced-motion: reduce`** gets one still, balanced frame and no loop. **`prefers-contrast: more`** and forced colours get plain paper. The lab's `?bg=` versions replace all of it in dev.

## Name and wordmark

**HyperGarden**, one word: **Hyper** in Inter bold (700) and **Garden** in Inter regular (400), no space, set tight, in the signal colour: royal blue `#0135e1` on light paper (7.1:1 on the ground), visited-link purple `#c88aff` on dark (7.6:1). It's text, not a picture, so it reads as the name. There is no pictorial mark: the pixel sprout of the first cut was scrapped.

**Icons** (favicon, PWA icons, apple-touch-icon, the link preview) use an **HG** monogram in the same voice: a bold H and a regular-weight G in royal blue on e-ink paper, drawn as geometry (`MONOGRAM` in `src/constants/brand.ts`) so it is crisp without a webfont. The same drawing is `public/favicon.svg` (with a dark variant), the runtime favicon (`src/utils/favicon.ts`), and the PNGs, `favicon.ico` and OG image in `public/`.

## Motion: the e-ink transition

Speed **and** grace, in two beats:

1. **A hard layout snap.** What appears or goes takes or gives its room in one frame. No width, height or position is ever animated; nothing springs or slides.
2. **A soft settle, ~140ms.** The new state refreshes like an e-ink panel: opacity in four visible steps (`steps(4, jump-end)`), and on larger surfaces a 2px dither screen that clears over it.

`.hg-eink` settles an element as it mounts (re-key it to replay); `.hg-eink-dither` adds the clearing screen; `useEinkSettle(ref, key)` replays it on an element that stays mounted. Only opacity moves, on the compositor, and a new settle cancels the one running. `prefers-reduced-motion: reduce` keeps the snap and drops the settle. Used on: layout switches (the stream body re-keys by layout), the builder panel and tray, To-Read, a deck and its ← Everything, the Notes editor, a search or chip narrowing the grid, a card's picture arriving, and a saved link's preview arriving live (`data-preview-arrived`).

## One layout

One page, Everything, on a desktop and a phone. The top bar is **Everything · To-Read**: Everything is a link home (it also clears what's shown); To-Read is a toggle (`aria-pressed`) that turns the canvas into the reading list, in the URL as `?show=read`. On the right: **Pinned**, the **light/dark key** and the account button. The key is a square the size of the avatar, the same paper and hairline as Pinned, its glyph in the second ink (ink under the pointer): a moon in light (“Switch to dark mode”), a sun in dark (“Switch to light mode”). It and Settings → Dark mode are one switch, so they never disagree; the theme, the fluid light, the favicon and the browser's bar colour change on the same frame. On a phone it is 36px drawn, 44px to press, like Pinned and the avatar.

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
- The light/dark key in the top bar (icon only, between Pinned and the account button); Settings → Dark mode stays as a second way to the same switch (the owner, 2026-12-23: “put a light/dark mode toggle button directly in the header”).
- To-Read's order: oldest addition first, a queue (#1 is what you added first); read links kept below, newest read first, until taken off.
- Dark mode's purple: the fill `#8a2bd6`, words and lines `#c88aff`, the tint `#2e1846`, a visited link `#bf9fd9` (`tokens.css` dark block, mirrored in `tokens.ts`); the tokens keep their `--sc-blue-*` names; deck colours people chose stay as they are; the dark neutrals keep their faint cool cast.
- The fluid light: its colours and strengths (`LIGHT_PALETTE`, `DARK_PALETTE`), the pools and how they wander (`POOLS`), the currents and how fast they turn (`WARPS`), how much of the page it covers (`SHAPE`), the canvas resolution (`canvasScale`), all in `src/utils/fluid.ts`; white and blue only in light, purple and plum in dark. No dither: removed at the owner's request (2026-12-23).
- How it answers: how far scrolling drags it (`PARALLAX`, `MOST_STEP`, `SHEAR`), how much it is stirred and how fast it coasts back (`CHURN`, `step` in `fluid.ts`), the wave on the rail and on a view or layout switch (`pulse`; `fluidCanvas.ts`, `MemexShell.tsx`), the pointer's wake and lean (`WAKE`, `LEAN`).
- The deck page keeps its own address (`/decks/:id`) rather than opening inside Everything.
