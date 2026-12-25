# Extension sync: X bookmarks, Pinterest pins, YouTube likes

Built 2026-12-18 on `feat/extension-sync`. Not merged, not deployed, no migration needed.

HyperGarden can bring in what you saved on three platforms before the extension was watching: your X bookmarks, your saved Pinterest pins and your liked YouTube videos. You start it from the web app: the X, Pinterest and YouTube keys in a computer's top bar, or Settings → Sync. The browser extension does the reading, in a background tab in your own signed-in browser, and sends what it reads to memex-api in batches. Nothing logs in on your behalf and no platform API key exists anywhere.

```
HyperGarden tab ──postMessage── hypergarden.content (extension) ──port── background
   (Settings → Sync)            hypergarden-sync-v1                       │  syncWalker
                                                                          │  opens a background tab
                                     sync-listen (MAIN) ◀─ page's own list answers
                                     sync-driver (isolated) ── pages ──▶ background
                                                                          │  25 at a time
                                                                          ▼
                                                     memex-api POST /api/capture/batch
```

## 1. Bridge protocol: `hypergarden-sync-v1`

The app and the extension talk with `window.postMessage` on the app's own page. The extension's content script (`extension/entrypoints/hypergarden.content.ts`, `utils/appBridge.ts`) runs on exactly these origins:

- `https://memoryextension.app/*`
- `https://memex.joyfulsystems.workers.dev/*`
- `http://localhost/*` (Chrome match patterns cover every port)

Every message is an object with `protocol: 'hypergarden-sync-v1'` and a `direction` (`to-extension` or `to-app`), so neither side reads its own messages. Both sides accept a message only if `event.source === window` and `event.origin === location.origin`, and only after checking every field (`packages/core/src/sync/protocol.ts`: `parseAppMessage`, `parseExtensionMessage`). The background checks once more, and only accepts a bridge port whose sender URL is one of the origins above.

| Message | Direction | Fields |
| --- | --- | --- |
| `PING` | app → ext | `id` (1–64 of `A-Za-z0-9_-`) |
| `PONG` | ext → app | `id` (the PING's), `version`, `configured` (an access token is set), `running` (a `SyncProgress` or null), `lastSync` (per source: `at`, `inserted`, `skipped`, `stoppedReason`), `resumable?` (per source: `savedAt`, `scanned`; §3) |
| `START_SYNC` | app → ext | `id`, `source`: `x` · `pinterest` · `youtube`, `mode`: `incremental` (default) · `full` · `resume` |
| `CANCEL_SYNC` | app → ext | `id`, `source` |
| `SYNC_PROGRESS` | ext → app | `source`, `mode`, `phase`: `starting` · `opening` · `scanning` · `done` · `stopped` · `error`, `scanned`, `inserted`, `skipped`, `stoppedReason`, `error?` (≤ 300 characters), `resumable?` (on a run's last message, as on `PONG`) |

`stoppedReason` is null while a run goes, then one of: `watermark` (caught up), `end` (end of the list), `cancelled`, `login` (the site wants you to sign in), `rate-limited` (the site answered 429), `not-configured` (no access token), `busy` (another sync is running), `no-progress` (the page stopped giving items, or an hour passed), `error`.

The app decides the extension is absent when no `PONG` comes within 1.5 seconds. It pings again whenever the Sync sheet opens and whenever the window regains focus (so installing the extension or pasting a token shows without a reload). On a phone it doesn't ask: syncing needs a desktop browser.

One run at a time. A `START_SYNC` while another runs answers `SYNC_PROGRESS` for the asked-for source with `phase: stopped`, `stoppedReason: busy`, and leaves the running one alone.

### The top bar's sync keys

Three keys beside the light/dark key (`components/cards/SyncButtons.tsx`), on a computer only (above 760 px). One press is Settings → Sync's **Sync** (incremental); full backfills, Resume and Cancel stay in Settings.

- **One store.** The keys and the sheet both read `src/data/extensionSync.ts` and start runs through it. A run shows as starting the moment it is asked for, wherever it was asked from, and `startExtensionSync` starts nothing while any run is going.
- **What a key shows.** Syncing: its mark inside a turning ring, `aria-busy`, “Syncing X bookmarks…”; the other two wait. Done: a tick for two seconds. A run the keys started ends with a toast (what was added, or why it stopped); one started in Settings says so in its row, as before.
- **A press always answers.** While a run is going it says which one. With no extension, or no access token in it, it opens Settings → Sync, whose note says what to do. If the extension goes away after it connected (reloaded, removed), nothing comes back for the run: after 2.5 seconds the app asks once more (`PING`), and after 1.5 more it drops the run and says to reload the page.

Choices the owner can reverse: the keys sit left of the light/dark key, spaced like the bar's other keys (the owner, 2026-12-25; they were one joined strip); a press while syncing says how far it is rather than cancelling; no toast when a sync starts.

## 2. Batch resync API: `POST /api/capture/batch`

memex-api, same `Authorization: Bearer mx_…` access token as `POST /api/capture`, same per-token rate limit (120 a minute). Code: `api/src/index.ts`, `packages/core/src/capture/batch.ts`, the batched store methods in `api/src/store.ts`.

Request (at most 256 KB):

```jsonc
{
  "items": [                       // 1–25 items
    {
      "url": "https://x.com/lee_sample/status/1768570382714949639",
      "source": "x", "sourceId": "1768570382714949639",
      "lists": ["bookmarked"],     // or ["saved", "board:Kitchen ideas"], ["liked"]
      "title": "…", "description": "…", "image": "https://…",
      "excerpt": "…", "authorName": "…", "authorHandle": "…",
      "postedAt": "2024-03-15T09:30:12.345Z",         // optional, see §4
      "platformSavedAt": "2020-03-05T18:21:33.000Z",  // optional, only a real platform save time (§4)
      "savedAt": "2024-03-15T09:30:12.345Z",          // legacy, for older memex-api (§4)
      "position": 0,               // place in this run's walk, 0 = newest; defaults to the index
      "capturedBy": "resync",      // the default; "extension" is also allowed
      "client": "memex-extension/0.4.7"
    }
  ],
  "run": { "startedAt": "2026-12-18T12:00:00.000Z", "orderBase": -100001 }  // omitted on a run's first batch
}
```

Each item is validated exactly like `POST /api/capture` (the URL decides the platform and id; a `source` / `sourceId` must agree with it), plus the dates (§4) and `position` (an integer, 0–99,999). `spaceId` and `tagIds` are refused in a batch: a resync never files. A bad item fails alone; the envelope failing (not an object, `items` empty or over 25, a bad `run.orderBase`) is a 400 for the whole request.

Answer (200):

```jsonc
{ "success": true, "data": {
  "inserted": 1, "skipped": 1, "errors": 1,
  "results": [
    { "index": 0, "status": "inserted", "id": "…", "url": "…" },
    { "index": 1, "status": "skipped",  "id": "…", "url": "…", "listsAdded": ["bookmarked"] },
    { "index": 2, "status": "error",    "error": "postedAt is in the future" }
  ],
  "run": { "startedAt": "2026-12-18T12:00:00.000Z", "orderBase": -100001 }  // echo on the next batch
} }
```

**Dedupe.** An item is `skipped` when the same thing is saved already, by the same rules as a single capture: `(user_id, source, source_id)`, then the normalized page key `url_key`, then older rows' URL spellings and id fragments (`linkMatchFor` / `pickMatch` in `capture/service.ts`). A repeat inside one batch is skipped too. A skipped link is left exactly as it is (title, description, excerpt, picture, `created_at`, everything the person edited); the only change is a list it now belongs to, added to `lists`. If two writers race on the unique index, the batch insert falls back to row by row and the loser reports the winner as `skipped`.

**What a new row gets.** The platform's own `title`, `description`, `image` (`preview_image_url`), `excerpt` with `authorName` / `authorHandle` (in `content_meta`, source `extension`, `content_status: done`), `lists`, `source`, `source_id`, `url_key`, `captured_by: 'resync'`, `captured_client`. An item with no text gets no content columns: `content_status` stays NULL (never fetched), which is the truth.

**No scraper fan-out.** The batch route never calls `ctx.waitUntil` per item and never calls memex-scraper. Cards render from the platform's metadata straight away. (A later Milestone B2 backfill can read the pages of rows whose `content_status` is NULL.)

**Workers Free budget.** A batch of 25 is a fixed handful of subrequests: the token lookup and its `last_used_at` write, one to four candidate reads (the 25 matches' filters packed into `or=(…)` filters of at most 4,500 characters each, so no URL passes ~7 KB), the hidden Library project, the top of the stack, one bulk INSERT, and one PATCH per already-saved item that joined a new list (at most 25, usually none). The test in `api/src/batch.test.ts` holds it to ten for 25 new items. CPU is JSON parsing and validation of 25 small objects, well under 10 ms. No Queues, no cron.

**Order.** Rows are inserted newest first. `order_index` (the manual order): the first batch of a run reserves room under the current top of the stack, `orderBase = top − 1 − 100,000`, and each row takes `orderBase + position`, so every batch of a run lands in walk order above everything saved before, and later saves still go on top. An X bookmark's `sortIndex` is never read as a date; the list's own order is what `order_index` keeps. `created_at` / `updated_at`: §4.

## 3. Watermark: `incremental` vs `full`

A walk goes newest first. In `incremental` mode (the default) the extension stops when it has met **20 items in a row** that were already saved (`skipped`), counted across batches (`packages/core/src/sync/watermark.ts`, `WATERMARK_RUN`). A new item resets the count; an `error` neither adds nor resets. Everything older than a run of 20 known items was synced (or saved by the live watcher) before, so a weekly sync reads one or two pages and stops. Once the watermark is met, items read but not yet sent are dropped.

`full` (the Sync sheet's Full backfill switch) never stops at the watermark: it walks to the end of the list. Use it the first time, or to fill a gap; nothing is saved twice either way.

**Resume** (`resume`). A long backfill can stop before the end (an hour at most, 20,000 items, a stall, a rate limit, Cancel). When a `full` or `resume` run stops early, the extension saves where it got to in `chrome.storage.local` (`syncBackfillCursors`, per platform: the platform's opaque cursor, when it was saved, how many items it had walked, and the run's server anchor). The cursor kept is the latest page's whose items were all sent, so a resume re-reads at most a page (already saved, skipped) and never skips one; items read but unsent when it stopped are read again. A `resume` run starts from that cursor (X's direct `Bookmarks` query, Pinterest's `UserPinsResource` with `bookmarks: [cursor]`, YouTube's browse continuation), ignores the page's own first page, never stops at the watermark, and carries on the saved run's positions and anchor, so YouTube's undated likes keep their order across the two runs (a resume more than 24 hours later is dated from its own start; past 80,000 items it starts a new order). Reaching the end clears the saved place; so does a cursor the platform refuses on the first resumed page (HTTP 400, 404 or 422, or an empty page: “Saved backfill cursor expired; run Full backfill to start fresh.”). A resume that stops before getting anywhere keeps the place it started from. A new `full` run forgets any saved place when it starts. Incremental syncs never touch it. The app only ever learns when and how far (`resumable`: `savedAt`, `scanned`), never the cursor; `parseResumable` drops anything else.

Other stops: the end of the list (whatever was read is sent first), Cancel, closing the sync tab (both count as `cancelled`; queued items are dropped), a sign-in page (`login`), a 429 from the platform (`rate-limited`; the walker never retries a platform's 429), an hour in all or 20,000 items in one run (`no-progress`, “Resume backfill to carry on” for a backfill), no first page within 25 seconds, watched by the background so a run never sits at 0 (`no-progress`, saying whether the tab ever connected and the host and path it is on), no first page within 18 seconds by the tab's own count (a scroll at 8; `no-progress`, with a line saying what to do, such as opening the list in a tab of its own and clicking Sync again, since Chrome can hold back a background tab), three 20-second stalls with nothing new or 90 seconds with nothing from the tab (`no-progress`), an hour in all, or memex-api failing (after three retries 5, 15 and 30 seconds apart for 5xx and 429; a 401 stops at once). One run walks at most 20,000 items.

## 4. Dates

A link has four dates (migration `20261220120000_add_three_timestamps.sql`, decision 2026-12-20):

| Column | What it is | Where it comes from |
| --- | --- | --- |
| `created_at` | The date every card, sort, the Timeline and the scroll rail use (“saved”) | Resolved below |
| `posted_at` | When the post, video, pin or article was published | An X post's Snowflake id, or its `legacy.created_at` for a post older than Snowflakes; a client's `postedAt` |
| `platform_saved_at` | When you saved it on its platform, **only** when the platform gives a real time | A Pinterest save's `created_at`; never X (X gives no bookmark time) |
| `hg_saved_at` | When the row entered HyperGarden | The database's own time on insert (trigger `keep_link_hg_saved_at`; a past time sent on insert is kept, a future one clamped), never changed once set |

Clients send `postedAt` and `platformSavedAt`, optional ISO 8601 date-times on `POST /api/capture` and each batch item (`packages/core/src/capture/savedAt.ts`: `parseCaptureDates`). Each must have a time zone, be a real calendar date and be no more than **5 minutes** in the future (clock skew); `platformSavedAt` no earlier than **2005-01-01**, `postedAt` no earlier than **1991-01-01**. Otherwise that item is refused with the reason. They are stored in UTC.

- **X:** `posted_at` is decoded from the post's own id whenever it is a Snowflake (`xPostedAt`: `(id >> 22) + 1288834974657` ms; ids under 100,000,000,000 are the pre-2010 counter and say nothing), whatever the client sent; the client's `postedAt` only for an older post. `platform_saved_at` is always NULL.
- **Legacy `savedAt`** (extensions before 0.4.7): read as `platformSavedAt` on every platform but X, where it was decoded from `sortIndex` and is ignored. A client that sends `postedAt` or `platformSavedAt` means those; its `savedAt` is only for an older memex-api (the extension sends `savedAt = platformSavedAt ?? postedAt`, the date the old server then files the link under, so either server dates it the same).
- **A new link from a resync** (`POST /api/capture/batch`): `created_at = updated_at = platform_saved_at ?? posted_at ?? (the run's start − position ms)` (`resyncCreatedAt`). So a synced X bookmark sits at the date its post was written (the owner's choice: X has no bookmark time), a Pinterest pin at the date you saved it, a YouTube like at the time of the sync in the list's exact order.
- **A new link from a live capture** (`POST /api/capture`): `created_at = platform_saved_at ?? now`. A post you save today is saved today, whenever it was written; its `posted_at` is still recorded.
- **A link already saved:** nothing changes. `created_at` and every field the person edited are never overwritten, by the single route or the batch.
- **Before the migration is applied:** memex-api sends `posted_at` / `platform_saved_at` only when it has them, and if the database refuses them (PostgREST `PGRST204`, Postgres `42703`) it saves the row again without them and leaves them out on that isolate for 10 minutes (`insertWithDates` in `api/src/store.ts`). `created_at` is resolved the same either way. The web app reads only columns it already had.

**Existing rows** are filled by `scripts/backfill-three-timestamps.mjs` (dry run by default, read-only; `--apply` only after `scripts/backup-supabase.sh` and the owner's go-ahead): `hg_saved_at` from `created_at` (a synced row whose `created_at` is a platform's date gets its sync run's time instead), `posted_at` from every X link's status id, `platform_saved_at` from synced Pinterest pins' whole-second `created_at`, and `created_at = posted_at` on synced X bookmarks, whether they were dated at sync time or from `sortIndex`. `updated_at` and `order_index` never move. See the script's header for the rules. The migration and the backfill were applied to production on 2026-12-20; the numbers are in [`DECISIONS.md`](DECISIONS.md).

### X bookmarks: the post's time, the list's order

The walker opens `https://x.com/i/history`, where X keeps Bookmarks now (`x.com/i/bookmarks` leads there). If no page has come after 2 seconds and a Bookmarks tab (or link or button; X draws the label twice, “BookmarksBookmarks”) isn't selected, the walker clicks it once (it keeps looking until 10 seconds). The sync scripts load on every X page, doing nothing unless the tab is a run's own. It reads the answer to any GraphQL operation with “bookmark” in its name, in any case (`Bookmarks`, `BookmarksTimeline`, `UserBookmarks`, X's 2026 camelCase `bookmarksQuery`, `historyBookmarksQuery`…), named in the path or, for a POST to `/graphql`, in the body's `operationName`; never one that creates, deletes, adds, edits, counts or files bookmarks (`isXBookmarksOp`). An `/i/api/` read with “bookmark” in its path on that page is read too. On `/i/history`, any other GraphQL answer (not the sidebar's noise, not a write) is read just to see whether it holds posts; one that does is used as the list. If the page hasn't asked for bookmarks within 2.5 seconds, the walker asks directly, 100 a page (20 if X refuses 100), with X's own `Bookmarks` query (query id and features as [fieldtheory-cli](https://github.com/afar1/fieldtheory-cli) uses them, MIT), using the sign-in header the page's own GraphQL calls carry (read from them at run time, held in memory, never written to the repo, logged or stored) and the `ct0` CSRF cookie; it tries once more at 5 seconds if that header hasn't been seen. A refused direct ask is a note (`X direct Bookmarks returned HTTP <status>`), never a sign-in stop. A request is kept for paging only once its answer proves to be the list, and paging sets `variables.cursor` (or `after`, if the request uses that) in the query (GET) or the JSON body (POST). Answers are read in snake_case or camelCase, as a timeline on `x.com/i/api/graphql/<id>/…` or `api.x.com/graphql/<id>/…` (`data.bookmark_timeline_v2.timeline.instructions[].entries[]`, the older `data.bookmark_timeline`, `bookmarkTimelineV2`, or the same under `data.viewer` / `data.user`) or a Relay connection (`bookmarks.edges[].node`, `pageInfo.endCursor` / `hasNextPage`). If no page comes, the stop message lists the page's tabs (the selected one marked `*`), how many posts it drew (`domTweets=`), the last note, and the requests it made (operation names and `api:` paths with ids stripped, at most 12, the sidebar's noise left out), cut at a word to 300 characters; nothing personal. An answer with neither timeline (an error, another query) is ignored, never taken for the end of the list. Each post entry also has a `sortIndex`. It looks like a Snowflake, but it is an opaque ordering key, not a time: decoded, it lags far behind the bookmark (a bookmark made in December 2026 can read as 2024). Until 0.4.7 the walker sent it as the bookmark's time; it is no longer read at all. X gives no bookmark time anywhere, so:

- **`postedAt`** is the post's own time: its id decoded (`xPostedAt`, `packages/core/src/sync/snowflake.ts`), or `legacy.created_at` (`Wed Oct 10 20:19:24 +0000 2018`, `xCreatedAt`) for a post older than Snowflakes. memex-api decodes the id itself too, so an older extension's posts get it.
- **No `platformSavedAt`.**
- **Order is exact:** each post's `position` is its place in the list, and `order_index = orderBase + position`.
- The Sync sheet says so: “X doesn’t say when you bookmarked a post, so bookmarks keep their exact order and are dated when each post was written.”

What can't be checked here: the shape above is read from X's web app as of 2026 with invented fixtures; X can change it at any time, and a post whose id and `legacy.created_at` both say nothing is dated at the time of the sync, in the list's order.

### Pinterest saved pins: the save's date and board

The walker opens `https://www.pinterest.com/`, reads your username (the page's own JSON: `context.user`, `props.context.user` or `initialReduxState.viewer`; else the header's profile link; else Pinterest's own `UserSettingsResource`, asked once, same origin) and goes to `https://www.pinterest.com/<you>/_pins/`, the list of every pin you saved, newest first (`/<you>/pins/` and `/<you>/_saved/` are accepted as already there). It reads the first page from the JSON the server put in the HTML (`<script id="__PWS_INITIAL_PROPS__">` or `__PWS_DATA__`, `initialReduxState.pins`) when it's there, and later pages from Pinterest's own `/resource/UserPinsResource/get/` answers (only those: board previews on the page aren't the list), `resource_response.data` with `resource_response.bookmark` (else the request's own `resource.options.bookmarks[0]`) as the cursor. An answer that failed (`status: "failure"`) or came back empty with no cursor is ignored. Only an explicit `-end-`, or a page of pins with no cursor after it, ends the list: modern Pinterest fills the grid on the client, so an empty first-page script means nothing. If the page hasn't asked for your pins within about 2 seconds, the walker asks `UserPinsResource` for them itself, the way the page does (your cookies, its CSRF token, the `x-pinterest-appstate`, `-source-url` and `-pws-handler` headers, 25 at a time), and pages on from that request. If Pinterest refuses that request it is noted (`Pinterest UserPinsResource returned HTTP <status>`), never taken for a sign-in wall; the page's own requests carry on.

When you save a pin, Pinterest makes a new pin object that is yours; its `created_at` (for example `Thu, 05 Mar 2020 18:21:33 +0000`) is when you saved it, and its `board.name` is the board you saved it to. The walker sends `created_at` as `platformSavedAt` (and as legacy `savedAt`) and the board as a named list, `lists: ["saved", "board:<name>"]` (`board:` plus 1–100 characters; `links.lists` is `TEXT[]` with no constraint, so no migration). Pins whose `pinner` isn't you, promoted pins and anything that isn't a pin are dropped; a `created_at` that isn't a real date (or is before 2010 or in the future) leaves `platformSavedAt` out. The original pin's publishing time isn't in the answer, so pins have no `postedAt`.

Known limit: the walker saves your saved pin (its own id, `pinterest.com/pin/<your pin id>/`). The live watcher saves the pin you clicked Save on (the original's id). The two ids differ, so a pin saved live and then synced can appear twice. Not fixed here: Pinterest's answer doesn't reliably carry the original's id.

### YouTube liked videos: exact order, no date

The walker opens `https://www.youtube.com/playlist?list=LL` and reads `ytInitialData` (first page) and the `youtubei/v1/browse` continuations (reading only the list itself: the playlist's `playlistVideoListRenderer`, or a continuation's `continuationItems`, or in YouTube's 2026 layout the array of `lockupViewModel` videos, whose next-page marker is a `continuationItemViewModel` beside them (token under `continuationCommand.innertubeCommand.continuationCommand`), so a token from chips, shelves or another section never stands in for the list's; only requests whose body carries a `continuation` are read: the page's other browse calls, for the guide, menus and shelves, are not the list, and an answer with no liked-list structure is ignored, never taken for the end) (`playlistVideoRenderer`, or the newer `lockupViewModel`): video id, title, channel (`authorName`), length and the thumbnail. In the shapes this was built against, neither answer has a liked-at or added-at time: a liked-videos entry carries the video's own data (title, channel, length, upload info) and its index, nothing about when you liked it. If a live run ever shows such a field, reading it is a one-line change in `extension/sources/sync/youtube.ts`. So:

- **No `platformSavedAt` or `postedAt` is sent.** The upload info is relative (“3 years ago”), not a date, and no date is invented from it.
- **Order is exact.** Each like's `position` is its place in the list (0 = most recent like). `order_index = orderBase + position`, and its `created_at` (= `updated_at`) is the run's start time minus `position` milliseconds. The dates are the time HyperGarden synced the likes (all within a few seconds of the sync), spaced one millisecond apart so every sort shows them in the order you liked them, across every batch of the run.
- The Sync sheet says so: “YouTube doesn’t say when you liked a video, so likes keep their exact order and are dated when they sync.”

## 5. The walkers (extension)

Three walkers share one pattern (`extension/utils/syncWalker.ts`, `syncDriver.ts`, `syncListen.ts`; parsers in `extension/sources/sync/`):

1. **Tab.** The background opens the list in a new background tab (`active: false`), or reuses a tab already on X's bookmarks or history or the liked playlist (reloads it, and leaves it open after). A tab it opened is closed when the run ends.
2. **Listen.** A MAIN-world content script on those pages wraps `fetch` / `XMLHttpRequest` and keeps the page's own list answers (X `…/Bookmarks`, Pinterest `…Resource/get/`, YouTube `youtubei/v1/browse` on the LL playlist). It stays idle, holding at most six answers in memory, unless the isolated driver turns it on, and the driver only does that in the tab the background says is the run's own.
3. **Page.** For each answer the driver parses a page (items newest first, the next cursor, whether it was the last) and hands it to the background. Then it waits 2.5–4.5 seconds (random) and asks for the next page: the page's own last request with the new cursor (X's `variables.cursor`, Pinterest's `options.bookmarks`, YouTube's `continuation`, with the page's own headers), or, if there is no such request yet, a gentle scroll to the bottom so the page asks itself. A cursor the page already requested is not asked for twice. YouTube's request, when the page hasn't made one, is built from its `ytcfg` (API key, visitor id, session index, client name and version) and signed like the page's (SAPISIDHASH, plus the 1P and 3P hashes when those cookies exist); YouTube's token is found wherever it is wrapped (`continuationCommand`, inside `commandExecutorCommand.commands[]`, or the older `nextContinuationData`). X's replay drops the page's one-time `x-client-transaction-id`. If a replay is refused (anything but a 429), the walker notes the status (`… returned HTTP <status>`, shown if the run then stalls) and falls back to scrolling for the rest of the run; a refused replay is never read as a sign-in problem. On X, the names of the GraphQL operations the page asked for (names only, at most six) are kept, so a run that never sees a bookmarks answer can say what it saw.
4. **Send.** The background dedupes by item id within the run, numbers items in walk order (`position`), posts 25 at a time (one request in flight), applies the answer to the watermark, and broadcasts `SYNC_PROGRESS`.
If YouTube's list looks finished suspiciously (page 1 with videos but no token, or a later page with none), the run's end carries a note with the answer's shape (keys only, never titles, ids or tokens), shown on the Sync sheet; a replayed request that comes back 200 with no videos and no token is treated as a bad replay (a note, then scrolling), not the end.

Each tab logs its milestones to its DevTools console as `[HyperGarden sync] …` (hello, enable, each page with its item count, next page, notes, the stop), with no item data. During a run the background makes a trivial extension call every 20 seconds, so Chrome doesn't end its service worker (and the run with it) while a tab is slow.

5. **Stop.** Watermark, end, Cancel, sign-in redirects (X's `/i/flow/login`, Pinterest's `/login`, `accounts.google.com`), X's sign-in wall drawn in the page (a link to `/i/flow/login` or a username field), a 401/403/429 on the page's own list request, no first page in 18 seconds, stalls (§3). A stop from the tab can carry a short message (`error`, at most 300 characters) that the Sync sheet shows in place of the generic reason.

Permissions are unchanged: `activeTab`, `storage`, `alarms`, `contextMenus`, `tabs`, and the hosts the live watchers already had. The bridge's content script on HyperGarden's origins needs no host permission. No `scripting`, no `webRequest`.

Trust: the page a walker reads could post fake “answers” into its own window. They can only become captures of x.com / pinterest.com / youtube.com items with valid ids (the server re-derives every id from the URL), in the signed-in person's own account; the same trust the live watchers already extend to those pages.

## 6. The app (HyperGarden)

Settings → **Sync** (`src/components/cards/SyncSheet.tsx`). Three rows, **Sync X bookmarks**, **Sync Pinterest pins**, **Sync YouTube likes** (the button reads Sync; its accessible name is the full action), each with its date fidelity in plain words, its status line (`Scanned · Added · Already saved` while it runs, then the last sync's date and counts, or why it stopped, in the extension's own words when it gives them), and Cancel while it runs. Under Sync, **Resume from 15,493** when that platform's backfill stopped early (`resumable`, from `PONG` and a run's last progress, so it appears and goes at once; its accessible name is “Resume the X bookmarks backfill from 15,493 scanned”). A **Full backfill** switch under them. States: looking for the extension; absent or a phone (“Install and sign into the HyperGarden desktop browser extension to sync”, buttons disabled); installed without a token (a prompt and a button to Access tokens); ready; syncing (other rows wait). State logic: `src/utils/extensionSync.ts`; the page's end of the bridge: `src/data/extensionSync.ts`.

The shell keeps listening for progress (`useExtensionSyncListener` in `MemexShell`), so Everything re-reads the links (React Query invalidation of `['links','list']`, at most every 1.5 s) as items arrive, also with the sheet closed. The app never writes during a sync.

## 7. Choices the owner can reverse

- A synced link with no platform save time is filed under when it was posted (`created_at = platform_saved_at ?? posted_at ?? sync time`); the owner chose this for X bookmarks, which have no bookmark time. A live capture is filed under now.
- `created_at` **and** `updated_at` take that date on a new synced link (so a synced 2021 bookmark sits in 2021 in the default sort, not at the top). Set only `created_at` if synced items should lead Everything instead. The backfill leaves `updated_at` as it is, so synced X bookmarks from before 0.4.7 keep `updated_at` at their old date (sync time or sortIndex) under Recently updated.
- `hg_saved_at` for a synced row whose `created_at` is a platform's date is its sync run's time, read from the nearest synced row (by `order_index`) dated at sync time; the alternative is leaving it NULL.
- Pinterest boards go in `lists` as `board:<name>`.
- Undated YouTube likes are dated at sync time, 1 ms apart; the alternative is the database's insert time (ties within a batch, and older batches landing above newer ones).
- The watermark is 20 in a row; a batch is 25 items; the pace is 2.5–4.5 s per page.
- X's direct ask takes 100 bookmarks a page (about 155 requests for 15,000 rather than 775); if X refuses 100 (HTTP 400 or 422) it asks once more for 20 and pages on with 20.
- Resume keeps one saved place per platform, only in the extension (`chrome.storage.local`); a new Full backfill forgets it.
- The extension is now called “HyperGarden” in Chrome (name, toolbar title, menus, toasts, popup and settings); its storage, its `memex-extension/<version>` client name and its default addresses are unchanged, so live capture and saved settings carry over.

## 8. Testing it live

1. `cd extension && npm ci && npm run build`, then in Chrome: `chrome://extensions` → Developer mode → Load unpacked → `extension/.output/chrome-mv3` (or Reload the existing one).
2. In the extension's settings (right-click its icon → Options) set the memex-api address and an access token (HyperGarden → Settings → Access tokens). For a local API, run `cd api && npm run dev` (port 8788) against a database you can write to; this branch's batch route isn't deployed.
3. Run the app (`npm run dev`, which serves on localhost, or the deployed app once this merges), sign in, open Settings → Sync. It should say the extension is connected.
4. Be signed in to X, Pinterest and YouTube in the same browser. Press Sync on one platform; a background tab opens, the counts move, and new cards appear in Everything. Try Cancel, closing the tab, and a second sync (it should stop at the watermark after one or two pages).

The parsers are tested on invented answers shaped like each platform's (`extension/sources/sync/sync.test.ts`); the live shapes, and how each site behaves in a background tab, can only be confirmed this way.
