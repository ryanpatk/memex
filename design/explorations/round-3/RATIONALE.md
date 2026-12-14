# Round 3 · Pocket Cards

Open `/lab/round-3` in the [fixture lab](../README.md). [Tokens](tokens.css) · [skin](../../../src/lab/skins/round3.css) · [interactive examples](../../../src/lab/round3/Workspace.tsx).

**Start with Lively on a phone.** In Swiss Hyperlink a jot, a bookmark without a picture and a task could all look like a few lines of type between rules. A deck was often just a dot. The current app makes those differences easy to spot. Pocket Cards brings back the warm jot paper, cool canvas, coloured labels and a little depth under the two keys you reach for.

The **blue +** is the signature. The field and the key move together to the bottom on a phone. Search as you type, then press + or Enter to save. When building a deck, the tray sits immediately above that field. The other touches explain the objects. A miniature stack sits beside the Nunito Black wordmark, actual cards fan out on the deck cover and the same colour identifies a deck in the grid, tray and detail. These are prototypes, including the mark.

## One layout, two settings

| Element | Calm | Lively |
| --- | --- | --- |
| Canvas and jots | Cool grey and pale cream | Periwinkle and butter yellow |
| Card and deck | A small coloured name or count on a neutral strip | The entire bottom label carries the deck colour |
| Active deck and detail | Colour under the Layers glyph | Colour under the glyph and name |
| Wordmark and Share | Two aligned cards, eight small squares | Tilted three-card stack, eight angled swatches |
| Keys and primary action | 1px ledge, ink primary, 150ms confirmation | 3px ledge, blue primary, 210ms confirmation and a pin tilt |

Both use the eight Memory Cards colours, gold for Pinned and the original blue for +. The label ink holds at least 4.5:1 even on the blue. In dark mode the paper and canvas go navy, the jot becomes warm brown and bright labels keep dark ink. A card outside a deck keeps the same strip height. It has no invented deck name.

## What stays precise

- Compact crops to 1:1. Cozy reserves each picture's natural ratio before decode. The app's virtualized masonry grid keeps short text cards useful between pictures. Phone gaps are 10px in the prototype, desktop gaps 12px. Picture, control and card radii are 4, 7 and 10px.
- Inter carries titles, sites and tabular counts. Compact titles use 14/18 with a two-line clamp. Nunito Black names decks and pages. Lucide glyphs pair with words and checks so colour is never the only indicator.
- A deck cover opens Edit and its Add cards button goes to the same builder. Everything has a Builder toggle. At 900px and below, expand the tray to see and remove members. The card itself still opens detail. The separate + or check changes membership, without reordering the source grid.
- The save key travels on press in 90ms. Opening a card takes 160ms. Save feedback, membership checks and pins respond locally and settle with transforms and opacity. The status message floats outside layout. Reduced motion removes transitions and animations, keeping the counts, checks, fill and live announcement. Desktop shortcuts include / for search, P for pinning in detail and Escape to close.
- The phone field uses 16px type and safe-area padding. Controls have 44px targets. The dialog keeps keyboard focus inside, and the deck picker uses the kit's Menu and Popover. The focus ring is 2px.

## What came from the references

| References in the brief | What survived |
| --- | --- |
| 1, 5, 6, 8 and 10 | Square crops, compact intervals, colourful objects on a quieter surface, balanced groups of thumbnails |
| 2 (Arc) and 15 (Rex) | A tinted workspace, favicons, two aligned pane headers, desktop key hints and a small state dot |
| 4, 7 and 13 (Pond) | A bold silhouette beside the wordmark, firm type and short corners, colour on things you can pick up. The mark is provisional. Microsoft was interpreted from the brief. |
| 9 | One big picture, a tight title and source, and a direct route to deck membership |
| 11 | Underlined royal blue and visited purple exclusively on Share links and the detail URL |
| 12 and 14 | A quiet reading surface around the stronger accents. Perplexity was interpreted from the brief and Round 2. |

Reference 3's map connections stay for later. Here the deck name, matching colour and check already answer where a card went.

## How to compare

Use the gallery's screen controls to compare two phone frames, then switch the desktop dial below. Open full size to try the phone layout on a device. The direct paths under `/lab/round-3/` are `everything`, `builder`, `detail`, `decks` and `share`. Add `?dial=calm&theme=dark&density=cozy` or `?tray=open` on the builder. Lively, light and Compact are the review defaults.

The interactive examples compose the real Wordmark, MemoryCard, LabelStrip, Menu and MasonryLayout with original illustrated fixtures. Their search is a local text filter. Saves, pins, visited examples and hand-picked membership stay in that frame until reload. Open tabs previews the launch order. Nothing publishes a share or opens example sites. The **App grid** tab dresses the full fixture app, including its existing toolbar, data and navigation. Use its four-way comparison to judge just the skin on identical content. The current app has no split builder, so its column shows an open deck. Round 2 on a phone shows its original fallback.

Run `node design/explorations/contrast.mjs` for both themes and settings. With the fixture server on 5464, run `node design/explorations/shots-r3.mjs http://localhost:5464 <outside-folder>` for 390×844 at 2× and 1440×900 at 1×, plus labelled comparisons. The script also samples 375px and 430px, logs layout shift and checks prototype target sizes, overflow, reduced motion and square crops. This is a Chromium review. Physical iPhone keyboard and safe-area behaviour still need a device pass before shipping.

## Choices the owner can reverse

1. Start with Lively. Calm keeps the deck names readable in a busier grid with less competition for the pictures.
2. Keep the phone field at the bottom and move Decks into the header. The App grid tab keeps today's tab positions for comparison.
3. Use a small stack beside the existing wordmark while the final logo is undecided.
