# Round 4 · Pocket Cards

Open `/lab/round-4` or `/lab/round-4/controls` in the [fixture lab](../README.md).
[Tokens](tokens.css) · [Skin](../../../src/lab/skins/round4.css) · [Workspace](../../../src/lab/round4/Workspace.tsx)

Pin, Pinned, + and Save deck have flat faces. Hover deepens the fill. Press scales it down slightly for 90ms. The gold key has a faint inner rim and the keyboard focus ring sits clear of the face. The 3px ledge, offset shadow and hard ring around Add are gone. Soft shadows help separate floating controls from pictures, menus from cards and sheets from the page.

This is one refinement of Lively. The tilted stack beside Nunito Black, periwinkle canvas, butter jots and eight full-colour deck strips carry the personality. Compact crops square and Cozy keeps the original ratio. On phones the field stays under the tray. Blue underlined links turn purple on Share and on the address inside a card. The lab simulates visits and previews tab order without opening the invented sites. Changes last for the current session on the screen.

## What the references changed

| Reference | Detail carried through |
| --- | --- |
| [2023](https://www.pinterest.com/pin/550424385731592023/) | The contact picker gives search a quiet surface and puts one decisive action beside the composer. The phone field and blue + use that hierarchy. |
| [3646](https://www.pinterest.com/pin/550424385731593646/) | The Owners list keeps actions small and clear beside dense rows. The builder uses restrained row actions and a single filled Open button. |
| [3642](https://www.pinterest.com/pin/550424385731593642/) | Short labels distinguish the workflow cards. A compact Hand-picked badge states the deck type, leaving the strong colour for deck identity. |
| [3632](https://www.pinterest.com/pin/550424385731593632/) | The Page Style sheet suggested the paper segment on a tinted track, soft circular close control and simple switch. |

## Audit log

| Review | Change kept |
| --- | --- |
| Emil Kowalski | Reserve both label widths, spring the confirming glyph and open a sheet from the tapped card. Skip travel with reduced motion and keyboard input. |
| Impeccable | Remove repeated heavy edges, separate navigation from toggles and give empty results, Undo and blocked copies useful actions. |
| UI/UX Pro Max | Keep 44px phone targets around smaller icons. Test foregrounds on hover, press, dark surfaces and all eight strips. |
| shadcn improve | Split live controls from still specimens, share control parts and clean up timers. Keep the existing Menu and Popover. |
| Addy Osmani | Use native dialog focus handling, make the shut tray inert and restore focus after removing a row. Exercise long labels, narrow screens and layout stability. |
| Anthropic frontend design | Keep the distinctive stack, fanned covers, bright deck strips and yellow notes. Give each deck one clickable cover. |
| Jakub Krehel, Better UI | Nest radii around insets, match stroke weight to labels, contain overlay scrolling and limit hover effects to fine pointers. |

Where the guidance differed, the owner's flat buttons took priority over extra elevation. Strong colour stays on objects and important actions. Navigation stays quiet. The existing kit supplies the components and CSS supplies the motion. No library or skill files ship with the lab.

## Choices the owner can reverse

- Add cards at the end of the deck so the existing rows and tab order stay put.
- Keep Pin neutral until selected. The global Pinned filter stays gold throughout.
- On a narrow phone show only the other destination in the header. The heading names the current page.

## Reproduce

Run `VITE_MEMEX_FIXTURES=1 npx vite --port 5465 --strictPort`, then
`node design/explorations/shots-r4.mjs http://localhost:5465 <output-directory>`.
Use an output directory outside the repository. Set `CHECK=1` to skip writing images.
The comparison specimen uses Round 3's skin on a new fixture page because Round 3 had no controls sheet.
The close-up includes the creation action (+), Pinned, Pin and Save deck.
Run `node design/explorations/contrast.mjs` for both palettes.
