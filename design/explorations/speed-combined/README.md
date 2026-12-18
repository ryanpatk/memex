# Speed · Combined

The speed explorations merged into one system. **It changes how things look, not where they are or what they do.**

> **2026-12-17:** Combined became **Hypergarden**, the app's look ([`design/hypergarden/README.md`](../../hypergarden/README.md)). Its tokens, canvases, skin and options moved to `src/styles/hypergarden/` and are scoped to `html[data-hg]`; the paths below are where they were. The lab page and `?bg=`, `?grain=`, `?logo=` still work in dev.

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
| [`canvas-blue.css`](canvas-blue.css) | The six blue backgrounds, the grain, and what words need to stay readable on them |
| [`options.css`](../../../src/lab/speed-combined/options.css), [`options.tsx`](../../../src/lab/speed-combined/options.tsx) | The + in the field, the character switches, and the switcher |
| [`skin.css`](../../../src/lab/speed-combined/skin.css) | Component rules a token can't express |
| [`tokens.ts`](../../../src/lab/speed-combined/tokens.ts) | The palette as data; a test fails if it drifts from the CSS, drops under AA, or a corner is written by hand |
| [`LabCombined.tsx`](../../../src/lab/speed-combined/LabCombined.tsx) | The lab page |
| [`notch.svg`](../../../src/lab/speed-combined/notch.svg) | The placeholder logo, copied from `design/logo-neon` (`4648256`) |
| [`notch-closed.svg`](../../../src/lab/speed-combined/notch-closed.svg), [`logo.css`](../../../src/lab/speed-combined/logo.css), [`logo.ts`](../../../src/lab/speed-combined/logo.ts) | The closed mark and its pulse |
| [`Backgrounds.tsx`](../../../src/lab/speed-combined/Backgrounds.tsx) | `/lab/speed-combined/bg`: the versions side by side |

### Options

Each is a query parameter that works on the lab page, on `/lab/speed-combined/bg` and, with `?lab=speed-combined`, on any screen. The lab page has a switcher for all of them.

| Parameter | Values | Default |
| --- | --- | --- |
| `bg` | `a1` … `a6` (blue only), `a`, `b`, `c` (the first round) | `b` |
| `grain` | `off`, `low`, `med` | `low` on `a1` … `a6`, off on `a` and `b` |
| `plus` | `separate`, `inline` | `separate` |
| `plusStyle` | `filled`, `divider`, `expand` (with `plus=inline`) | `filled` |
| `deckSel` | `tick`, `tint`, `label` | none: a 1.5px blue edge |
| `logo` | `notch`, `closed`, `pulse-loop`, `pulse-beat`, `pulse-once` | `notch` |
| `char` | any of `ticks`, `mono`, `focus`, `scan`, with commas, or `all` | none |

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
- **Contrast** is measured from pixels, not from a token: the worst background pixel behind every piece of text. The small greys went a step darker in light and lighter in dark for it. In B the lowest is 4.76:1 in light and 5.45:1 in dark; in A 4.63 and 5.45; in C 4.53 and 4.72, at any scroll position. Disabled words are not held to 4.5:1.

## Blue backgrounds

Six bolder versions with no green ([`canvas-blue.css`](canvas-blue.css)). Each is at most four gradients and a grain tile in the same single still layer.

| | What | Lowest contrast, light · dark |
| --- | --- | --- |
| `a1` Core | One dense electric core off the top right corner, falling fast | 4.58 · 5.45 |
| `a2` Twin | Two lights in facing corners, so the page has a diagonal | 5.07 · 5.45 |
| `a3` Navy | A navy middle inside an electric ring: a ramp from deep to bright | 4.75 · 5.45 |
| `a4` Edge | The top edge lit from end to end, and faintly from below | 4.81 · 5.07 |
| `a5` Horizon | A blue field closed by one precise line of light, eight degrees off level | 4.64 · 4.67 |
| `a6` Flood | The whole page in blue, brightest at the corner | 4.64 · 5.34 |

- **Contrast** is the worst single pixel behind any enabled words, grain included, on 20 screens at four scroll positions. With `grain=med` the words on the canvas go to full ink; the lowest is then 4.94 in light and 4.58 in dark.
- **Grain** is one 180px inline SVG tile, blue and white specks in light, black and pale blue in dark. Black specks in light only turned the blue grey.
- **Words on the blue** take a stronger ink. What scrolls over it (day labels, section heads) gets a small paper plate, and the top bar carries its own copy of the canvas so its words keep their ground.
- **Recommended:** `a3` if the aim is bold, `a1` for the same idea a step calmer.

## The + in the field

`?plus=inline` puts the key inside the search field; it saves exactly as before. The field keeps 4px, the key is inset 4px and takes 2px.

| | Phone | Desktop |
| --- | --- | --- |
| Field | 44px high | 40px high |
| Key | 36 × 36 | 32 × 32 |
| Target | 44 × 44 | 40 × 40 |

`filled` is a blue key. `divider` is the glyph alone past a hairline. `expand` is tinted at rest and becomes a 72px blue “Save” while the field has focus. The Timeline composer's + and the floating + on Decks stay as they are.

## Character

Four switches, off by default:

- **`ticks`:** a ruler on the lines that frame the page.
- **`mono`:** places and filters in Geist Mono, and decks numbered.
- **`focus`:** corner marks close on what is under the pointer (grey) or has focus (blue).
- **`scan`:** one pass of light along the field when it wakes or saves, and down a picture under the pointer. Still under reduced motion.

## Corners

Inner = outer − gap, never under 2px.

| | What |
| --- | --- |
| 4 | What holds things: card, search field, composer, segmented control, menu, panel, sheet, toast. Also the + key, beside the search field and floating on Decks |
| 3 | What stands alone: button, chip, deck pill, input |
| 2 | What sits inside: picture, quote, menu row, segment, key cap, checkbox, badge |
| 1 | Marks: the deck square, dots |

## The card edge

One edge for everything that holds content on the page, exactly what a card in the Everything grid wears. Five tokens ([`tokens.css`](tokens.css)), set by one rule (“The card edge” in [`skin.css`](../../../src/lab/speed-combined/skin.css)) and nowhere else. The app's own `--mc-sh-card` and `--mc-sh-card-hover` follow them. The corner is 4px.

| Token | State | Light | Dark |
| --- | --- | --- | --- |
| `--sc-edge` | Rest | `#14171c`, 24% | White, 20% |
| `--sc-edge-hover` | Hover | `#14171c`, 56% | White, 42% |
| `--sc-edge-press` | Pressed | 1px `#111317` | 1px `#f1f3f6` |
| `--sc-edge-focus` | Keyboard focus, inside the focus ring | 1px `#0135e1` | 1px `#7091ff` |
| `--sc-edge-on` | Selected, the open deck, a drop target | 1.5px `#0135e1` | 1.5px `#7091ff` |

Rest and hover are 0.5px on a retina screen; elsewhere they are 1px, at 12% · 11% at rest.

- **Worn by:** cards in the grid, Timeline and Inbox; deck tiles; the open deck; the shared deck; the deck builder; task rows; the list's and the table's frame.
- **Pictures** lie 4px inside the edge on deck tiles, as they do on cards.
- **Not by:** what floats (sheets, menus, toasts: a stronger line and a shadow), fields and buttons (a stronger line, since it is their only edge), bars docked to the screen's edge, and dashed empty slots.

### The open deck

Three ways to mark it in the list without a heavier edge, at `/lab/speed-combined?only=deck` or `?deckSel=` on `/decks`. Keyboard focus adds the usual ring outside each.

- **`tick`:** the neutral edge in every state, and one 14px blue corner, 2px thick, at the top right. A rail down the side was left out: this repo doesn't mark cards with a colour edge.
- **`tint`:** the edge blue at 1px over a faint blue fill, the way a pressed control says “on”. **Recommended.**
- **`label`:** the neutral edge in every state, and “Selected” in small blue Geist Mono.

A phone opens a deck on its own page, so its list never shows this state.

## Logo

The placeholder is “Neon Notch”: a bookmark in two bands. The header's card stack becomes the mark, in a box of the same size, so the word does not move. It is drawn by this skin alone; the live app's wordmark, icons, favicon and manifest are untouched.

| | Light | Dark |
| --- | --- | --- |
| Beside the word | `#0135e1` | `#7091ff`: thin bands need more than the fill blue's contrast on near black |
| App icon | White on `#0135e1` | White on `#1a4fff` |

The app icon has the 4px corner, a favicon tile 2px. The token sheet shows both, and favicons at 32px and 16px.

### Closed, and the pulse

`?logo=`, and every version side by side at `/lab/speed-combined?only=logo`.

The two parts' slanted edges already lay on the same lines, so closing the bottom left gap only runs them on to the left band: the outer edge to (10, 58), the inner one to (18, 41.71), the mirror of the right side. The result is one 8-unit band, open at the top right, and exactly the outline of a stroke along `M54 10H14V49.85L32 35.945L50 49.85V21`. At 16px the closed mark is the clearer of the two: the old gap is 1.5px there and blurs.

The pulse runs along that centreline, from the open end, anticlockwise. It is a stack of see-through strokes, one dash each, that share a head and differ in length, so the light builds up from a long tail to a hot front; wider strokes make the glow. CSS moves `stroke-dashoffset`. No filter and no library.

| `logo` | Timing |
| --- | --- |
| `pulse-loop` | One pass every 1.5s, no rest |
| `pulse-beat` | 2.7s: a strong pass (0 to 620ms), a shorter one (300 to 860ms), then 1.84s of rest |
| `pulse-once` | 900ms on load, 850ms on each save |

| | Mark | Tail | Light | Front | Glow |
| --- | --- | --- | --- | --- | --- |
| Light | `#0135e1` | `#2f7dff` | `#27c4ff` | `#c4f6ff`: pure white reads as a hole on a pale ground | `#12a5ff` |
| Dark | `#7091ff` | `#9fc0ff` | `#9befff` | `#ffffff` | `#4fc8ff` |

- **Saving** needs no code: CSS reads the +'s own “saved” state, so it answers saves made from Everything's search field, not the Timeline composer's.
- **The only script** lays the SVG over the header's mark as it mounts (the app's `Wordmark` is untouched).
- **Reduced motion:** the closed mark, still.

## Choices the owner can reverse

1. The + docked inside the Timeline composer follows the nesting rule (4px field, 4px gap, so 2px). A + that stands alone is 4.
2. Bars are solid, not frosted.
3. The background is version B. A and C are one attribute away (`data-sc-bg`).
4. On dark, hover goes lighter and pressed goes darker.
5. Main buttons stay ink; blue is kept for the + key and for state.
6. The defaults are unchanged until picked: background B, a separate +, no character, the two-part Notch.
