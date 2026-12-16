# Design explorations: Swiss minimal + Joyful accents

**Exploration only. Nothing here ships, and the current design ([`design/README.md`](../README.md)) is unchanged.** Three alternative directions for memex, each a set of tokens and a skin worn by the real components on made-up data, so they can be compared on the same screens.

The question they answer: the Memory Cards look is too soft for a utilitarian, high-performance product. What does memex look like with tighter spacing, radii of 0–4px, crisp 1px borders and almost no shadow, while staying recognisably memex through colour, type, iconography and one playful element?

| | Direction | In a sentence | Rationale |
| --- | --- | --- | --- |
| 1 | **Swiss grid** | One grid, hairline rules, black on white; a deck's colour is an 8px square; the + button is the one round, blue, moving thing | [`swiss/RATIONALE.md`](swiss/RATIONALE.md) |
| 2 | **Utilitarian index** | The densest; list first; metadata in the system monospace; colour only on state; the gold Pinned button is a keycap | [`index/RATIONALE.md`](index/RATIONALE.md) |
| 3 | **Joyful signal** | A neutral base with the palette at full strength in six named places (label strip, Pinned, deck tiles, empty states, share header, +) | [`signal/RATIONALE.md`](signal/RATIONALE.md) |
| R2 | **Round 2: Swiss Hyperlink** | Ryan's 15 references (incl. Perplexity's muted base & Rex's crisp side-by-side pane craft) synthesized onto Swiss grid: warm alabaster/charcoal ground, 0px Compact 1:1 / Cozy natural images, 2px controls, raw HTML hyperlink Share page, keyboard-first 2-panel deck builder, sharp Card Detail | [`round-2/RATIONALE.md`](round-2/RATIONALE.md) |

## Speed comparison

Run `VITE_MEMEX_FIXTURES=1 npx vite --port 5472 --strictPort` and open [Speed](http://localhost:5472/lab/speed). Switch between Phone · Cozy and Desktop · Builder, then select **Show current** to see Pocket Cards alongside each proposal. Select a screenshot for the original PNG, or a direction’s name for its live lab. The comparison images are local fixtures and work even when the other labs are offline.

The live links use separate fixture servers for Velocity (5470), Instrument Panel (5471), Glass and Light (5472), Terminal-Grade (5473) and Combined (5474, branch `design/speed-combined`). When replacing screenshots, keep the fixture-only PNGs in `src/lab/speed/` and check the crop measurements in `SpeedIndex.tsx`.

## Speed · Glass and Light

Run `VITE_MEMEX_FIXTURES=1 npx vite --port 5472 --strictPort` and open [Glass and Light](http://localhost:5472/lab/speed-glass). Use the theme switch or `?theme=dark`. **Screens** shows the real fixture app at 390 × 844 and 1440 × 900. Each caption opens that screen on its own. **Tokens** shows both neutral ramps and the active theme’s palette, type, corners, elevation and motion. **Components** lets you try the field, menus and button states.

The [skin](../../src/lab/glass/surfaces.css) uses [local overrides](../../src/lab/glass/tokens.css) for Pocket Cards. The fixed search bar, docked composer, builder and transient overlays can blur what passes behind them. Cards stay opaque, including their hover controls. Browsers without backdrop filters and devices requesting reduced transparency get solid surfaces. The app’s normal sheet gestures and controls still apply.

### Choices the owner can reverse

- Use one blue tint for deck membership and pins. Keep the saved deck colours untouched. Judge whether the names alone are enough to distinguish decks in Compact.
- Use the existing Inter Variable face for the wordmark and headings, with tighter spacing and lighter weights.
- Use 18 px blur on stationary glass. Check scrolling and battery use on a physical phone before considering this direction for release.

## Round 4 · [Pocket Cards, refined](round-4/RATIONALE.md)

Open `/lab/round-4` for Lively with flat buttons, or `/lab/round-4/controls` to compare states and try the confirmations.

## Round 3 · [Pocket Cards](round-3/RATIONALE.md)

Run `VITE_MEMEX_FIXTURES=1 npx vite --port 5464 --strictPort` and open `/lab/round-3`. Compare Calm and Lively on the same screens. The interactive fixture workspace includes a bottom phone field, a deck tray and full-size previews. App grid shows the skin on the regular fixture app. Use `node design/explorations/shots-r3.mjs http://localhost:5464 <outside-folder>` for the four-way comparisons.

## See the earlier rounds

```bash
npm ci
VITE_MEMEX_FIXTURES=1 npx vite --port 5461
```

Then open `http://localhost:5461/lab` (the index), `/lab/current` (today's design, for comparison), `/lab/swiss`, `/lab/index`, `/lab/signal`. Each direction page shows the phone and desktop screens, the search bar's states, the text-led X post card at Cozy, Compact and Dense, an empty state, the signature element in every state, and the token sheet; `?theme=dark` switches theme. A direction can also be worn by the whole app: add `?lab=swiss` (or `index`, `signal`, `current`) to any address, with `&theme=dark` and `&density=cozy|compact|dense` if wanted.

The lab exists only in a dev server started with `VITE_MEMEX_FIXTURES=1`. It is not in the navigation and not in a production build: the two hooks (`src/main.tsx`, `src/router/index.tsx`) are behind `import.meta.env.DEV`, so the bundler drops them and everything under `src/lab/`. All data is invented.

Screenshots are not committed. `node design/explorations/shots.mjs http://localhost:5461 <a folder outside the repo>` takes them with headless Chrome: phone 390×844 at 2×, desktop 1440×900, light and dark, plus side-by-side comparisons.

## How it is built

| Piece | What |
| --- | --- |
| `<direction>/tokens.css` | The direction's tokens, light and dark. The names (`--x-*`) are the same in all three, so a direction is one file |
| `src/lab/skins/bridge.css` | Maps today's `--mc-*` tokens onto `--x-*` |
| `src/lab/skins/flatten.css` | Generated by `flatten.mjs`: every radius, shadow, outline, font size and weight the kit writes as a literal, restated as a token (464 rules from 17 files). This is the list of what an implementation would have to tokenise |
| `src/lab/skins/base.css` | The precision layer all three share: flat controls, 1px edges, the docked phone bar, ruled rows |
| `src/lab/skins/{swiss,index,signal}.css` | What makes each direction itself, including its signature element |
| `src/lab/` | The `/lab` pages, the lab-only X post card (the real one is Milestone B1 and had not landed), an invented shared deck |
| `contrast.mjs` | WCAG 2 ratios for every pairing the skins use; exits 1 if one is under its floor |

Adding references later: change a direction's `tokens.css` first (each RATIONALE ends with the rules a reference would most likely move), then its skin file. The three never share a rule that is not in `base.css`.

## Comparison

| | Today | Swiss grid | Utilitarian index | Joyful signal |
| --- | --- | --- | --- | --- |
| Spacing | 12–24px inside cards, 20px gaps | 4px base; 32px margin, 24px gap, no card padding | 4px base; 24px margin, 8px gap, 8px padding | 4px base; 32px margin, 12px gap, 8px padding |
| Radii | 16–32px, pills | 0 (the + is a circle) | 2px (Pinned key 4px) | 2px controls, 4px cards; chips are pills |
| Borders | Soft rings, bevels | 1px: light between things, grey on controls, ink under heads | 1px; every card boxed | 1px; every card boxed |
| Elevation | Lips, glows, layered shadows | None; a popover is a 1px ink border | One shadow, on popovers | One shadow, on popovers |
| Type | 80 / 44 / 32 / 26 / 18 / 16; Nunito heads, Inter | 40 / 28 / 20 / 16 / 15 / 14 / 13 / 12; Inter; Nunito wordmark | 28 / 22 / 17 / 15 / 14 / 13 / 13 / 12; Inter + system mono; Nunito wordmark | 36 / 28 / 20 / 17 / 15 / 14 / 13 / 12; Inter; Nunito for the wordmark and names |
| Colour | Tinted canvas, tinted notes | White, black, two greys | Grey page, white cards | Cool grey page, white cards |
| Accent use | Blue on most actions; colour on every strip, pill and tint | Blue on the + only; deeper blue for focus and selection | Colour only on state; + and primary are ink | Blue on + and primary; palette in six named places |
| A deck's colour | Filled strip | 8px square before the name | 8px square before the name | Filled strip (a dot in Dense) |
| Signature element | Everything is a little playful | The round blue + on its ledge | The gold Pinned keycap | The wordmark with one flat step |
| Phone fit | Good; big targets, few cards | Good; two ruled columns, calm bar | Tight at 375px; mono truncates sources | Good; strips read well in two columns |
| Dense readability | Fair; rows are tall and soft | Best for scanning titles; fixed columns | Best for scanning data; aligned mono | Good; closest to today |
| Faithfulness | — | Medium: wordmark, palette as markers, gold, the + | Lowest: wordmark and gold | Highest: strips, tiles, Nunito names |
| Risks | Reads as a toy | Severe at zero radius; decks less recognisable; masonry cannot align rules across columns | Cold; platform-dependent mono; weakest for pictures | Still loud in a mixed grid; least new |

Which signature is strongest: the **+ button**. It is the save action, it is on every screen (in the search field on a desktop, in the bottom bar on a phone), and it is pressed often enough for its travel to be felt. The Pinned keycap is a good second and suits a keyboard-led product. The wordmark is pressed too rarely to carry the job.

## Recommendation

**Swiss grid as the base, with two loans from Joyful signal, and the + button as the one playful element.**

1. Take Swiss's structure whole: the type scale, hairlines, no elevation, the white page, blue kept to the + and to focus and selection.
2. Use a **2px** radius on controls and cards instead of 0 (Index's value). Zero is the purer idea, but on a phone it turns every 44px target into a hard square, and 2px costs nothing in precision.
3. Borrow Signal's **filled label strip at Cozy and on deck tiles only**, and keep Swiss's 8px square at Compact and Dense. Cozy is the “look at this card” density and the Decks page is where decks are being recognised, so that is where the colour earns its place; in a Compact grid of forty cards it is noise.
4. Borrow Signal's **Nunito for names** only if the font budget allows (see below); otherwise Inter throughout and Nunito in the wordmark.
5. Keep the gold Pinned button flat. One playful element means one.

Index is not the base because it gives up the most brand for a density gain that List Dense already delivers in Swiss; its aligned metadata columns are worth taking into Dense rows without the monospace (tabular figures do most of it).

### What it means for the tokens

- `src/styles/cards/tokens.css`: the radius tokens collapse to two values (2px, and 50% for the +); the bevel, lip, lit and shadow tokens go to none except one popover edge; the type scale drops to 40 / 28 / 20 / 16 / 15 / 14 / 13 / 12; the canvas tint and note and jot tints go; the deck colours gain a deeper “marker” step that holds 3:1 on white. `packages/core/src/tokens/memoryCards.ts` mirrors that file for the phone app and `src/styles/memoryCards.test.ts` fails on drift, so the two change together.
- **Fonts:** today the app loads three files (Inter variable, Inter variable italic, Nunito 900). Swiss needs Inter variable and Nunito 900. Getting to two means dropping the italic file and letting the browser slant Inter in notes; that is a visible change in the note editor and is the owner's call.
- The label strip's height changes with density (24px Cozy, a text line at Compact), so the grid's height estimates (`src/utils/memoryCardEstimates.ts`) and the skeletons change with it, and `check-shift.mjs` and `check-density.mjs` need new expectations.

### What an implementation would touch

- The 17 style files under `src/styles/` that write radii, shadows and font sizes as literals (the 464 rules `flatten.mjs` finds): tokenise first, with no visual change, then swap the tokens. That order keeps the first step reviewable against screenshots.
- `kit.css` and `shell.css` for the controls, top bar and phone bottom bar; `everything.css` for the search field and chips; `decks.css` for tiles and the open deck; `library.css` and `journal.css` (the older Pastel Sky classes the List, Table and Timeline still use) for rows.
- `LabelStrip` and `MemoryCard`, for the square-and-name form of the strip at Compact and Dense.
- `/styleguide`, `design/README.md`, and the phone app's tokens (not its screens, unless asked).
- Not touched: data, the change log, routes, `@memex/core` logic.

## Found along the way

- **Today's dark mode has a contrast fault:** a deck or card with no colour draws dark words on a dark strip (a deck tile with no colour of its own, for example). The lab skins fix it for themselves; the current design is untouched here.
- The kit carries most of its look as literals, not tokens, which is why re-dressing it took a generated file. Tokenising would make any future direction a token change.
- Animating the + button's ledge with `box-shadow` is fine for a still; a real one should move a pseudo-element with `transform`.

## Defaults chosen, for the owner to reverse

- The signature elements: + (Swiss), Pinned (Index), wordmark (Signal).
- The share header in Signal is eight small squares, not a band, to keep the “no band along the top” rule.
- Signal lightens the deck blue to `#6f8fff` under strip text; Swiss and Index deepen gold and orange for the 8px square.
- Dense rows are 34px with a mouse and 44px on touch in all three.
- Notes and jots lose their tints in all three.
- The X post card in the lab is a stand-in built on `MemoryCard`; it is not Milestone B1's.
