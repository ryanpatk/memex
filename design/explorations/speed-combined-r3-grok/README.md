# Speed · Combined · round 3 (blue only)

Four richer blue-only grounds for [Combined](../speed-combined/README.md). The components, type, corners and blue are Combined’s. Nothing moves. Green is not in these canvases.

```bash
VITE_MEMEX_FIXTURES=1 npx vite --port 5475 --strictPort
open http://localhost:5475/lab/speed-combined-r3-grok/bg
```

`?bg=ramp|points|horizon|beam` shows one. `?theme=light|dark`. Grain covers the whole ground unless `?grain=0`. `?marks=1` and `?plate=1` turn on the two prototypes.

| File | What |
| --- | --- |
| [`canvas.css`](canvas.css) | The four fields and the grain tile |
| [`character.css`](../../../src/lab/speed-combined-r3/character.css) | Registration marks and the plate stamp |
| [`Backgrounds.tsx`](../../../src/lab/speed-combined-r3/Backgrounds.tsx) | `/lab/speed-combined-r3-grok/bg` |

## The four

Each field is opaque blue, not a grey page with a tint in one corner. Shapes fade out over that field, so a pixel is never darker (light) or lighter (dark) than the stops below. Grain is a 128px inline SVG turbulence tile, black-blue in light and pale-blue in dark, about 8% at a speck.

| `?bg=` | Gesture | Where it shows |
| --- | --- | --- |
| `ramp` | Pale at the top of the header, sky by the cards, a corner core at the top right | The header itself is the ramp |
| `points` | Three blooms: top right, left edge, low right | The header goes pale on the left and deeper on the right |
| `horizon` | A hard band through the tab row | Full width, then the field below is quiet |
| `beam` | A shaft from the top right down across the page, cooler light in the bottom left | The right side and the lower gutter |

Light stops: field `#e8edf8`, mid `#d8e6fa`, sky `#cce0f9`. Dark stops: deep `#070e20`, navy `#0c1736`, lift `#0e1d4d`. Nothing in the light field is darker than `#cce0f9`, nothing in the dark field is lighter than `#0e1d4d`.

## Contrast

Measured from pixels behind text on Everything, phone, Cozy, with grain on (the lower of the two). The pair is the third ink (`#4f5662` / `#99a0ac`, the word “cards”) on the deepest ground pixel behind it. Disabled words are not held to 4.5:1. Grain off sits higher, because the speck is gone.

| `?bg=` | Light | Dark |
| --- | --- | --- |
| `ramp` | 5.17 | 6.05 |
| `points` | 5.53 | 6.64 |
| `horizon` | 4.84 | 5.44 |
| `beam` | 5.53 | 6.64 |

## Character

Industrial, fast, precise, confident. Marks and Plate are built. The other four are proposals.

1. **Registration marks** (`?marks=1`). 8×1px hairline ticks in the four corners.
2. **Plate stamp** (`?plate=1`). Mono serial `MX-04` plus the concept name, fixed in the top row. It takes no layout.
3. **Machined focus.** A 1px blue stroke, 2px outside the control, square to the 3px corner. No glow.
4. **Gauge ticks.** A short run of 1px ticks under the search, 32px apart. Fits Horizon.
5. **Rule travel.** The active Everything / Decks underline moves in 140ms, once, no bounce.
6. **Notch fiducial.** The Neon Notch at 10px in place of a deck’s colour dot. One blue, no second palette.

## Choices the owner can reverse

1. Grain is on by default.
2. The plate sits centred on the count row, clear of the wordmark and the pinned button.
3. Ramp is the default when `?bg=` is omitted on a screen wearing this direction.
