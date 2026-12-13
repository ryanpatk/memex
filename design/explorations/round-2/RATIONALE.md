# Round 2: Swiss Hyperlink

Exploration only. Nothing here ships. Tokens: [`tokens.css`](tokens.css). Seen at `/lab/round-2`.

## Reference synthesis

Ryan gathered 15 visual references (10 Pinterest pins inspected via public metadata thumbnails, plus `enjoy.dev`, `butterfly.so/pond`, `perplexity.ai`, and `superlogical.com/rex` including its `og.jpg` and Mac product screenshots; `microsoft.design` was gated by Cloudflare and interpreted from Ryan's notes). Stripped of individual products, they converge on eight clear rules:

1. **Quiet, muted base with rare, meaningful accents** (ref 14 — Perplexity, alongside refs 5, 7, 12, 13, 15): A warm, restrained alabaster light ground (`#fafaf8`) and quiet charcoal dark ground (`#151618`) with whisper-quiet hairlines (`#deded8` / `#2d3036`), rather than stark `#fff`/`#000` glare or colour washed across chrome. Colour appears only when it carries clear meaning.
2. **Native, keyboard-first utility with crisp side-by-side panes** (ref 15 — Rex, alongside ref 2 — Arc): Side-by-side panes separated by a single `1px` hairline, each anchored by a compact `36px` pane header bar (title + muted context left, compact icon actions right), subtle active-paper vs. quiet-stone surface contrast between panes, small meaningful status indicators (never unread badges), and quiet desktop keyboard hints (`/` · `A` · `O` · `Esc` · `?`).
3. **Sharp or near-zero radii** (refs 1, 7, 9, 11): Images, cards, and layout panels sit at `0px`, deliberately stepping away from Apple's soft rounded rectangles. Only interactive controls take a subtle `2px` edge so 44px phone targets stay readable as buttons.
4. **Tighter spacing proportions** (refs 5, 6, 8, 9, 10, 12, 15): Clean modular margins and tighter gutters (`16px` desktop / `12px` phone) do the visual grouping without soft boxes or drop shadows.
5. **Square-ratio sharp imagery in Compact grids; natural ratios in Cozy** (ref 1 + Ryan's decision): Visual bookmarks crop cleanly to `1:1` sharp squares in Compact grid views for rhythmic catalogue scanning, while Cozy preserves each image's natural aspect ratio.
6. **Bold colour variety kept rare and disciplined** (refs 1, 5, 7, 13, 14, 15): Full-strength Joyful palette hues punch cleanly in small, meaningful markers (`8px` deck squares on Compact, Dense, and Deck tiles; filled strips reserved strictly for Cozy) while one tactile playful element (the round blue `+` button) carries the Joyful toy character—mirroring how Rex pairs one joyful jewel icon with an ultra-clean monochrome tool.
7. **Strong grotesque type and favicons as identity** (refs 2, 4, 5, 6, 9, 11, 15): Tight, confident sans-serif typography paired with crisp favicons gives every link instant provenance on the open web. Compatible with medium-bold outlined iconography (`2px` stroke) so a future bold outline Memex logo (ref 4) fits without re-skinning the UI.
8. **Raw HTML hyperlink styling as Memex's signature web primitive** (ref 11 + Ryan's decision): Classic underlined royal blue (`#0033cc` light / `#7ca6ff` dark) and visited purple (`#5e1ea6` / `#c59bff`) appear strictly on the public Share page and Card Detail URLs, while Everything stays calm charcoal ink.

### What we took from Rex (ref 15)

- **Crisp side-by-side pane headers & active-vs-supporting surface contrast** (`ScreenshotMac.webp`): In the desktop 2-panel builder (`/lab/round-2/builder`), both panes carry a compact `36px` hairline header bar (`Everything · 8 cards` on crisp `--x-paper` left; `■ Kitchen shortlist · Hand-picked` on quiet `--x-bg` right) so the two workspaces feel native and calm without thick dividers or shadows.
- **Native keyboard-first micro-hints** (`ScreenshotMac.webp`, `1jx3349-light.webp`): Quiet inline desktop keycaps (`/` search, `Esc` close, `?` shortcuts in the builder status foot; `O` open, `A` decks, `P` pin in Card Detail), hidden on touch/phone.
- **Small, meaningful status indicators (no unread hooks)**: A quiet `6px` state dot + concise mode label (`Opened via Deck → Add cards` / `Hand-picked`) in the builder pane header and footer—signalling live state without attention noise.

### Which Round 1 direction they point to

They point directly to **Swiss grid** as the structural foundation, softened toward **Perplexity's muted warmth** (ref 14) and refined with targeted loans from **Utilitarian index** and **Joyful signal**:

- **From Swiss grid (the base):** Hairline hierarchy, zero drop shadows, `0px` cards and images, strong Inter typography with tabular figures, ink primary buttons, `8px` deck colour squares, and the **round Joyful-blue `+` button** as the one playful element.
- **From Perplexity (ref 14):** Warm muted alabaster (`#fafaf8`) / quiet charcoal (`#151618`) ground, whisper-quiet card hairlines (`--x-line`) instead of heavy black bars over every card, and strict accent restraint (no loud full-width colour slabs across open decks or the 2-panel builder).
- **From Utilitarian index:** `2px` radius on interactive controls/inputs/chips, tighter margins (`24px` desktop / `12px` phone), and aligned right-hand metadata columns in Dense list rows (using tabular Inter instead of monospace).
- **From Joyful signal:** Full-strength Joyful colour fills **strictly at Cozy** (when zooming in on individual cards), while Deck tiles, Compact cards, and Dense rows stay quiet with crisp `8px` colour squares.

## What changed from Round 1

| Area | Round 1 Swiss | Round 2 (`round-2`) | Driven by |
| --- | --- | --- | --- |
| Ground & hairlines | Stark `#ffffff` / `#0e0e0f`, heavy `#0c0c0d` card rules | Muted alabaster `#fafaf8` / charcoal `#151618`, quiet `#deded8` / `#2d3036` card hairlines | Ref 14 (Perplexity) |
| Grid gutters & page margins | 32px / 24px desktop, 16px phone | 24px / 16px desktop, 12px phone | Refs 5, 6, 8, 10 |
| Radii | `0px` everywhere (except `+`) | `0px` images/cards/panels; `2px` buttons/inputs/chips | Refs 1, 7, 9, 11 + phone ergonomics |
| Compact grid images | Variable aspect ratio | Sharp `1:1` square thumbnails | Ref 1 |
| Hyperlink tokens | None (`--x-accent-ink` only) | `--x-link` `#0033cc` (`#7ca6ff` dark) & `--x-link-visited` `#5e1ea6` (`#c59bff` dark), underlined | Ref 11 |
| Deck colour hierarchy | 8px square everywhere | Quiet 8px vivid Joyful square on Compact, Dense & Deck tiles; filled Joyful strip strictly at Cozy | Ref 14 restraint + Refs 1, 5, 7, 13 |
| Favicons | Small muted prefix | Elevated crisp `16px` identity markers in rows, builder, detail, and Share | Refs 2, 5, 6, 11 |

## Accent rules

- **Joyful blue `#5077ff`** appears only on the signature **`+` button**. Its deeper step `#2549d6` (`#9db6ff` dark) handles focus rings, selection outlines, and the wordmark.
- **Classic HTML royal blue `--x-link`** (`#0033cc` light / `#7ca6ff` dark) and **visited purple `--x-link-visited`** (`#5e1ea6` light / `#c59bff` dark) appear on external URLs (Card Detail) and link titles on the **public Share page**, always underlined. In-app Everything titles remain charcoal ink so the workspace stays calm.
- **Gold `#ffc928`** stays flat on the Pinned button (`#a87e00` edge) and pinned card corner marks.
- **Deck colours** are rare and clearly meaningful: crisp **`8px` vivid Joyful squares** (`--x-marker-*`, >= 3.7:1 on paper) on Compact cards, Dense rows, Deck tiles, open deck footers, and the 2-panel builder; full-strength **filled label strips** appear **only at Cozy** (under `#15181d` dark ink, 5.9:1–11.6:1). Never a side edge or top band on a card or panel.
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

## Locked Round 2 decisions (Ryan, Dec 13, 2026)

1. **Image crop by density:** **Compact grid** crops images to sharp `1:1` squares (ref 1) for rhythmic catalogue scanning; **Cozy** keeps each image's natural aspect ratio (and keeps filled Joyful label strips).
2. **Hyperlink blue scope:** Classic underlined royal blue (`--x-link`) and visited purple (`--x-link-visited`) appear **only** on the **public Share page** and the **Card Detail URL**. Everything (Grid, Cozy, Compact, and Dense list rows) stays calm charcoal ink, matching Perplexity's muted base with rare, meaningful accents (ref 14).
3. **Two-panel builder entry (desktop only):** **Both** entry points—an explicit `Split builder` toggle right on Everything's toolbar, AND automatic opening when the user clicks `Add cards` / `Edit` from a deck. On phone (`< 900px`), both stay in the single-column phone flow.

## Accessibility & open questions

- Every text, link, visited-link, control-edge, focus-ring, strip-ink, and deck-marker pairing is verified by `node design/explorations/contrast.mjs` (>= 4.5:1 text/links, >= 3.0:1 UI borders/markers/glyphs).
- Touch targets remain >= 44px on phone (`390px`) across Share, Detail, and Everything, with safe-area bottom spacing and no horizontal overflow.
- **Remaining open points for implementation:**
  1. **2-font budget:** Keep Inter Variable + Nunito 900 (browser-slanted italics in notes), or move the wordmark to an SVG so Inter italic stays?
  2. **Cozy vs. Deck tiles strips:** With Perplexity's restraint applied, Deck tiles now use a quiet stone footer + `8px` vivid Joyful square (filled strips strictly at Cozy). Confirm whether Deck tiles should stay quiet or keep filled strips.
