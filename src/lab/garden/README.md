# Garden lab

**Exploration only. Nothing here ships.** Four directions for HyperGarden as a colourful garden of flowers, and a fifth page that combines them. The real grid, cards, search field, sheet and timeline rail, on 288 invented links.

```bash
VITE_MEMEX_FIXTURES=1 npx vite --port 5183 --strictPort
```

Open `http://localhost:5183/lab/garden`. The bar on top switches concept and theme (keys `1`–`5` and `D`; `/` goes to the field). Everything is in the address: `?concept=herbarium|living|walk|rings|full`, `?theme=light|dark`, `?bed=`, `?show=tend|prune`, `?wash=bloom`. Reloading puts the garden back as it was.

The route has the same gate as the other labs (`src/router/index.tsx`): a dev server started with `VITE_MEMEX_FIXTURES`. It is not linked from the app and not in a build.

## The five pages

| | What it tries | What to press |
| --- | --- | --- |
| 1 Floral herbarium | A card is a numbered plate: number and date over the picture, source and variety under the title, its bed at the foot. An index of the 19 beds | A bed; “Untended” at the end of the index |
| 2 Living blooms | A link under 48 hours old has a hairline ring in its bed's hue. Its flower then loses petals and its picture loses colour, until it is dormant at 120 days; the words never fade. Beds with a rule show what arrived | “Let time pass”, a “+3 new” badge, Tend, Prune |
| 3 Walk the garden | Seven links from at least six months ago along one path, one from this day in an earlier year first | Walk the garden, a stop, Wander again, Replant today |
| 4 Fluid and growth rings | Five watercolour washes on the canvas, moved by the app's own fluid. The rail's ticks are petals, one row a month; the dial is one ring a season, split by flower | Drag the rail; Whisper or In bloom |
| 5 Full HyperGarden | The quietest part of each. Freshness is only the age in the bed's hue, the walk is one low row that closes, the dial shows only while the rail is used | All of the above |

## Colour

Six flowers, each a hue and a petal form of its own: cornflower, iris, poppy, marigold, peony, sage. A flower says which bed something is in and nothing else. Royal blue, and visited-link purple in the dark, stay the one signal for pressing, focus and “on”.

- Fills are for dots, petals, ticks and washes, always beside the bed's or season's name. Words in a hue use its darker (or lighter) ink.
- No coloured edge down one side of a card and no band along its top; the fresh ring goes all the way round.
- `garden.test.ts` checks that `garden.css` and `petals.ts` agree, that hue inks pass WCAG AA on canvas, card and chip, and that the quiet inks and the signal pass AA on bare canvas over any three washes at full strength.

## Files

| File | What |
| --- | --- |
| `GardenLab.tsx`, `garden.css` | The page, its state and its look, scoped to `html[data-garden]` |
| `petals.ts`, `life.ts` | The palette and beds; ageing, seasons, walks and rings (pure) |
| `petalFluid.ts`, `PetalCanvas.tsx` | The washes, on the motion in `src/utils/fluid.ts`; a still gradient without WebGL |
| `RingRail.tsx`, `GrowthRings.tsx` | The petal rail, on `scrollRailRules.ts`; the dial |
| `GardenCard.tsx`, `Beds.tsx`, `Walk.tsx`, `Bloom.tsx`, `plate.ts` | The pieces |
| `data.ts`, `art.ts` | Invented links (`.example` sites) and their drawn pictures |

## Open questions

- “+3 new” is a count of things not looked at, which [`VISION.md`](../../../VISION.md) rules out (“no unread counts”). It is here because the brief asked for it. A quieter version is the bed's flower opening fully when something arrived, with no number.
- Dead addresses are invented here. The app does not check whether a page still answers.
- “Last tended” is not stored. Concept 2 would need a date for it, or would have to use the saved date.
