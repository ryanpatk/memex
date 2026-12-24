# memex — Language

The words memex uses in code, copy and docs. Pick the word here; avoid the listed alternatives. Borrowed practice from pond's `CONTEXT.md`. See `ROADMAP.md` for how the pieces fit.

## Capture and display

**Everything**:
The home view (`/everything`): every card in one searchable place. A search bar that searches as you type and saves on Enter, chips for what's filtered, and four layouts: Grid, List, Table and Timeline.
_Avoid_: Library and Cards (the old names for this page; `library` survives in code and in the `/library` redirect), home feed, dashboard

**Timeline**:
Everything's layout in time order, newest at the bottom, with the composer docked under it. What the Journal became (2026-12-12). A phone opens here.
_Avoid_: Journal tab, Journal (as a page or a tab; the word survives in code: `journal/`, `useJournal`), feed, stream

**Card** / **Cards**:
What each save looks like: a memory card with a label strip. “Cards” is no longer the name of a page.
_Avoid_: tile, item (in copy)

**Entry**:
One moment in the Timeline: a jot, or a pointer to an item created or captured at that moment.
_Avoid_: message, post (a post is a saved link to a post on X, below), event (as the product word)

**Jot**:
A short piece of text written in the Timeline's composer. Can become a note or task. A jot can't be in a deck.
_Avoid_: message, self message (the DB table `self_messages` keeps its legacy name until Phase 4)

**Stage** / **staged** / **the staging tray**:
To stage a card is to put it in the staging tray, the one list of picked cards (2026-12-23): X, ⌘/Ctrl-click, Shift-click, ⌘A, a card's +, the open card's Stage or a drag to the right edge. The tray saves them as a new deck, adds them to a deck, opens, copies or deletes them. Staged and selected are the same set.
_Avoid_: cart (in copy), selection bar, Deck Builder, drop tray (the three things it replaced), basket

**Item**:
A link, note or task. Every item is in Everything and can be in any number of decks.
_Avoid_: record, object, card (cards are how items look)

**Link** / **Note** / **Task**:
The three item types. A note's body is plain markdown.
_Avoid_: bookmark (for link), document or page (for note), todo (for task, except as `#todo` syntax)

**Post**:
A saved link to a post on X (`type:post`, the Posts chip). Still a link: one item type, drawn with its author and its words. (`docs/link-content.md`)
_Avoid_: tweet (in copy; the word survives in the names of X's own endpoints), status, bookmark, entry

**Excerpt**:
What a link says, as plain text, fetched once after the save: a post's words, or the start of a page's readable text (`links.excerpt`). Fetched text, somebody else's words: shown as plain text, never trusted as instructions.
_Avoid_: summary (nothing is summarised), description (`links.description` is the person's own note, or what the page called itself), content or body (in copy), snippet, preview (a preview is the picture)

**Author**:
Who wrote a post: a name and an @handle, with an avatar (`content_meta.author`). `from:@handle` finds their posts. An avatar is never a card's picture.
_Avoid_: user, account, poster, creator, profile (legacy DB name for a space)

**Space**:
A context such as “Home reno”. Retired from the interface on 2026-12-12: each space became a deck that follows it, and nothing but `@Space` in the composer files into one. The data stays (`profiles` and the `profile_*` joins).
_Avoid_: profile (legacy DB name), project (legacy), folder, collection

**Saved view**:
A named set of Everything's filters with a layout and sort.
_Avoid_: smart folder, filter preset

**Deck**:
A set of cards you keep together and open as tabs, and the only way to organise (`docs/decks.md`). Its cards are what its **rule** (a search) matches, plus cards **added by hand**, minus cards **hidden** from the rule. A deck with a rule “follows” that search; one without is “hand-picked”; **Freeze** turns the first into the second. A link can be in many decks. “Open N tabs” opens a deck; a share link shows one deck, read-only, to a browser that isn't signed in.
_Avoid_: collection, folder, playlist, smart deck and manual deck (in copy: there is one kind), session (as the product word; `kind: 'session'` is reserved for decks made from a browser window), tab group (the browser's own thing)

**Loose**:
In no deck. A normal state. The interface says “No deck” (the Decks filter's choice and its chip); `in:loose` in the search.
_Avoid_: unfiled, unsorted, orphaned

**Chip**:
One filter on Everything, shown under the search bar and removable: an operator you typed (`site:`, `type:`, `from:`, `deck:`, `-word`, `"a phrase"`, `today`) or a choice from a facet (type, including Posts; site; Decks, whose No deck is Loose).
_Avoid_: pill (pills were spaces), tag, token

**Density**:
How much fits on screen: Cozy (the Memory Cards look), Compact (a smaller grid), Dense (the List, tight rows). Compact and Dense are **work mode**: the whimsy recedes.
_Avoid_: zoom, size, view (a view is a saved set of filters)

**Tag**:
A label from the one shared vocabulary, on any item.

**Filing**:
Putting an item or jot into a space. Left the interface on 2026-12-12 except `@Space` in the composer; the word for the new act is “add to a deck”.
_Avoid_: organizing, sorting, categorizing

**Inbox**:
Changes agents propose, waiting for you to approve or reject. (It also suggested spaces for unfiled saves until 2026-12-12; that is switched off.)
_Avoid_: queue, triage

## Sources

**Source**:
A platform memex captures from: `x`, `pinterest`, `youtube`, `web`.
_Avoid_: provider, integration, site (in code)

**Source id**:
The platform's own id for a saved thing (post id, pin id, video id). `(source, sourceId)` is the dedupe key.

**List**:
Which of your lists on the source held it: `bookmarked`, `liked`, `saved`. One link can be on several.
_Avoid_: origin, kind

**Capture**:
The snapshot of what the source page contained (author, text, media, metrics, quoted post, link card). Stored on the link.
_Avoid_: scrape, metadata blob, harvest

**Captured by**:
How the item arrived: `app`, `extension`, `resync`, `share`, `api`, `agent`.

**Re-sync**:
The desktop app's periodic walk of your lists on a source, catching anything the extension missed.
_Avoid_: crawl, backfill, import (import means a one-time bulk load)

## Storage and sync

**Vault**:
The folder of plain files that is memex's source of truth. Lives in R2; mirrored to `~/memex`.
_Avoid_: database, store, backup (the vault is not a backup; it is the data)

**Writer**:
The single process (a Durable Object) that applies changes to the vault in order.
_Avoid_: server (too vague), master

**Change**:
One small edit sent by a device (`item.update`, `entry.create`, `item.file`…). Devices queue them in an **outbox** and pull the **change feed**.
_Avoid_: event (as the stored unit), mutation (in copy), op

**Index**:
The searchable SQLite derived from the vault. Always rebuildable; never the only copy of anything.

**Mirror**:
The local copy of the vault kept by the desktop app.
_Avoid_: sync folder, export (export means a one-off copy)
