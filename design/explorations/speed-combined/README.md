# Speed · Combined

The speed explorations merged into one system. **It changes how things look, not where they are or what they do.** It is worn only in the dev-only lab; the live app and the other labs are untouched.

## See it

```bash
VITE_MEMEX_FIXTURES=1 npx vite --port 5474 --strictPort
open http://localhost:5474/lab/speed-combined            # ?theme=dark · ?only=screens|compare|components|tokens
node scripts/shoot-speed-instrument.mjs <out dir> --lab=speed-combined --before=speed-instrument --base=http://localhost:5474
```

Any page can wear it: add `?lab=speed-combined` (and `&theme=dark`).

| File | What |
| --- | --- |
| [`tokens.css`](tokens.css) | `--sc-*` values and how they map onto the app's `--mc-*` tokens |
| [`skin.css`](../../../src/lab/speed-combined/skin.css) | Component rules a token can't express |
| [`tokens.ts`](../../../src/lab/speed-combined/tokens.ts) | The palette as data; a test fails if it drifts from the CSS, drops under AA, or a corner is written by hand |
| [`LabCombined.tsx`](../../../src/lab/speed-combined/LabCombined.tsx) | The lab page |

## What came from where

| Source | Taken |
| --- | --- |
| [Instrument Panel](../speed-instrument/README.md) | Card anatomy, hairlines, the 6px deck square, Inter and Geist Mono, the type scale, neutrals, ink buttons, motion, the 8px save key |
| Terminal-Grade | The 4 / 3 / 2 / 1 corner scale |
| Glass and Light | The canvas gradient. Not its frosted bars, blur or shadows |
| New | The blue |

## Colour

Neutrals are Instrument Panel's, unchanged.

| | Light | Dark |
| --- | --- | --- |
| Blue (fill) | `#0135e1` | `#1a4fff` |
| Hover / pressed | `#002fcc` / `#0027a8` | `#3362ff` / `#0f44e6` |
| Blue as words, focus line | `#0135e1` | `#7091ff` |
| “On” tint | `#e8edfe` | `#101f4a` |
| Canvas light | `#dde8fc` | `#0f1a37` |

## Canvas

`radial-gradient(ellipse 85% 520px at 80% 0%, <canvas light>, transparent)` over the ground, fixed behind the scrolling cards. Everything's head has cards passing under it on a desktop, so it is solid and paints the same light from the same origin: no seam. Nothing is blurred or see-through, so reduced transparency and browsers without `backdrop-filter` get the same picture.

## Corners

Inner = outer − gap, never under 2px.

| | What |
| --- | --- |
| 4 | What holds things: card, search field, composer, segmented control, menu, panel, sheet, toast |
| 3 | What stands alone: button, chip, deck pill, input |
| 2 | What sits inside: picture, quote, menu row, segment, key cap, checkbox, badge |
| 1 | Marks: the deck square, dots, the wordmark's planes |
| 8 | The + key, beside the search field and floating on Decks |

## Choices the owner can reverse

1. The + docked inside the Timeline composer follows the nesting rule (4px field, 4px gap, so 2px), as it did in Instrument Panel (8 − 4 = 4). Only a + that stands alone is 8.
2. Bars are solid, not frosted.
3. The light canvas is a little bluer than Glass and Light's, because the ground is paler. The dark one is a little darker, so cards never look sunk into it.
4. On dark, hover goes lighter and pressed goes darker.
5. Main buttons stay ink; blue is kept for the + key and for state.
