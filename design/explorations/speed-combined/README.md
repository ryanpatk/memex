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
| [`canvas.css`](canvas.css) | The background and its three versions |
| [`skin.css`](../../../src/lab/speed-combined/skin.css) | Component rules a token can't express |
| [`tokens.ts`](../../../src/lab/speed-combined/tokens.ts) | The palette as data; a test fails if it drifts from the CSS, drops under AA, or a corner is written by hand |
| [`LabCombined.tsx`](../../../src/lab/speed-combined/LabCombined.tsx) | The lab page |
| [`notch.svg`](../../../src/lab/speed-combined/notch.svg) | The placeholder logo, copied from `design/logo-neon` (`4648256`) |
| [`Backgrounds.tsx`](../../../src/lab/speed-combined/Backgrounds.tsx) | `/lab/speed-combined/bg`: the versions side by side |

## What came from where

| Source | Taken |
| --- | --- |
| [Instrument Panel](../speed-instrument/README.md) | Card anatomy, hairlines, the 6px deck square, Inter and Geist Mono, the type scale, neutrals, ink buttons, motion |
| Terminal-Grade | The 4 / 3 / 2 / 1 corner scale |
| Glass and Light | The idea of light behind the cards (the canvas now has its own, below). Not its frosted bars, blur or shadows |
| New | The blue |

## Colour

Neutrals are Instrument Panel's. The two small greys are a step stronger, to hold on the canvas: second ink `#464d59` · `#adb4c0`, third ink `#4f5662` · `#99a0ac`.

| | Light | Dark |
| --- | --- | --- |
| Blue (fill) | `#0135e1` | `#1a4fff` |
| Hover / pressed | `#002fcc` / `#0027a8` | `#3362ff` / `#0f44e6` |
| Blue as words, focus line | `#0135e1` | `#7091ff` |
| “On” tint | `#e8edfe` | `#101f4a` |

## Canvas

Coloured light in depth ([`canvas.css`](canvas.css)): a small dense core, a mid tone and a wide halo, each on its own centre, with a faint counter-light in the far corner. Every layer is one `radial-gradient` that falls off along the same nine-stop curve, close to a blur's, so there is no edge and nothing is blurred. Compare the versions at `/lab/speed-combined/bg`, or add `?bg=a|b|c` to the lab or any screen.

Colour and strength at the middle of each layer, light then dark:

| Layer | Place and size | A · Blue depth | **B · Blue and green (default)** | C · Deeper, with grain |
| --- | --- | --- | --- | --- |
| Core | 44% × 240px, at 98%, 80px above the top | as B | `#0135e1` 34% · `#1a4fff` 50% | `#0135e1` 36% · `#1a4fff` 66% |
| Mid | 62% × 380px, at 84%, 50px above the top | as B | `#2c8cff` 26% · `#145ac8` 30% | `#2c8cff` 22% · `#145ac8` 34% |
| Halo | 74% × 470px, at 46%, 60px above the top | `#6e96ff` 26% · `#2846be` 24% | `#09d08b` 20% · `#09d08b` 15% | `#09d08b` 30% · `#09d08b` 22% |
| Counter-light | 60% × 340px, at the bottom right | `#6e96ff` 18% · `#1a4fff` 14% | `#56f99a` 20% · `#09d08b` 12% | `#56f99a` 36% · `#09d08b` 18% |
| Grain | 128px tile | none | none | black · white specks, an inline SVG |

- **Why B.** The second hue is what makes the depth: blue on blue reads as one tint, while blue over mint reads as two lights at different distances. C has more character but the grain shows as texture in the gutters between cards, where it competes with small type.
- **Green is only ever background.** Blue stays the one colour for what can be pressed or is on. A green control would also sit too close to the green that means done.
- **Cards stay white (or near black)** and the strongest light is in the top corner, behind the bar.
- **No seam.** Cards pass under Everything's head on a desktop, so the head is solid: it is a clipped window onto a copy of the same fixed light, and the two line up wherever it stands. On a phone the head scrolls away and paints nothing.
- **Cheap.** One still layer behind the scroller: no blur, `backdrop-filter`, blend mode or animation, so scrolling costs the same as over a flat colour.
- **Contrast** is measured from pixels, not from a token: the worst background pixel behind every piece of text. The small greys went a step darker in light and lighter in dark for it. In B the lowest is 4.74:1 in light and 5.45:1 in dark; in A 4.64 and 5.45; in C 4.54 and 4.72. Disabled words are not held to 4.5:1.

## Corners

Inner = outer − gap, never under 2px.

| | What |
| --- | --- |
| 4 | What holds things: card, search field, composer, segmented control, menu, panel, sheet, toast. Also the + key, beside the search field and floating on Decks |
| 3 | What stands alone: button, chip, deck pill, input |
| 2 | What sits inside: picture, quote, menu row, segment, key cap, checkbox, badge |
| 1 | Marks: the deck square, dots |

## Logo

The placeholder is “Neon Notch”: a bookmark in two bands. The header's card stack becomes the mark, in a box of the same size, so the word does not move. It is drawn by this skin alone; the live app's wordmark, icons, favicon and manifest are untouched.

| | Light | Dark |
| --- | --- | --- |
| Beside the word | `#0135e1` | `#7091ff`: thin bands need more than the fill blue's contrast on near black |
| App icon | White on `#0135e1` | White on `#1a4fff` |

The app icon has the 4px corner, a favicon tile 2px. The token sheet shows both, and favicons at 32px and 16px.

## Choices the owner can reverse

1. The + docked inside the Timeline composer follows the nesting rule (4px field, 4px gap, so 2px). A + that stands alone is 4.
2. Bars are solid, not frosted.
3. The background is version B. A and C are one attribute away (`data-sc-bg`).
4. On dark, hover goes lighter and pressed goes darker.
5. Main buttons stay ink; blue is kept for the + key and for state.

### Round 3 · Blue backgrounds

Open `/lab/speed-combined-r3-astra/bg` with fixtures. Filter with `?bg=apex`,
`?bg=datum` or `?bg=slipstream`. Add `&grain=off` or `&theme=dark` to isolate
a treatment. Each frame uses the same Cozy grid. The tile repeats behind
the controls and cards. Only the secondary tab and card count need stronger
ink against the canvas.

Choices the owner can reverse include showing all three by default and
starting with grain on. Apex keeps most of the contrast in the upper right.
Datum lines up with the phone filters at the reference size. Slipstream
takes its diagonal from the notch.

Minimum text contrast in Chrome at 390 × 844, taking the lower result
across both grain states and sampling the background under visible glyphs
with text fill hidden against the computed foreground color.

| Study | Light | Dark |
| --- | ---: | ---: |
| Apex | 5.45 | 6.93 |
| Datum | 5.14 | 6.61 |
| Slipstream | 6.33 | 7.06 |
