# Speed · Instrument Panel

One of the “speed” explorations: a visual language for memex made of cool neutrals and one electric blue. **It changes how things look, not where they are or what they do.** It is worn only in the dev-only lab; the live app is untouched.

The idea is a measuring instrument. Surfaces are quiet, lines are one device pixel, every value sits in fixed-width figures, and the one saturated colour on the panel means something is on.

## See it

```bash
VITE_MEMEX_FIXTURES=1 npx vite --port 5471
open http://localhost:5471/lab/speed-instrument            # ?theme=dark · ?only=screens|compare|components|tokens
node scripts/shoot-speed-instrument.mjs <out dir>          # every screenshot, light and dark
```

The screens are the real app on made-up data wearing the skin. Any page can wear it: add `?lab=speed-instrument` (and `&theme=dark`), for example `/everything?view=grid&density=compact&build=dk-pins&lab=speed-instrument`.

| File | What |
| --- | --- |
| [`tokens.css`](tokens.css) | `--si-*` values and how they map onto the app's `--mc-*` tokens |
| [`skin.css`](../../../src/lab/speed-instrument/skin.css) | Component rules a token can't express |
| [`tokens.ts`](../../../src/lab/speed-instrument/tokens.ts) | The palette as data; a test fails if it drifts from the CSS or drops under AA |
| [`LabInstrument.tsx`](../../../src/lab/speed-instrument/LabInstrument.tsx) | The lab page |

## Colour

Neutrals, hue near 258: `0 #ffffff` · `25 #fafbfc` · `50 #f4f5f7` · `100 #eceef1` · `200 #dfe2e7` · `300 #c8ccd4` · `400 #9aa1ad` · `500 #7c8390` · `600 #5b626e` · `700 #3c424d` · `800 #242830` · `850 #1e2229` · `900 #111317` · `950 #0a0b0e`.

| | Light | Dark |
| --- | --- | --- |
| Electric blue (fill) | `#0f4cff` | `#2e66ff` |
| Hover / pressed | `#003ef0` / `#0032c7` | `#1f58f5` / `#1547d6` |
| Blue as words | `#0f4cff` | `#7ea4ff` |
| Focus line | `#0f4cff` | `#5c8aff` |
| “On” tint | `#e9efff` | `#14213f` |

**Where blue may go:** the save key, the current tab's line, focus, selection, anything switched on, the pin glyph, and links. Nowhere else. The main button on a panel (“Open 6 tabs”) is ink, so it never competes with a signal.

- Solid blue means one of two things: save, or ticked.
- “On” is blue words, a 1px blue line and a tint, so it never relies on colour alone.
- A deck's own colour becomes a 6px LED beside its name, pulled a third of the way to grey.

## Type

- **Words:** Inter, already in the app. 22 / 17 / 15 / 14 / 13 / 12, weights 400 to 600.
- **Values:** Geist Mono at 14 and 11: counts, dates, times, hosts and keys. The same face at 11 in capitals labels what a value is (`46 CARDS`).

Geist Mono is self-hosted (one 23 KB latin file, [SIL Open Font License](../../../src/lab/speed-instrument/fonts/LICENSE-Geist-Mono.txt)). Without it the readouts fall to a different mono on each platform, with different widths, and they carry the look.

## Shape

- Radii: chip 4, control 6, card 8, sheet 12. Nested: inner = outer − gap, never under 2. A card is 8 with a 4px inset, so its picture is 4.
- A line is one device pixel: 0.5px on a retina screen, 1px elsewhere. Draw it with a shadow, because some engines round a 0.5px border up.
- Cards have no shadow. Only what floats (menu, toast, sheet) gets one, tight and soft.

## Motion

- A state arrives in **0 ms** and leaves in 100 ms.
- Things that travel take 140 ms, a phone sheet 160 ms, on `cubic-bezier(0.16, 1, 0.3, 1)`; exits use `cubic-bezier(0.4, 0, 1, 1)`.
- Nothing scales, lifts or overshoots.
- Skeletons are a flat well with a 900 ms linear sweep. Reduced motion removes the sweep.

## Choices the owner can reverse

1. Main buttons are ink, not blue.
2. Deck colours are LEDs, not filled strips.
3. The phone's two tabs are underlined words, not a segmented control (same slots, 44px tall).
4. Header controls on a phone are drawn at 36px and pressed at 44px.
5. A card in no deck has no line above its source.
6. The deck fan is three squared pictures in a row.

## Found on the way, in the live look

Fixed inside this skin only; each is worth a small fix in the app whichever direction wins.

- On a phone, a deck row's Hide or ✕ button covers the end of the title.
- Dense rows draw a rounded line and a straight one on top of each other.
- On a wide screen the Timeline composer's save key touches the bottom of its field.
- On the shared page, the last line of a link often loses its underline.
