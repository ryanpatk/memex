# Round 2: Swiss Hyperlink

Exploration only. Nothing here ships. Tokens: [`tokens.css`](tokens.css). Seen at `/lab/round-2`.

## Reference synthesis

Ryan gathered 13 visual references (10 Pinterest pins inspected via public metadata thumbnails, plus `enjoy.dev` and `butterfly.so/pond`; `microsoft.design` was gated by Cloudflare and interpreted from Ryan's notes). Stripped of individual products, they converge on six clear rules:

1. **Sharp or near-zero radii.** Images, cards, and layout panels sit at `0px` (refs 1, 7, 9, 11), deliberately stepping away from Apple's soft rounded rectangles. Only interactive controls take a subtle `2px` edge so 44px phone targets stay readable as buttons.
2. **Tighter spacing proportions.** Clean modular margins and tighter gutters (`16px` desktop / `12px` phone) do the visual grouping without soft boxes or drop shadows (refs 5, 6, 8, 9, 10, 12).
3. **Square-ratio sharp imagery in grids.** Visual bookmarks crop cleanly to `1:1` sharp squares in Compact grid views so varied photography and colourful content form a rhythmic catalogue rather than uneven rounded bubbles (ref 1).
4. **Bold, vibrant colour variety used deliberately.** Neutral white/ink grounds stay crisp while vivid accents punch cleanly in controlled places—never smeared across page backgrounds or card tints (refs 1, 5, 7, 13).
5. **Strong grotesque type and favicons as identity.** Tight, confident sans-serif typography paired with crisp favicons gives every link instant provenance on the open web (refs 2, 5, 6, 9, 11). Compatible with medium-bold outlined iconography (`2px` stroke) so a future bold outline Memex logo (ref 4) fits without re-skinning the UI.
6. **Raw HTML hyperlink styling as Memex's signature web primitive.** Classic underlined royal blue (`#0033cc` light / `#7ca6ff` dark) and visited purple (`#5e1ea6` / `#c59bff`) celebrate the hyperlink itself—especially on public Share pages, which deliberately omit scraped text and saved images (ref 11).

### Which Round 1 direction they point to

They point directly to **Swiss grid** as the structural foundation, refined with two targeted loans from **Joyful signal** and **Utilitarian index**:

- **From Swiss grid (the base):** Pure white `#ffffff` / near-black `#0d0e11` paper, 1px hairline and heavy ink rules, zero drop shadows, `0px` cards and images, strong Inter typography with tabular figures, ink primary buttons, and the **round Joyful-blue `+` button** as the one playful element.
- **From Utilitarian index:** `2px` radius on interactive controls/inputs/chips, tighter margins (`24px` desktop / `12px` phone), and aligned right-hand metadata columns in Dense list rows (using tabular Inter instead of monospace).
- **From Joyful signal:** Full-strength Joyful colour fills **only on Cozy card strips and Deck tiles** (where colour helps recognise collections at a glance), while Compact and Dense stay calm with crisp `8px` colour squares.

## What changed from Round 1

| Area | Round 1 Swiss | Round 2 (`round-2`) | Driven by |
| --- | --- | --- | --- |
| Grid gutters & page margins | 32px / 24px desktop, 16px phone | 24px / 16px desktop, 12px phone | Refs 5, 6, 8, 10 |
| Radii | `0px` everywhere (except `+`) | `0px` images/cards/panels; `2px` buttons/inputs/chips | Refs 1, 7, 9, 11 + phone ergonomics |
| Compact grid images | Variable aspect ratio | Sharp `1:1` square thumbnails | Ref 1 |
| Hyperlink tokens | None (`--x-accent-ink` only) | `--x-link` `#0033cc` (`#7ca6ff` dark) & `--x-link-visited` `#5e1ea6` (`#c59bff` dark), underlined | Ref 11 |
| Deck colour hierarchy | 8px square everywhere | Filled Joyful strip on Cozy & Deck tiles; 8px square on Compact & Dense | Refs 1, 5, 7, 13 + Signal loan |
| Favicons | Small muted prefix | Elevated crisp `16px` identity markers in rows, builder, detail, and Share | Refs 2, 5, 6, 11 |

## Accent rules

- **Joyful blue `#5077ff`** appears only on the signature **`+` button**. Its deeper step `#2549d6` (`#9db6ff` dark) handles focus rings, selection outlines, and the wordmark.
- **Classic HTML royal blue `--x-link`** (`#0033cc` light, 9.0:1; `#7ca6ff` dark, 7.6:1) and **visited purple `--x-link-visited`** (`#5e1ea6` light, 9.5:1; `#c59bff` dark, 8.3:1) appear on external URLs (Card Detail) and link titles on the **public Share page**, always underlined. In-app Everything titles remain ink so the workspace stays calm.
- **Gold `#ffc928`** stays flat on the Pinned button (`#a87e00` edge, 3.6:1) and pinned card corner marks.
- **Deck colours** fill the label strip on **Deck tiles and Cozy cards** (under `#15181d` dark ink, 5.9:1 to 11.6:1), and drop to an **`8px` colour square** (`--x-marker-*`, >= 3.0:1 on white) on Compact cards and Dense rows. Never a side edge or top band on a card or panel.
- **Connection nod (ref 3):** In the desktop 2-panel builder, cards already in the active deck show a thin horizontal deck-coloured connector tick at their right edge—a tiny visual nod to linking cards to a deck without adding clutter.

## The one signature playful element: the `+` button

Unchanged from Round 1 Swiss: a 36px (44px on phone) Joyful-blue circle resting 1px proud on a 2px deeper-blue ledge (`#2549d6`), in an interface where every card, image, and panel is sharp-cornered and flat. Hover lifts 1px and turns the `+` 90° (`200ms`); press drops it flush (`120ms`); focus draws a 2px ink ring 3px out; disabled flattens to well grey; reduced motion removes all movement and rotation.

## Faithfulness to Joyful Systems

- **Colour:** Full eight-colour Joyful palette + gold + Joyful blue preserved by hue and name, tuned for WCAG AA contrast both as fills (Cozy/deck tiles) and 8px markers (Compact/Dense).
- **Type:** Inter Variable for all UI and reading, Nunito Black retained on the `memex` wordmark, tabular figures on counts and dates. Stays within the 2-font-file budget (Inter variable + Nunito 900).
- **Iconography:** Lucide outlined icons at `1.75–2px` stroke (`2.5px` on `+`), clean and sturdy enough to pair naturally with Ryan's future bold outline logo (ref 4).

## New Round 2 lab mocks (fixture data only)

1. **Raw-hyperlink public Share page** (`/lab/round-2?only=share` and full-viewport `/lab/round-2/share`): Classic Web 1.0 inspired public deck—royal-blue underlined link titles (including one visited-state example in classic purple), crisp favicons, site domain + path, optional curator note, zero scraped text or saved thumbnails, plus `"Save whole deck"` and per-link `"Add"` controls. Phone-first (`390px`) and desktop (`1440px`), light and dark.
2. **Optional 2-panel deck builder** (`/lab/round-2/builder`): Desktop-only split workspace (ref 2)—Everything's sharp square grid on the left, the active deck being assembled on the right (`Open N tabs`, `Share`, live link list, one-click add/remove, plus the tiny ref-3 connector mark on included cards). On phone (`<= 760px`), automatically collapses to the single-column Everything flow with the standard phone bottom bar.
3. **Sharp Card Detail view** (`/lab/round-2/detail`): Modeled on ref 9—minimal top bar (`← Back` + deck marker), large `0px`-radius hero image with tight frame, title + timestamp row, crisp hairline metadata table (favicon + site, raw royal-blue underlined URL, saved date, deck squares), curator note, and two sharp bottom actions (`Open link`, `Add to deck`).

## Accessibility & open questions

- Every text, link, visited-link, control-edge, focus-ring, strip-ink, and deck-marker pairing is verified by `node design/explorations/contrast.mjs` (>= 4.5:1 text/links, >= 3.0:1 UI borders/markers/glyphs).
- Touch targets remain >= 44px on phone (`390px`) across Share, Detail, and Everything, with safe-area bottom spacing and no horizontal overflow.
- **Decisions for Ryan:**
  1. **Square `1:1` crop in Compact grid vs. variable masonry:** Does cropping visual bookmarks to `1:1` sharp squares in Compact feel cleaner and faster to scan, or should Pinterest/tall photos keep their natural aspect ratio?
  2. **Raw hyperlink blue scope:** Keep classic underlined royal blue strictly on the public Share page and Card Detail URLs, or also let link titles in Dense list rows adopt it?
  3. **Deck colour strip split:** Keep filled Joyful strips on Deck tiles & Cozy cards (8px square on Compact/Dense), or use 8px squares everywhere?
