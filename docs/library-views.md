# Everything: the search bar, chips and layouts

> **Since 2026-12-12 (Milestone A) the Library is Everything**, at `/everything`, and it is home on every device. This first part describes it as built. The part below the line, “Library views (decision 15A)”, is the feature as first built on 2026-11-01 and is kept as history: saved views, sorting and the Table still work that way; the tabs, type chips and Space filter it describes are replaced by the chips here. Decisions: [`DECISIONS.md`](DECISIONS.md) → “Everything + Decks (Milestone A)”. Decks: [`decks.md`](decks.md).

## The bar

The search bar is the page's hero (`components/cards/EverythingBar.tsx`). It **searches as you type** and **saves on Enter** (a link, a jot, `[] ` a task, ⌘/Ctrl↵ a note, through the capture sheet). Beside it: the **count** of what's shown, always visible, and **Sort**. `/` focuses it. On a desktop it sticks to the top; on a phone it scrolls with the page, the count sits in the chip row, and sort and density are under •••.

**Esc** stops selecting first, then clears the typed words, then the chips.

## Operators and chips

Typed in the bar, parsed in core (`packages/core/src/query.ts`), and the same in ⌘K and in a deck's rule:

| | |
| --- | --- |
| `word word` | Every word must match, any order, accents ignored |
| `"exact phrase"` | The words together |
| `-word` | Leave out cards that match it |
| `site:example.com` | Links on that site |
| `type:link` · `note` · `task` · `image` · `video` · `post` | That kind of card (`post` = a saved post with its author, today a post on X) |
| `from:@handle` | Posts by that author (the `@` is optional) |
| `deck:<name>` | Cards a deck shows |
| `today` · `yesterday` · `last week` · `last month` | When it was saved (quote the words to search for them) |

An operator filters as soon as it is typed. It **stacks as a chip** under the bar when you press space after a `key:value`, or Enter when the text has an operator in it; Enter with plain words saves instead. Backspace in an empty field removes the last chip; each chip has its own ✕.

**Facet chips** sit under the bar (they scroll sideways on a phone) and write the same address: **All types ▾** (Links, Posts, Notes, Tasks, Images, Videos), **Site ▾** (where it was saved from, and your most saved sites), **Decks ▾** (In any deck, **No deck** = `in:loose`, then each deck; it stays while the Deck Builder is open, to build a deck from an old one). They are worked out from what you have: site, type, source, deck. There is no tag facet. The **Saved ▾** facet is hidden for now (`SHOW_SAVED_FACET`, 2026-12-19); `saved:`, the date words and `?saved=` still filter and show as a chip. **Save as deck** (S) is at the end of the row. Leaving To-Read keeps all of it: the Everything link drops only `show=read`.

They replaced the space pill row and the View panel's Show, From and Unfiled.

## Layouts

**Grid · List · Table · Timeline**, in the ••• View panel (`?view=`). A phone starts in **Timeline**; a desktop in the **Grid** at Compact density, then whichever it used last (remembered per device). Table isn't offered on a phone.

**Timeline** (`components/cards/TimelineView.tsx`) is what the Journal became: the Journal's feed and renderers, newest at the bottom, with the composer docked under it. The bar and chips filter it; the count reads “N entries”. Jots show here and only here match plain words: a search that asks for a type, site, source, deck or tag leaves them out. There is no selection in Timeline; **S** still makes a deck that follows the search. **J** switches to it.

The View panel keeps density, more sorts, **saved views** (they work as before; one that filters by a space still applies but no longer lights up as active) and **Select cards**.

## What a card says

A link keeps the words it was saved for (`excerpt`, `content_meta`, `content_status` on the row; core `linkContent.ts` is the one place that reads them: `cardText`, `cardAuthor`, `cardPicture`, `postTitle`, `linkCardTitle`). The cards lead with those words (`components/cards/cards.tsx`, `PostParts.tsx`, `src/styles/cards/content.css`).

| | A post | A page |
| --- | --- | --- |
| **Grid, Cozy** | Author line (20 px round avatar or the initial, name, @handle, the date it was saved), up to 8 lines of the text, the post's picture, a quoted post in a framed block | The picture when it is a real one, title (3 lines), excerpt (3 lines), site |
| **Grid, Compact** | Author line, 4 lines, a 56 px thumbnail only when the post has media (beside the words; under them on a phone) | Title, excerpt (2 lines), site and date on the label strip |
| **List, Dense** | One row (44 px on touch, 34 px with a mouse): X mark, @handle, the text, the date it was saved | Unchanged |
| **Timeline** | Like a message: up to 12 lines with a “more” button, media inline, the quoted post framed | Title, description, the first lines of the excerpt |
| **Open card** | Author block (with “posted …”, when the post was written), the whole text as plain text with its links tappable (new tab, `rel="noopener noreferrer nofollow"`, never opened for you), the quoted post, a quiet source line | The picture, title, the whole excerpt, the source line |

- A post has no title of its own: wherever one is needed (List, Table, a deck's rows, ⌘K, the sheet's heading for screen readers) it is the first 80 characters of the text, worked out when drawn.
- An author's avatar is never the card's picture (`cardPicture` drops it, on old rows too). No like, repost or view numbers anywhere.
- The text is always drawn as text: markup in it shows as typed, and only `http(s)` addresses become links.

### The date a card shows

Every card and row shows **when the item was saved** (`created_at`; core `shownDate`), the date the default sort (Newest saved), the `saved:` filter and the Timeline's days go by: the label strip (Compact), a post's author line, a List row, the Table's Saved column, a deck's rows, the open card's “saved …”. Each is a `<time>` with the full date as its tooltip (“Saved Dec 3, 2024, 4:05 PM”). For a synced bookmark that is when it was bookmarked on the platform (`savedAt`, [`extension-sync.md`](extension-sync.md)).

- **Never `updated_at`**, which moves whenever a row changes (a resync merging its lists, a fetched preview, an edit) without the item being saved again. It is shown only where it says so: the Table's Updated column, and a List row under the Recently updated sort, which reads “Updated …” so the date matches the group (Today, This week…) the row sits in. A note's editor says “Edited …” and a finished task “Done …”.
- **A post's own date** (when it was written, `content_meta.created_at`) is in the open card only, as “posted …”. Until 2026-12-20 the post cards and post rows showed it, and List rows showed `updated_at`.
- Checks: `src/components/cards/cardDates.test.ts` (and a sweep that fails on any new read of an updated date in the interface), core `stream/sort.test.ts` → `shownDate`, `journal/feed.test.ts`; `scripts/check-everything.mjs` → dates.
- **A card just saved holds its shape.** While `content_status` is `pending` and the card is under two minutes old, it is drawn at a fixed size (a post: 4 lines Cozy, 3 Compact, no picture or quoted block; a page: the small picture block, two title lines, the excerpt lines), with a quiet placeholder where the words will go. The words arrive in that room, so nothing moves; the full card is drawn the next time it mounts. A read that fails or is skipped leaves an ordinary link card.
- The read behind a save (`src/data/createLinkSaves.ts`) asks memex-scraper once (`POST /api/scrape`), then writes excerpt, content_meta and status in one quiet change ([`instant-save.md`](instant-save.md)). With demo data a stand-in answers (`src/dev/demoScraper.ts`), so nothing leaves the machine.
- In Timeline a post with words stands on its own; only bare links from one site still fold into a “N saved on …” run.
- Estimated heights for the virtualized grid: `utils/memoryCardEstimates.ts` (`postCardHeight`, `compactPostHeight`).

## Selecting

**X** selects the card under the pointer or with focus; ⌘/Ctrl-click, Shift-click a range, ⌘/Ctrl A everything shown; a long press on a phone. The bar: `N selected · New deck · Add to deck… · Open N · Copy · Delete`, on a phone `New deck · Add to deck · Open · Share`. **S** New deck, **A** Add to deck…, **O** opens the card, **⇧O** opens the selection, **D** density. All keys: the Keys sheet (`?`).

## Back to top

A quiet key (an arrow, the shared hairline, no hard shadow) at the bottom right once Everything, To-Read or a deck's page has scrolled about a screen: past the scroll area's height, never under 600px or over 800px (`src/components/cards/backToTopRules.ts`). Pressed, it goes to the top in a short glide; from more than a screen down it jumps to a screen away first, so a 20,000-card grid isn't drawn row by row on the way up. With reduced motion it is one jump, and it appears without the settle. Focus lands on the page's heading (Everything's, a deck's name), so a keyboard isn't left on a button that has just gone. Hidden, it is `inert` and `aria-hidden`, out of the tab order.

It watches the shell's one scroll area (`.mc-shell-main`, and the window in case a view scrolls that) with a passive listener read once a frame; React hears about it only when it shows or goes, so scrolling stays at 60fps (`scripts/bench-grid.mjs`, 20,046 cards). Where it sits is CSS (`src/styles/cards/shell.css` → Back to top): 24px in on a desktop, left of the Deck Builder's panel when it is open, above the selection bar; on a phone, above the search field, the builder's tray, the selection bar or the + on a deck's page, and hidden while the tray is opened up or the keyboard is up. The Timeline scrolls its own feed, newest at the bottom, so it has none. Its look: `src/styles/hypergarden/backtop.css`.

## The address

`?q=` (the words, written 350 ms after typing stops), `?type=`, `?source=`, `?site=`, `?from=<handle>`, `?saved=today|yesterday|week|month`, `?deck=<id>`, `?in=deck|loose`, `?sort=field:dir`, `?view=grid|list|table|timeline`, and the older `?space=`, `?tags=`, `?untagged=1`, which still filter. `?space=<id>` with one space is rewritten to that space's deck (`?deck=`); a space with no deck yet shows a “Space: <name>” chip.

Old addresses redirect and keep their query (`src/router/redirects.ts`): `/library` → `/everything`; `/journal` and the old `/` → Timeline; `/home` → Everything; `/spaces/:id` → that space's deck.

## Checks

`scripts/check-everything.mjs`: landing on a phone and a desktop, the bar's items, the redirects, Tasks off the bar but in ⌘K and the account menu, operators stacking as chips and changing the count, facet chips, `type:task`, Timeline and its composer, the layout remembered, Back to top (hidden until a screen down, out of the way at both sizes, Enter, reduced motion, the builder, To-Read, none in the Timeline; on a deck's page in `scripts/check-decks.mjs`). `scripts/check-link-content.mjs`: posts and pages in every layout and density on a phone and a desktop, the open card, markup shown as text, `type:post` and `from:`, and a save whose words arrive without the card moving. `scripts/check-shift.mjs` loads the Posts pages and both open cards. Unit tests: `packages/core/src/linkContent.test.ts`, `src/data/linkSaves.test.ts`, `src/utils/cardsGrid.test.ts`, `packages/core/src/query.test.ts`, `src/router/redirects.test.ts`, `src/components/cards/backToTopRules.test.ts`, `src/components/cards/BackToTop.test.ts`. Grid speed: [`library-grid-performance.md`](library-grid-performance.md).

## Choices the owner can reverse

In [`decks.md`](decks.md) → “Choices the owner can reverse” and [`DECISIONS.md`](DECISIONS.md): the landing layouts, bare date words as operators, when an operator stacks, the phone's bar at the top, no selection in Timeline, jots dropping out of filtered searches, the “Unfiled” tab replaced by Loose (now No deck in the Decks menu), the default sort (Newest saved since 2026-12-19).

Back to top (2026-12-19): when it shows (one screen, 600–800px); the jump then glide from far away; its place (bottom right, 24px in; 16px on a phone) and size (40px, 44px on a phone); none in the Timeline; hidden while a phone's tray is opened up.

Link content (Milestone B1, 2026-12-13):

- A just-saved card is held for two minutes at a fixed shape; a held post shows no picture or quoted block until it is next drawn.
- Link titles run to 3 lines in the grid. Post text is 17/24 px at Cozy and 14/20 px at Compact; blank lines in a post are closed up on grid cards (kept in Timeline and the open card).
- Compact: the thumbnail sits beside the words on a desktop and under them on a phone; on a phone the @handle is dropped from the author line when there is a name; a page's date goes on the label strip.
- Dense: the @handle column is 15 characters wide (8 on a phone).
- The type menu reads Links, Posts, Notes, Tasks, Images, Videos.
- A post's open card with no picture has no picture block; the source line shows only when the words are stored.
- The web app doesn't copy a post's text into the link's description.
- Timeline's “more” appears from an estimate of the length (about 44 characters a line), not a measurement.
- A post with words is not folded into a Timeline run.

---

# Library views (decision 15A): history

> **Since 2026-11-17 memex wears Memory Cards only.** This page records the feature as first built, in the classic look (the sidebar, filter chips and frosted stack it mentions are at tag `classic-design-final`). The behaviour carried over; where it moved (space pills instead of the sidebar, the ••• View panel instead of tabs and chips, the Inbox page instead of the tray) is in the coverage table in `design/memory-cards/README.md` and in `design/memory-cards/SHIPPED.md`.

**Status:** built 2026-11-01 (branch `m5a-library-views`). Sources: `ROADMAP.md` §5 Phase 1 (“Library: Table view and saved views (Unfiled, From X, From YouTube)”) and §8 decision 15 (“15A; the Table ships as a toggle in either view”), the round-5 mock 15A on `/mocks`, `TODO.md` (“15A Library view tabs (All · Unfiled · From X · From YouTube · Table)”) and `CONTEXT.md` (**Saved view**: a named set of Library filters with a layout and sort).

## What 15A is

Saved views sit **above the content as a row of tabs with counts**. Filters sit below them. **Save view** turns the current filters into a new tab. The sidebar stays a short map (Journal, Library, Inbox, Tasks, spaces): views live with the content they filter. Gallery (masonry), List and **Table** are one layout switch that works in any view.

## Behaviour

- **Tabs (Library only, `/library`).** Built-in tabs: **Everything · Unfiled · From X · From Pinterest · From YouTube**, then your saved views in the order you made them, then **Save view**. Each tab shows how many items it holds. A source tab with nothing in it stays hidden until it has something.
- **Which tab is lit** is worked out from the filters in the URL: the tab whose filters equal the current ones. Change a filter and no tab is lit; the row then offers **Save view** with a suggested name (“Links from X”, “Unfiled notes”…). Layout and sort never unlight a tab.
- **Opening a tab** applies its filters. A saved view also brings back its layout and sort. Built-ins keep whatever layout you're in.
- **A saved view's menu** (the ··· on the open tab): Rename…, Update view (saves the current layout and sort into it; offered only when they differ), Delete view (gone at once, Undo for 6 seconds, like every other delete).
- **Filters.** The type chips (Notes · Links · Tasks) stay. New beside them: **Source** (X, Pinterest, YouTube, Web) and, in the Library, **Space** (Unfiled or any space). Empty = everything, as before. Capturing while the Space filter holds exactly one space files the new item there, the same rule the space pages follow.
- **Sort** (a menu in the filter row, and the Table's column headers): Newest saved (the default since 2026-12-19; it was Recently updated), Recently updated, Saved date, Title, Type, Source, Space. Grid and List follow it too; List keeps its Today / This week… groups for date sorts and is one plain list otherwise. A row's date is the one its group goes by: when it was saved, or “Updated …” under Recently updated (→ The date a card shows).
- **Table.** Columns: Title (picture or favicon, or the type glyph), Type, Source, Spaces, Tags (only while tags are shown, `SHOW_TAGS_UI`), Saved, Updated. Click a header to sort, again to flip. Narrow widths drop Type, then Updated, then Source. Done tasks stay in the table, dimmed.
  - Rows behave like the List's: a link row opens its details in place (a row below), a note row opens the editor, a task's check marks it done. Selection, ⌘/Ctrl-click, Shift-click ranges, ⌘/Ctrl A, the selection bar and Undo work exactly as in the grid.
  - Keyboard: ↑/↓ (and Home/End) move between rows, Enter opens, X selects, Delete or Backspace deletes (with Undo).
- **Space pages** (`/spaces/:id`) get the Table, Sort and Source, but no tabs: 14B turns them into boards.

## State and storage

- URL: `?type=`, `?tags=`, `?untagged=1` (unchanged), `?source=x,youtube`, `?space=unfiled,<spaceId>`, `?sort=title:asc` (absent = newest saved; Recently updated is written as `sort=updated:desc`), `?view=table` (absent = grid; `list` as before). Every view is a deep link.
- Saved views live in Supabase table `saved_views` (migration `20261101200000_add_saved_views.sql`): `id`, `user_id`, `name`, `definition` (JSON: `{ filters, sort, layout }`), `position`, timestamps, RLS like every other table. Not localStorage, because a saved view is something you made: the walk-away guarantee needs it in the vault (`views/<id>.json`, ROADMAP §3.3) and on every device.
- Logic (definitions, matching, the active tab, counts, suggested names, sorting, columns) is pure TS in `@memex/core` (`stream/views.ts`, `stream/sort.ts`, `stream/table.ts`) with tests. The Repository gained `views`.

## Choices Ryan can reverse

1. **Built-in tabs**: Everything, Unfiled, From X, From Pinterest, From YouTube. Notes and Open tasks (in the mock) are left out: the type chips already do Notes, and Tasks gets its own view in a later thread.
2. **A lit tab is derived from the filters**, not stored, so deep links and the sidebar's Tasks shortcut stay plain URLs. Layout and sort are a view's defaults, saved with **Update view**.
3. **Sort applies to every layout**, default unchanged.
4. **Table shows done tasks** inline (dimmed) instead of in a Done group.
5. **Tabs only in the Library**, not on space pages (until 14B boards).
