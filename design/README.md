# memex design, as it is now

The one look is **Memory Cards** (only look since 2026-11-17). This page is the summary and the map; detail lives in the linked files, and when code and docs disagree, the code wins.

| Where | What |
| --- | --- |
| `src/styles/cards/tokens.css`, `kit.css` | The tokens (`--mc-*`) and the kit (`.mc-*`), the source of truth |
| `src/components/cards/` | The kit's components: compose these for new surfaces |
| `/styleguide` (signed in) | Every component in every state, light, dark and Plex |
| [`memory-cards/README.md`](memory-cards/README.md) | The original brief: references, proportions, the brand framing |
| [`memory-cards/SHIPPED.md`](memory-cards/SHIPPED.md) | What shipped, the choices made along the way, density and work mode |
| [`memory-cards/REFINEMENT-NOTES.md`](memory-cards/REFINEMENT-NOTES.md) | Pass 2: critique, token changes, alternatives `x01`–`x12` |
| [`../JOYFUL_SYSTEMS.md`](../JOYFUL_SYSTEMS.md) | The brand's abstract design language (palette, spacing, motion, sound) |
| [`../DESIGN.md`](../DESIGN.md), [`../GUI.md`](../GUI.md) | The retired Pastel Sky look, history only (tag `classic-design-final`) |

## The idea

memex belongs to **Joyful Systems**: “Make work feel like play.” It should feel like a **memory toy**: each save is a chunky card with a coloured label strip, each space a cartridge-like pill, the whole a shared memory bank the owner and many agents read and write. It's also a high-performance tool, which is why density and work mode exist.

- **Items are large, options are sparing.** One obvious action per card; everything else behind one ••• menu.
- **Every save is a card** with a label strip naming its space on the space's colour. Jots fill with their space's colour; notes tint from it.
- **Spaces have colours** the owner chooses (`profiles.color`), or eight automatic ones by creation order.
- **Colour lives on the label strip, pills, dots and fills, never as an edge down the side or a band along the top** of a card, row or panel.
- **Calm, not compulsive.** No unread badges, streaks or nagging (see [`VISION.md`](../VISION.md) → Principles).

## Foundations

| | |
| --- | --- |
| Type | Hero 80, h1 44, h2 32, h3 26, body 18, labels 16 (px). Headings Nunito (default) or IBM Plex Sans (Settings → Font); UI and content Inter; the `memex` wordmark Nunito Black |
| Spacing | 4–64 px steps |
| Radii | 12, 16, 28, 40, pill; nested radii stay concentric |
| Controls | 60 px, small 48, never under 44 |
| Motion | 120, 200, 280 ms; `prefers-reduced-motion` and `prefers-reduced-transparency` honoured |
| Colour | Eight space colours, light and dark; the page tinted by the owner's OKLCH canvas swatch (Settings → Canvas) |
| Icons | Lucide, outlined |
| Sound | Cue sounds on by default (the Joyful Systems rule says off by default: an open question in `memory-cards/README.md`) |

The phone app mirrors the tokens in core `tokens/memoryCards.ts`; `src/styles/memoryCards.test.ts` fails if they drift.

## Navigation

- **Desktop:** a top bar (wordmark, Journal · Cards · Decks · Tasks, the gold Pinned button, Inbox with its count, account) over one scrolling column. Opens on Decks.
- **Phone:** a bottom tab bar with + beside it; opens on the Journal.
- **Space pills** on Cards, Decks, space boards and Tasks; a compact sticky copy once they scroll away; a drop tray on every card drag ([`docs/spaces-row.md`](../docs/spaces-row.md)).
- **One field searches and saves** on Cards: typing filters; Enter or + saves. On a phone it sits at the bottom, within thumb reach.
- **⌘K** goes anywhere: pages, spaces, decks, jots.
- Menus, panels and pickers all sit on one Popover primitive ([`docs/popovers.md`](../docs/popovers.md)).

## Density and work mode

Added with Decks (2026-12-12, [`docs/decks.md`](../docs/decks.md) → Density).

| | What | Default |
| --- | --- | --- |
| **Cozy** | The Memory Cards look, unchanged | Phone (one column) |
| **Compact** | Smaller grid: 16:10 picture or none, two-line 15 px title, a 28 px label strip in the space's colour, 20 px corners and gaps | Desktop |
| **Dense** | The List in 34 px rows (44 px on touch): icon, title, host, space dot, date | |

Compact and Dense are **work mode**: no card-drop animation or “✓ Saved” stamp, no cue sounds, no hover lift or press travel, smaller radius and type. Space colours, the gold pin, the pills and the wording stay. Switch it in the View panel, beside Cards' ••• on a desktop, on the Decks and deck pages, on the public share page, or with **D**. Stored per device, read before the first frame; a saved view or a deck may carry its own.

## Phone first

The web app installed on a phone is the main client ([`docs/phone-web-app.md`](../docs/phone-web-app.md)): the full-screen fix for the installed app, the keyboard inset (`--mc-kb`), swipe-down sheets, + and Paste beside the tab bar, the share sheet through the iOS Shortcut, long names that step down to fit. Every change is checked at 375, 390, 430 and 1440 px wide with layout shift about 0, and every action shows on screen without waiting for the network ([`docs/instant-save.md`](../docs/instant-save.md)).

## Open design questions

From [`memory-cards/README.md`](memory-cards/README.md) → open decisions and [`ROADMAP.md`](../ROADMAP.md) → Open items: sound on or off by default; Nunito or Plex as the default heading font; ship or retire the tags UI (hidden today); deck components on `/styleguide`; decks in the drop tray.
