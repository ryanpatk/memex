# Direction 1: Swiss grid

Exploration only. Nothing here ships. Tokens: [`tokens.css`](tokens.css). Seen at `/lab/swiss`.

## The idea

Everything sits on one grid and is separated by a hairline, never by a box, a shadow or a tint. The page is white paper and black ink; colour is spent on exactly three things: the blue + button, the gold Pinned button, and an 8px square that says which deck a card is in.

## Token choices

| | Choice | Why |
| --- | --- | --- |
| Spacing | 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48. Page margin 32px (16px on a phone), gutter 24px (16px) | Wide gutters do the work that card boxes did |
| Radii | 0 everywhere. Exceptions: the + button (a circle) and status dots | The one round thing on the page is the thing you press most |
| Borders | 1px. `--x-line` `#dcdcd8` between things, `--x-line-strong` `#86878c` round a control (3.6:1), ink `#0c0c0d` under a head and round the search field. Dark: `#2c2c2f`, `#6f7076` (3.9:1), `#f4f4f2` | A rule's weight says what kind of edge it is |
| Elevation | None. A popover or sheet is paper with a 1px ink border | Nothing floats; order is position |
| Type | Inter for everything, Nunito Black in the wordmark only. 40 / 28 / 20 / 16 / 15 / 14 / 13 / 12 (today 80 / 44 / 32 / 26 / 18 / 16). Line heights 1.0 display, 1.15 heads, 1.4 body. Tracking -0.03em display, -0.015em heads, +0.06em on 12px capitals. Tabular figures on counts, times and row numbers. Weights 400 / 500 / 600 / 700 | Two sizes carry most screens: 13px for rows and controls, 14px for a card's title |
| Colour | Light: paper `#ffffff`, well `#f3f3f1`, ink `#0c0c0d` (19.6:1), secondary `#55565b` (7.3:1), faintest `#6b6c72` (5.2:1). Dark: paper `#0e0e0f`, ink `#f4f4f2` (17.5:1), `#b4b5ba` (9.4:1), `#94959b` (6.5:1) | Near-monochrome; no tinted page |
| Density | Cozy: 16px title, picture full width. Compact: 14px/18px title, 24px gap. Dense: 34px rows with a mouse, 44px on touch, 13px title, 12px metadata | Same three steps as today |
| Focus | 2px ring, 2px off the edge, `#2f55d6` (6.2:1) light and `#9db2ff` (9.4:1) dark; the + button's ring is ink, 3px off | Blue only ever means “you are here / this is selected” |
| Motion | 120ms press, 200ms base, 280ms a write landing; `cubic-bezier(0.2, 0.8, 0.2, 1)` | Short and unbouncy |

Every figure comes from `node design/explorations/contrast.mjs`, which fails if a pairing drops under its floor.

## Accent rules

- **Blue `#5077ff` may appear** as the fill of the + button and nowhere else. Its deeper step `#2f55d6` is for the focus ring, a selected card's outline, a selected chip's edge and the unseen-view dot.
- **Blue may not appear** on a primary button (that is ink), a link in running text, a heading, an icon at rest, or any background.
- **Gold `#ffc928`** is the Pinned button and a pinned card's corner mark. Nothing else.
- **A deck's colour** is an 8px square before the deck's name: on a card's label line, a deck tile, a Dense row, a Timeline filing line. Never a fill, an edge or a band. The eight colours are deepened (for example gold `#a87e00`, orange `#cf7200`) so the square holds 3:1 on white.
- **State** is ink on paper (selected segment, active facet) or the red, amber and green text tokens, always with a word or icon beside them.

## The one playful element: the + button

A 36px circle in Joyful blue, sitting 1px up on a 2px ledge of deeper blue, on a page where everything else is square and flat. It is the save action, the thing the product is for, so it is where the toy lives.

- **Hover:** rises to 2px, the ledge grows to 3px, the + turns a quarter (200ms).
- **Press:** drops 1px, the ledge disappears, the fill deepens to `#2f55d6` (120ms).
- **Focus:** a 2px ink ring 3px out, so it reads against the blue.
- **Disabled:** grey well, grey glyph, a 1px edge, no ledge.
- **Reduced motion:** no travel and no turn; only the colour changes.

On a phone it is 44px in the bottom bar's right corner. An implementation should move the ledge to a pseudo-element so only `transform` animates.

## Faithfulness

Kept: the eight colours and gold, by name and hue; the Nunito wordmark, unchanged in shape; Lucide at its usual stroke (the + alone is 2.5); the label strip's job (deck on the left, source on the right); the gold Pinned button; the save stamp at Cozy. Changed: Nunito leaves headings and names; the label strip is a line of text, not a coloured band; note and jot tints are gone.

## What it gives up

A card no longer reads as an object you could pick up; it is an entry on a sheet. Decks are less recognisable at a glance, because a square carries less than a band. The empty states are the plainest of the three.

## Dense and phone

Dense is where this direction is strongest: rows are a ruled table with the title, then source and time in fixed columns, then the deck's square. On a phone the grid is two columns of ruled cards with a 16px gutter; the bottom bar is a hairline, two words and the + circle. Chips are 32px high in a 44px row, so the target is the row.

## Accessibility

Text is 5.2:1 or better; control edges 3.6:1; the + glyph is 3.9:1 on its fill (a graphic, floor 3:1). Selected and current states carry a weight change or an underline as well as colour. Targets are 44px on touch even where the drawing is 28px. Zero radius and no shadows mean focus has to come from the ring alone, so the ring is never suppressed.

## Open questions

1. Is a zero radius too severe on a phone, where every control is a 44px square? 2px (as in Index) is the fallback.
2. The masonry grid cannot line its rules up across columns. A fixed-height Compact card would; is that worth losing variable picture heights?
3. A reference image would most likely change: the radius, the grid gap, and whether the search field keeps its ink border.
