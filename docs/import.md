# Import bookmarks, one search, one idea of “the same link”

Three parts of Milestone 3 (finding), as built on 2026-12-12. No database changes.

## Import bookmarks

**Settings → Import bookmarks.** Choose (or drop) a file, see what it would do, then import.

| File | From | What's read |
| --- | --- | --- |
| `.html` | Any browser's Bookmarks → Export (the Netscape bookmark format); Raindrop, Pocket and Instapaper export it too | Address, title, date added, the folder path |
| `.json` | Pinboard's export, or any JSON list of objects with a `href` / `url` / `uri` | Address, title, description, date; Pinboard tags are not imported (the tags UI is hidden) |
| `.csv` | Any CSV whose header has a `url` (or `href`, `link`, `address`) column; `title`, `description` / `note`, `folder`, `created` are used when present | The same |

The sheet shows the count of new links, links already saved, and folders, plus what was left out: repeats inside the file, entries that aren't web addresses (bookmarklets, `place:` and `file:` entries), and anything past the limit of 5,000 links in one import (import the same file again for the rest).

**Folders become decks** (a switch, on by default). A deck is named after its folder path without the browser's own roots (“Bookmarks bar”, “Other bookmarks”…), nested folders joined with “ / ”. A deck that already has that name gains the links it's missing instead of a second deck being made, and a link that was already saved still joins its folder's deck. Decks made by an import have no home space. Links outside any folder are saved without a deck.

**Running it twice is safe.** A link counts as saved when its page key matches (below), every imported row carries an id chosen in the browser, and decks are found by name. If an import is cut short, what was saved stays and the same file can be imported again.

**What an imported link looks like.** It keeps its title, description and the date it was bookmarked, lands in Everything, Loose unless its folder became a deck, and is marked `captured_by: app`, `captured_client: memex-web-import`. It has no picture, icon or excerpt: the import doesn't fetch each page (thousands of scraper requests) and doesn't use Google's favicon service, so its content status stays empty (never tried) until Milestone B2's backfill ([`link-content.md`](link-content.md)). Refresh preview on an open card fetches one.

### The one write outside the change log

Every other write goes through the change log ([`instant-save.md`](instant-save.md)). An import doesn't: the log sends one change at a time and keeps each in the browser's storage, which doesn't suit thousands of rows. Instead `src/data/importBookmarks.ts` sends batches of 200 through `repository.links.createMany` (an upsert that ignores ids already there), then makes the decks, and reloads links and decks when it ends. So an import needs a connection, shows its progress on the button, warns before the tab closes mid-way, and has no Undo (select the cards and delete them, or delete the decks).

### Where it lives

- core `import/bookmarks.ts`: `parseBookmarks(text, filename)`, `planImport(parsed, savedKeys, limit)`, `deckNameForFolder`. Pure TS, no DOM (the HTML is scanned as tokens). Tests beside it.
- `src/data/importBookmarks.ts`: `planBookmarkImport`, `runBookmarkImport`.
- `src/components/cards/ImportSheet.tsx`, opened from `SettingsSheet`.
- `Repository`: `links.createMany` (Supabase and in-memory adapters).

## One search

Everything's search bar and ⌘K use the same matcher (core `search.ts`; since 2026-12-12 with operators and chips on top, core `query.ts`, [`library-views.md`](library-views.md)):

- Text is folded: lower case, accents removed (“cafe” finds “Café”).
- **Every word must match** somewhere in the item, in any order (“ramen week” finds “Weeknight ramen”).
- Each word scores by where it matches, the best field winning: title (100 at its start, 70 at the start of a word, 45 inside), then a link's excerpt (80 / 60 / 38; since 2026-12-13, [`link-content.md`](link-content.md)), the site's name (60 / 50 / 30), the address (20 / 15), then the description, note body, a quoted post's text or other text (12 / 8). A post's author (name and @handle) scores like a title. Ties go to the most recently changed.

**⌘K** lists Links (up to 8), Notes (4) and Tasks (4) after decks, from two letters on. On a link, Enter opens the site in a new tab and ⌘↵ opens its card; a note opens in the editor; a task goes to Tasks. Everything's bar filters with the same words-in-any-order rule (its order is still the Sort beside it).

Since 2026-12-13 a link's **excerpt** is searched: a post's words, or the first 1,500 characters of a page's readable text, and `from:@handle` finds an author's posts ([`link-content.md`](link-content.md)). Not built yet: searching a page's whole text (Milestone B2), and ranking Everything's results by score.

## The same link

Typing or pasting an address into Everything's bar or the Timeline's composer answers “Already saved” when the link's **page key** matches a saved one, not only when the string is identical. The key (core `capture/urlKey.ts`, the one memex-api already uses for captures) ignores `http` vs `https`, `www.`, a trailing slash, the fragment (unless it's a `#/` route), the order of the query, and tracking parameters such as `utm_*`. `findSavedLink(links, url)` and `linkUrlKey(link)` are the helpers; the import plans against the same key.

## Choices the owner can reverse

| Default | Where |
| --- | --- |
| ⌘K: Enter on a link opens the site, ⌘↵ its card | `src/components/GoToPalette.tsx` |
| One import takes at most 5,000 links | core `IMPORT_LIMIT` |
| Folders become decks (hand-picked ones), on by default; they have no space behind them | `ImportSheet.tsx`, `importBookmarks.ts` |
| Imported links are Loose unless their folder became a deck | `importBookmarks.ts` |
| No pictures, icons or excerpts fetched during an import | `importBookmarks.ts` |
| Pinboard tags aren't imported | core `import/bookmarks.ts` |
