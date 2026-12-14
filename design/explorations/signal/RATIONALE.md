# Direction 3: Joyful signal

Exploration only. Nothing here ships. Tokens: [`tokens.css`](tokens.css). Seen at `/lab/signal`.

## The idea

A neutral, precise base that the Joyful palette is allowed into at full strength, but only in a short list of named places. Everything else is grey, square-ish and flat, so the colour that remains reads as a signal, not as decoration.

## Token choices

| | Choice | Why |
| --- | --- | --- |
| Spacing | 4px base, same scale. Page margin 32px (16px on a phone), grid gap 12px, card padding 8px | Between Swiss and Index |
| Radii | 2px controls, 4px cards and panels. Exception: filter chips and the sort button are pills, to tell “a filter” from “a button” | The most radius of the three, still inside 0–4 |
| Borders | 1px. `--x-line` `#d6d9df`, `--x-line-strong` `#7b818c` (3.9:1 on paper, 3.6:1 on the page) | Cards are boxed |
| Elevation | One: a popover has its border plus one shadow. The wordmark keeps a 2px flat step under its letters (the signature) | |
| Type | Inter for interface and body; Nunito Black for the wordmark and for names (a deck's name, a page's one big word, an empty state's headline). 36 / 28 / 20 / 17 / 15 / 14 / 13 / 12. Line heights 1.05 display, 1.15 heads, 1.4 body. Tabular figures on counts and times | Nunito is kept where a thing is being named, dropped where text is being read |
| Colour | Light: page `#f5f6f8`, paper `#ffffff`, ink `#15181d` (17.8:1 on paper, 16.5:1 on the page), secondary `#4a505a` (8.1:1 / 7.5:1), faintest `#636a75` (5.5:1 / 5.0:1). Dark: page `#111317`, paper `#191c21`; ink 14.7:1, secondary 8.1:1, faintest 5.5:1 on paper | A cool grey, tinted toward the brand blue |
| Density | Cozy: 17px title, 24px strip. Compact: 14px/18px title, 12px gap. Dense: 34px rows, 44px on touch | |
| Focus | 2px ring, 2px off, `#2f55d6` light and `#9db2ff` dark | |
| Motion | 120 / 200 / 280ms | |

Figures: `node design/explorations/contrast.mjs`.

## Accent rules

The palette may appear in these places and no others:

1. **The label strip** of a card in a deck: the deck's colour as a full fill, dark ink `#15181d` on top (5.9:1 on coral up to 11.6:1 on gold). Blue is lightened to `#6f8fff` for this; the brand's `#5077ff` gives only 4.6:1.
2. **The gold Pinned button**, flat.
3. **A deck tile's strip** on the Decks page, and the strip at the foot of an open deck.
4. **Empty states**: the dashed card's strip takes the brand blue.
5. **The share page header**: eight 8px squares after the wordmark, one per colour. Not a band across the top.
6. **The + button and the primary button**: brand blue (`#5077ff` under the +, `#2f55d6` under a text label so white text holds 6.2:1).

It may not appear on headings, icons at rest, borders, page backgrounds, Dense rows (a deck is a 6px dot there) or chips. A card in no deck has a grey strip and no words on its left, as today. No colour runs down a side or along a top.

## The one playful element: the wordmark

“memex” in Nunito Black, 26px, brand blue, with one flat 2px step of lighter blue under the letters: the last trace of the molded look, on the one element that is the brand.

- **Hover:** it lifts 1px and the step grows to 3px.
- **Press:** it squashes onto the page (2px down, 2% wider, 6% shorter, from its baseline) and the step disappears; 120ms.
- **Focus:** a 2px ring 4px out.
- **Disabled:** none. It is always the way home.
- **Reduced motion:** no travel; nothing changes but the ring.

This is the weakest signature of the three, and the lab says so: a wordmark is pressed rarely, so its play is mostly never felt, and this direction already has colour doing the brand's work. The Swiss + button is pressed on every save and is the stronger choice.

## Faithfulness

The most faithful: the label strip is still a coloured band with the deck on the left and the source on the right; deck tiles are still small memory cards; Nunito still names things; the palette is at full strength. Changed: bevels, lips, glows and soft shadows are gone; radii drop from 16–32px to 2–4px; note and jot tints are gone; the rainbow is reduced to eight squares.

## What it gives up

Calm. In a Compact grid of cards from five decks the strips are the loudest thing on the page, which is the “too soft, too coloured” complaint in a squarer shape. It is also the least new: it reads as today's design with the corners filed.

## Dense and phone

Dense drops the strip for a 6px dot, so the list is as quiet as Swiss with slightly softer rows. On a phone the strips make deck membership readable at a glance in two columns, which is this direction's best argument; the bottom bar is a segmented pair and a square blue +.

## Accessibility

Text is 5.0:1 or better. Strip text is dark ink on every colour, never white, so the eight fills all pass 4.5:1. Dark mode's primary button is `#4368ec` (4.7:1 under white). A deck with no colour takes the well as its strip and the page's secondary ink, which fixes a fault today's dark mode has (dark words on a dark strip).

## Open questions

1. Are filled strips at Compact too loud, and should the fill be Cozy-only with a square at Compact (as the README recommends)?
2. Is Nunito for names worth its font file if headings are this small?
3. A reference would most likely change: the list of named places, and whether chips stay pills.
