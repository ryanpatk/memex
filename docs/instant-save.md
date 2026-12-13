# Instant saving

Nothing you do in memex waits for the network (links 2026-12-11, everything else later the same day). It's on screen in the next frame, kept on your device, and sent behind it. Offline, a flaky connection, a reload or a closed tab don't lose it.

## How it works

**The change log** (`packages/core/src/changes/`, tests beside it) is one engine for the web and the phone. Every write is a Change put in the log; nothing is awaited.

- **What you see** is the server's rows with the changes still on their way laid over them (`applyChanges`). So a change shows at once, and one that can't be made rolls back by being taken out of the log.
- **In order.** Changes go out oldest first, one at a time. Changes to one thing keep their order, and nothing goes before what it needs (a space before what's filed in it).
- **Combined.** An edit joins the one before it if that hasn't gone yet. Ticking a task 21 times quickly is two requests.
- **Kept.** Each change is in storage until the server confirms it.
- **Safe to send twice.** Ids are chosen on the device and updates say the new value, so a lost answer can't double anything.
- **Nothing fetched again.** A confirmed change goes into the cached rows. A fetch already on its way can't hide a change it left too early to see (`log.fetch`).

**On the web:** `src/data/writes.ts` has every write as a plain function (`createNote`, `updateTask`, `fileIn`, `deleteLink`…). `src/hooks/useRows.ts` reads. `src/data/changes.ts` wires the log to the Repository and the React Query cache; `changeStorage.ts` keeps it in `localStorage`, one entry per change. New write? Add it to `writes.ts`.

**On the phone:** `apps/mobile/src/data/changes.ts`, `useRows.ts` and the edits in `actions.ts`, kept in encrypted storage. New things from the composer and share sheet still go through `saves.ts` and its outbox, which already kept them offline.

**Links** have a little more (`src/data/createLinkSaves.ts`): the page is read for its title and picture, which show when they arrive and are stored in the order the links were saved. Since 2026-12-13 the same read brings back what the link says ([`link-content.md`](link-content.md)): the link is saved with `content_status: 'pending'` in the same change, and when the scraper answers, `excerpt`, `content_meta`, `content_status` and `content_fetched_at` are written with the same quiet update (no `updated_at` bump, no list refetch), along with the title, description and picture only where they are still empty. The card's text is clamped to a fixed number of lines, so nothing moves when it arrives. A read that fails marks the link `failed`; the save itself already succeeded.

**memex-api captures** (the extension, the iOS Shortcut, MCP) follow the same idea since 2026-12-13: the row is inserted and the request answered at once, and the scraper's answer fills the row afterwards (`ctx.waitUntil`). A capture used to wait up to 9 s for the scraper.

## When it can't be sent

| | What happens |
| --- | --- |
| Offline, or the server is down | It stays on screen and goes by itself later. The shell says “3 changes not synced yet · Retry”. Something just made says “Not saved yet · Retry” on its card. |
| Reload, or the tab closes | It carries on next time. A note keeps what you typed up to the moment the tab closed. |
| The server refuses something you wrote (a new thing, a title, a note's text) | It stays on screen: “1 change didn’t save · Discard… · Retry”. |
| The server refuses anything else (a tick, a delete, a move, a pin, an order) | It goes back to how it was, and a toast says so. |
| A request never answers | Given up on after 30 seconds and tried again; the rest carry on. |

Deletes keep their Undo, and deleting a space still asks first. Nothing is deleted on the server until the Undo time is over.

## Two devices

The last write wins, field by field: an edit sends only the fields it changed, as before.

**One thing was riskier, and is guarded.** Edits made offline used to fail; now they're sent later, so an old one could write over a newer edit from another device. For a note's text, that could be a lot to lose. So when a note edit goes out late (over a minute, or after a failed try), it first checks whether the text changed on another device. If it did, that version is kept as its own note, “<title> (from another device)”, and a toast says so. Other fields are short, and simply take the last write.

Two tabs: each sends its own changes. A tab that closes with changes waiting is picked up by the next one (Web Locks say which tabs are open).

## What was converted

| Action | Before (ordinary network) | Before (slow network) | Now (slow network) |
| --- | --- | --- | --- |
| Save a link | 2.2–2.6s (before the first release) | 3.8–9.5s | 20–40ms |
| New jot, note or task from the capture sheet | 147–292ms | 450–894ms | 18–24ms |
| File a card in a space, take it out | 279–428ms | 4.6–5.4s | 30–36ms |
| Edit a link | 402–439ms | over 12s | 21ms |
| File an Inbox suggestion | 452ms | 5.4s | 11ms |
| Approve or reject an agent's change | 163–294ms | 478–920ms | 25–34ms |
| Turn a jot into a task or note | 576ms | 1.8s | 19ms |
| New space | Opened the Journal instead¹ | Opened the Journal instead¹ | 36ms |
| Rename, recolour, delete a space | Waited for the server | Waited for the server | 7–39ms |
| Save, rename, delete a view | Saving waited for the server | Saving waited for the server | 14–15ms |
| Tick, rename, due date, delete a task; jots; Journal composer | 6–38ms, then refetched the whole list | 4–62ms, then refetched the whole list | 6–27ms |
| Pins, space order, hiding, bulk filing and deleting | At once; lost if it failed | At once; lost if it failed | 16–47ms |
| Write in a note | Autosaved; lost if it failed and you left | The same | Kept as you type |

“Ordinary” is 120ms per answer; “slow” adds 400ms and 400kbps. 1,200 links, production build.

¹ The new space wasn't in the list yet, so its page took it for one that doesn't exist.

**Left alone, and why:**

- **Access tokens and agent tokens:** a token is shown once and must exist, and a revoked one must really be revoked.
- **Signing in and out.** Signing out with changes waiting keeps them for the next time you sign in.
- **Refresh preview:** asks the page itself. Storing what it says is instant. (It doesn't fetch a failed excerpt again: that is Milestone B2.)
- **Settings** (canvas, font, sound, dark mode, “Not now” in the Inbox): already only on the device.
- **Reordering cards:** there's no such thing in the app.
- **The phone's composer and share sheet:** already showed at once and kept things offline (core's outbox), with their own waiting rows in the Journal.

## Little to render

What keeps a frame a frame: `shareRows` (rows matched by id, so a list that grew by one is one new row), one stream item per row (`linkToItem`…), List and Table a page of rows at a time (`useShownCount`), the Inbox count and filing suggestions once you pause (`useSettled`), sounds after the frame (`cue`).

## Checking it

```bash
node scripts/check-instant.mjs     # every action, then everything that can go wrong (four minutes)
node scripts/check-capture.mjs     # saving links, in every layout (three minutes)
```

Both build for production against a stand-in Supabase on this machine (`scripts/lib/fake-supabase.mjs`, made-up rows), slow the network, and fail if anything takes over 50ms, fetches a list again, or goes missing. CI runs both (job `instant`), with a looser limit for its slower machines. Run them after touching a write, a list or the top bar.

## Choices Ryan can reverse

- **“Saved” means safe on this device**, a moment before the server has it. If it then fails, memex says so.
- **What you wrote is never rolled back.** It waits for Retry or Discard instead.
- **The capture sheet doesn't fade in.** Other sheets still do.
- **The same URL saved twice before the first is confirmed is one link.** Saved again later, it's a second link, as before. (The Journal says “Already saved”.)

## The one exception

Importing bookmarks (Settings → Import bookmarks) does not go through the change log: it sends thousands of rows in batches, online only, with its progress on screen ([`import.md`](import.md)). Nothing else may skip the log.
