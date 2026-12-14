# Direction 2: Utilitarian index

Exploration only. Nothing here ships. Tokens: [`tokens.css`](tokens.css). Seen at `/lab/index`.

## The idea

memex as a working index: the most cards on screen, list first, with everything that is data (sites, times, counts, handles) set in the system's monospace so columns line up. Colour appears only where something has a state.

## Token choices

| | Choice | Why |
| --- | --- | --- |
| Spacing | 4px base, same scale as the others, used one step tighter: page margin 24px (12px on a phone), grid gap 8px, card padding 8px | Density is the point |
| Radii | 2px on everything. Exceptions: the Pinned key (4px) and status dots | Enough to stop a 26px chip looking sharp, not enough to read as soft |
| Borders | 1px. `--x-line` between things, `--x-line-strong` `#7d7f85` round a control (4.0:1 on paper, 3.6:1 on the page). Cards are boxed with the light line | A box per card keeps an 8px gap legible |
| Elevation | One: a popover has its border plus a single short shadow. Nothing else is raised | With 8px gaps a menu needs to separate from what is under it |
| Type | Inter for titles and controls; metadata in `ui-monospace, 'SF Mono', Menlo, Consolas, monospace` (no font file). Nunito Black in the wordmark only. 28 / 22 / 17 / 15 / 14 / 13 / 13 / 12. Line heights 1.1 display, 1.2 heads, 1.4 body. Tabular by nature in the mono; `tabular-nums` elsewhere. Weights 400 / 500 / 600 | The smallest scale of the three; nothing above 28px |
| Colour | Light: page `#f4f4f2`, paper `#ffffff`, ink `#16171a` (17.9:1 on paper, 16.3:1 on the page), secondary `#4b4d52` (8.5:1 / 7.7:1), faintest `#63656b` (5.8:1 / 5.3:1). Dark: page a near-black, paper one step up; ink 14.9:1, secondary 8.3:1, faintest 5.6:1 on paper | A grey page lets white cards be seen without a shadow |
| Density | Cozy: 15px title. Compact: 13px/17px title, 22px label line, 8px gap. Dense: 34px rows with a mouse (30px was tried and is too tight for a 13px title), 44px on touch | One more column than the others at 1440px |
| Focus | 2px ring, 1px off, `#2f55d6` light and `#9db2ff` dark | |
| Motion | 120 / 200 / 280ms. Only the Pinned key travels | |

Figures: `node design/explorations/contrast.mjs`.

## Accent rules

- **Colour means state.** Blue is selected, focused or current-with-unseen-changes. Red, amber and green are error, due and done, always beside a word or icon.
- **No brand colour at rest** except the wordmark and the gold Pinned key. The + button and the primary button are ink.
- **A deck's colour** is an 8px square before its name, as in Swiss, and a 6px square at the end of a Dense row. Never a fill, an edge or a band.
- **The palette may not appear** in headings, backgrounds, empty states or the share page beyond the wordmark.

## The one playful element: the gold Pinned key

A keycap: a 32px gold square with a 4px radius, a 1px darker edge and a 3px side under it, standing 2px proud of a page where nothing else has depth. Pinned is the launcher, the thing you hit without looking, so it is the one control that should feel like hardware.

- **Hover:** the gold lightens and the pin tilts 12° about its point (200ms).
- **Press, and while the launcher is open:** the key goes down 3px, its side disappears, the gold darkens (120ms). Held down is the open state.
- **Focus:** a 2px blue ring 4px out.
- **Disabled:** a grey cap with a grey pin and no side.
- **Reduced motion:** no travel and no tilt; the colour and the edge change.

Gold on a grey page is 1.4:1, so the edge `#a87e00` (3.4:1) is what tells the key from the page.

## Faithfulness

Kept: the gold, at full strength and with the molded-key feel the Memory Cards look started from; the wordmark; the eight deck colours as markers; Lucide. Changed: Nunito is gone from everything but the wordmark; a third family appears (the system mono); the label strip is a line of mono text; no tints.

## What it gives up

Warmth. This is the furthest from the toy feel and the closest to a terminal; a first-time visitor to a shared deck gets very little brand. Pictures are smaller, so image-led saving (Pinterest, YouTube) is served worst here.

## Dense and phone

Dense is the home layout: title, then site and time in aligned mono columns, then the deck's square. It reads fastest of the three for text-led cards and X posts. On a phone the mono costs width: “pinterest.com · 2 hours ago” is about 15% wider than in Inter, so sources truncate sooner; the two-column grid is tight at 375px and titles clamp at two lines. Touch rows are 44px.

## Accessibility

Text is 5.3:1 or better on the page and 5.8:1 on paper; control edges 3.6:1 or better. 12px mono is the smallest text and is only ever metadata. State is never colour alone. The mono's wider letters help low-vision reading of URLs; its width hurts at 200% zoom on a phone.

## Open questions

1. Is a monospace acceptable as a third voice, given it costs no font file but varies by platform (SF Mono, Menlo, Consolas)?
2. Should List Dense become the desktop default in this direction, rather than the Compact grid?
3. A reference would most likely change: the page grey, the 8px gap, and how much mono there is.
