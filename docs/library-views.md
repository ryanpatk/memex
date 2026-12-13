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
| `type:link` · `note` · `task` · `image` · `video` | That kind of card |
| `deck:<name>` | Cards a deck shows |
| `today` · `yesterday` · `last week` · `last month` | When it was saved (quote the words to search for them) |

An operator filters as soon as it is typed. It **stacks as a chip** under the bar when you press space after a `key:value`, or Enter when the text has an operator in it; Enter with plain words saves instead. Backspace in an empty field removes the last chip; each chip has its own ✕.

**Facet chips** sit under the bar (they scroll sideways on a phone) and write the same address: **All types ▾**, **Site ▾** (where it was saved from, and your most saved sites), **Saved ▾**, **In a deck ▾**, **Loose** (in no deck). They are worked out from what you have: site, type, source, saved date, deck. There is no tag facet. **Save as deck** (S) is at the end of the row.

They replaced the space pill row and the View panel's Show, From and Unfiled.

## Layouts

**Grid · List · Table · Timeline**, in the ••• View panel (`?view=`). A phone starts in **Timeline**; a desktop in the **Grid** at Compact density, then whichever it used last (remembered per device). Table isn't offered on a phone.

**Timeline** (`components/cards/TimelineView.tsx`) is what the Journal became: the Journal's feed and renderers, newest at the bottom, with the composer docked under it. The bar and chips filter it; the count reads “N entries”. Jots show here and only here match plain words: a search that asks for a type, site, source, deck or tag leaves them out. There is no selection in Timeline; **S** still makes a deck that follows the search. **J** switches to it.

The View panel keeps density, more sorts, **saved views** (they work as before; one that filters by a space still applies but no longer lights up as active) and **Select cards**.

## Selecting

**X** selects the card under the pointer or with focus; ⌘/Ctrl-click, Shift-click a range, ⌘/Ctrl A everything shown; a long press on a phone. The bar: `N selected · New deck · Add to deck… · Open N · Copy · Delete`, on a phone `New deck · Add to deck · Open · Share`. **S** New deck, **A** Add to deck…, **O** opens the card, **⇧O** opens the selection, **D** density. All keys: the Keys sheet (`?`).

## The address

`?q=` (the words, written 350 ms after typing stops), `?type=`, `?source=`, `?site=`, `?saved=today|yesterday|week|month`, `?deck=<id>`, `?in=deck|loose`, `?sort=field:dir`, `?view=grid|list|table|timeline`, and the older `?space=`, `?tags=`, `?untagged=1`, which still filter. `?space=<id>` with one space is rewritten to that space's deck (`?deck=`); a space with no deck yet shows a “Space: <name>” chip.

Old addresses redirect and keep their query (`src/router/redirects.ts`): `/library` → `/everything`; `/journal` and the old `/` → Timeline; `/home` → Everything; `/spaces/:id` → that space's deck.

## Checks

`scripts/check-everything.mjs`: landing on a phone and a desktop, the bar's items, the redirects, Tasks off the bar but in ⌘K and the account menu, operators stacking as chips and changing the count, facet chips, `type:task`, Timeline and its composer, the layout remembered. Unit tests: `packages/core/src/query.test.ts`, `src/router/redirects.test.ts`. Grid speed: [`library-grid-performance.md`](library-grid-performance.md).

## Choices the owner can reverse

In [`decks.md`](decks.md) → “Choices the owner can reverse” and [`DECISIONS.md`](DECISIONS.md): the landing layouts, bare date words as operators, when an operator stacks, the phone's bar at the top, no selection in Timeline, jots dropping out of filtered searches, the “Unfiled” tab replaced by Loose.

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
- **Sort** (a menu in the filter row, and the Table's column headers): Recently updated (the default, unchanged), Saved date, Title, Type, Source, Space. Grid and List follow it too; List keeps its Today / This week… groups for date sorts and is one plain list otherwise.
- **Table.** Columns: Title (picture or favicon, or the type glyph), Type, Source, Spaces, Tags (only while tags are shown, `SHOW_TAGS_UI`), Saved, Updated. Click a header to sort, again to flip. Narrow widths drop Type, then Updated, then Source. Done tasks stay in the table, dimmed.
  - Rows behave like the List's: a link row opens its details in place (a row below), a note row opens the editor, a task's check marks it done. Selection, ⌘/Ctrl-click, Shift-click ranges, ⌘/Ctrl A, the selection bar and Undo work exactly as in the grid.
  - Keyboard: ↑/↓ (and Home/End) move between rows, Enter opens, X selects, Delete or Backspace deletes (with Undo).
- **Space pages** (`/spaces/:id`) get the Table, Sort and Source, but no tabs: 14B turns them into boards.

## State and storage

- URL: `?type=`, `?tags=`, `?untagged=1` (unchanged), `?source=x,youtube`, `?space=unfiled,<spaceId>`, `?sort=title:asc` (absent = recently updated), `?view=table` (absent = grid; `list` as before). Every view is a deep link.
- Saved views live in Supabase table `saved_views` (migration `20261101200000_add_saved_views.sql`): `id`, `user_id`, `name`, `definition` (JSON: `{ filters, sort, layout }`), `position`, timestamps, RLS like every other table. Not localStorage, because a saved view is something you made: the walk-away guarantee needs it in the vault (`views/<id>.json`, ROADMAP §3.3) and on every device.
- Logic (definitions, matching, the active tab, counts, suggested names, sorting, columns) is pure TS in `@memex/core` (`stream/views.ts`, `stream/sort.ts`, `stream/table.ts`) with tests. The Repository gained `views`.

## Choices Ryan can reverse

1. **Built-in tabs**: Everything, Unfiled, From X, From Pinterest, From YouTube. Notes and Open tasks (in the mock) are left out: the type chips already do Notes, and Tasks gets its own view in a later thread.
2. **A lit tab is derived from the filters**, not stored, so deep links and the sidebar's Tasks shortcut stay plain URLs. Layout and sort are a view's defaults, saved with **Update view**.
3. **Sort applies to every layout**, default unchanged.
4. **Table shows done tasks** inline (dimmed) instead of in a Done group.
5. **Tabs only in the Library**, not on space pages (until 14B boards).
