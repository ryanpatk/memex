# memex design, as it is now

The one look is **Memory Cards** (only look since 2026-11-17). Since Milestone A (2026-12-12) it is worn lightly: the app is utilitarian by default and the Memory Cards character is kept in a few named places (below). This page is the summary and the map; detail lives in the linked files, and when code and docs disagree, the code wins.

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
- **Every save is a card** with a label strip naming the first deck that shows it, on the deck's colour (a card in no deck keeps the strip, neutral, with no words on its left).
- **Decks have colours:** a deck's own (`decks.color`, eight to pick from), else the colour of the space it came from (`profiles.color`, or eight automatic ones by creation order), else neutral.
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

## The utilitarian turn (Milestone A, 2026-12-12)

memex is one searchable view of every card plus lots of cheap decks, so the working screens are plain: neutral surfaces, 8-point spacing, smaller radii, tight type, a strong search bar, counts always visible. The Memory Cards character stays only in:

- the **label strip** in the card's or deck's colour;
- the gold **Pinned** button;
- the **wordmark**;
- **deck tiles** on the Decks page (small memory cards);
- the **share page** header;
- **empty states** (one calm line);
- the **save stamp and sound**, at Cozy only.

Still never a colour edge down a side or a band along the top. Every menu, panel and picker is the Floating-UI Popover (a Sheet on a phone); every action that removes or reorganises has an Undo toast; reduced motion is honoured; touch targets are at least 44 px.

## Navigation

- **Desktop:** a top bar (wordmark, Go to, the X · Pinterest · YouTube sync keys, light/dark, account; the Inbox is hidden for now) over one scrolling column. Timeline and Tasks are in the account menu and ⌘K.
- **Phone:** a bottom tab bar (Everything · Decks) with + beside it.
- **Every device opens on Everything:** a phone in Timeline, a desktop in the Compact grid, then the layout it used last.
- **The search bar is the hero:** typing filters; Enter or + saves; operators stack as chips under it; facet chips beside them; the count and sort beside the bar ([`docs/library-views.md`](../docs/library-views.md)).
- **Decks are the only way to organise:** S saves a search or a selection as a deck, A adds to one, and a drop tray of recent decks opens on every link drag ([`docs/decks.md`](../docs/decks.md)).
- **⌘K** goes anywhere: decks, links, notes, tasks, jots, pages.
- Menus, panels and pickers all sit on one Popover primitive ([`docs/popovers.md`](../docs/popovers.md)).

## Density and work mode

Added with Decks (2026-12-12, [`docs/decks.md`](../docs/decks.md) → Density).

| | What | Default |
| --- | --- | --- |
| **Cozy** | The Memory Cards look, unchanged | |
| **Compact** | Smaller grid: 16:10 picture or none, two-line 15 px title, a 28 px label strip in the deck's colour, 20 px corners and gaps | Everything, on every device; a deck page on a phone |
| **Dense** | The List in 34 px rows (44 px on touch): icon, title, host, date | A deck page on a desktop |

Compact and Dense are **work mode**: no card-drop animation or “✓ Saved” stamp, no cue sounds, no hover lift or press travel, smaller radius and type. Label-strip colours, the gold pin and the wording stay. Switch it in the View panel, beside Everything's ••• on a desktop, on a deck page, on the public share page, or with **D**. Stored per device, read before the first frame; a saved view or a deck may carry its own.

## Cards that say what was saved (Milestone B1, 2026-12-13)

A saved post or page leads with its words, not its address ([`docs/library-views.md`](../docs/library-views.md) → What a card says).

- **A post** reads like a message: a small author line (20 px round avatar, or the initial on a neutral disc when there is none; name; @handle; date), then the text, then its picture, then a quoted post in a block with a full neutral border. 8 lines at Cozy, 4 at Compact, one row at Dense, 12 with “more” in Timeline, all of it in the open card.
- **A page** is title, then a few lines of what it says, then the site.
- The avatar is never the card's picture. No engagement numbers. The label strip stays the only place colour goes; the quoted block is framed in neutral, never marked down one side.
- Text is plain text: links in the open card are tappable and open in a new tab, nothing else is interpreted.
- A card just saved keeps a fixed shape while its words are fetched, with a quiet placeholder, so nothing on the page moves when they arrive.
- The kit's pieces: `.mc-avatar`, `.mc-post-by`, `.mc-post-text`, `.mc-post-quote`, `.mc-card-says` (`src/styles/cards/content.css`; shown in `/styleguide`).

## Phone first

The web app installed on a phone is the main client ([`docs/phone-web-app.md`](../docs/phone-web-app.md)): the full-screen fix for the installed app, the keyboard inset (`--mc-kb`), swipe-down sheets, + and Paste beside the tab bar, the share sheet through the iOS Shortcut, long names that step down to fit. Every change is checked at 375, 390, 430 and 1440 px wide with layout shift about 0, and every action shows on screen without waiting for the network ([`docs/instant-save.md`](../docs/instant-save.md)).

## Open design questions

From [`memory-cards/README.md`](memory-cards/README.md) → open decisions and [`ROADMAP.md`](../ROADMAP.md) → Open items: sound on or off by default; Nunito or Plex as the default heading font; ship or retire the tags UI (hidden today); deck components on `/styleguide`; how much of Cozy's whimsy to keep now that Compact is the default everywhere.
