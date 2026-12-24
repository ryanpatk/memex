# To-Read

> **Retired from the interface on 2026-12-23** ([`DECISIONS.md`](DECISIONS.md) → “One staging tray; Pinned and To-Read are decks”). There is no To-Read toggle or list any more: `/to-read`, `/read` and `?show=read` land on Everything, and a link on the list at the time would have gone into a To-Read deck (none were). The columns and `src/data/toRead.ts` stay; what follows is the history of how it worked.

The owner's reading list. A link is on it, or it has been read. This file is the data layer. The list is drawn by `components/toread/ToReadView.tsx` when Everything shows `?show=read` (Hypergarden's one layout, [`design/hypergarden/README.md`](../design/hypergarden/README.md) → To-Read), modelled on the share page's `mc-deck-rows`.

## The columns

`links.lists` is the wrong place. It records which of the *source's* lists held the link (`bookmarked`, `saved`, `liked`). Capture merges into it. To-Read is ours, and it needs an order and a history, so it is two nullable timestamps (migration `20261217120000_add_to_read.sql`, additive; not applied from the branch that added it, but in production's migration history as of 2026-12-20):

| Column | Meaning |
| --- | --- |
| `to_read_at` | When it was added. `NULL` means it is not on the list. |
| `read_at` | When it was marked read. `NULL` means unread. Kept after it leaves the list. |

A row from before the migration, and a database that doesn't have the columns yet, simply lacks the values. Readers treat that as `NULL`. Writes that aren't about To-Read never send the columns. A To-Read write against a database without them drops just those fields and saves the rest (`packages/core/src/supabase/links.ts`), so nothing else breaks. The optimistic row keeps them until the next list read; they persist once the migration is applied. Fixture mode (`VITE_MEMEX_FIXTURES=1`) stores them in memory. The demo list is `ln-4`, `ln-6`, `ln-21` (unread, oldest addition first). `ln-15` was read.

The open list is `to_read_at` set and `read_at` empty. What the list has read is `to_read_at` and `read_at` both set; the view keeps it under **Read · N**, newest read first, until it is taken off.

## The contract

Pure logic is `@memex/core` (`toRead.ts`): `isOnToRead`, `toReadItems`, `toReadChange`, and for the view `isReadFromList`, `readItems` (newest read first) and `toReadSnapshot` (both fields as they stand, missing as null).

Writes, through the change log, quiet so Everything doesn't reshuffle (`src/data/toRead.ts`):

| Call | What it stores |
| --- | --- |
| `addToRead(linkId)` | `to_read_at` now, `read_at` null. One already read goes back on, unread. |
| `removeFromRead(linkId)` | `to_read_at` null. A `read_at` it already has stays. |
| `markLinkRead(linkId)` | `read_at` now. It leaves the open list. `to_read_at` stays. |
| `toggleToRead(linkId)` | On the list → `removeFromRead`. Otherwise `addToRead`. |
| `markLinkUnread(linkId)` | `read_at` null. Back on the open list in its old place. |
| `restoreToRead(linkId, before)` | Both fields as `toReadSnapshot` took them. Every Undo. |

`useToRead()` (`src/hooks/useToRead.ts`) returns `{ items, count, isLoading, error }`. `items` is the open list, oldest addition first, so the first one added is #1. Everything uses `count` to tell an empty list from a search that matches nothing on it.

## Where it's used

- **The view** (`ToReadView`): numbered rows (favicon, title, domain), Open N tabs, Copy links, Copy as Markdown, density. Each row has Details, mark read (or unread, on a read row) and take off. Mark read and take off toast with **Undo**, which puts both fields back exactly (`restoreToRead`).
- **A card's sheet** (`OpenCardSheet`): the **To-Read** toggle, `toggleToRead`.
- **A selection** (`SelectionBar`): **To-Read** adds the selected links not already on the list; Undo restores just those.
- No count of the list anywhere outside it (Humane by default).

The vault writes `toReadAt` and `readAt` on a link when they are set, and omits them otherwise.

## Choices the owner can reverse

- The open list is oldest-first, a queue. Newest-first is a one-line sort.
- Marking read keeps `to_read_at`. Clearing it would forget that the link was ever on the list.
- Taking a link off the list does not mark it read.
- A preview left `pending` by another client is re-read every 4 seconds from 3 seconds of age until 2 minutes (`src/data/pendingPreviews.ts`). That is not part of To-Read; it shares this note because both landed together.
