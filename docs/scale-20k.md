# Scale to 20,000+ links

How Everything stays fast with 20,000 to 25,000 links (branch `feat/scale-20k`, 2026-12-19): what was slow, how the links are read, kept on the device and brought up to date, what the grid does differently, the migration it adds, the numbers, and how to measure again. The grid's earlier work is [`library-grid-performance.md`](library-grid-performance.md); this builds on it.

## What was slow

An account of about 23,700 links (mostly from the extension's resync) showed five problems:

1. **A slow first load.** Every link was read in 24 requests of 1,000 rows, one after another, each with a join nothing used (`project:projects(id, name)`).
2. **The copy on the device stopped at about 3,500 links.** React Query's persister wrote one JSON blob to `localStorage`, whose ~5 MB quota it passed silently. A reload past that started from nothing, and every visit read everything again.
3. **Misleading counts while loading.** The count showed whatever had arrived so far.
4. **Filter toggles lagged** (long tasks of 115–130ms on Loose on 20,000 cards; Loose is now No deck in the Decks menu, and the bench picks it there).
5. **Scrolling was choppy** (11–16fps going down). The grid re-estimated every card on any change, `new URL` ran in per-card helpers (`getHostname`, `cardText`, `isAvatarUrl`, the X checks), and every measured card height forced a synchronous re-render with `flushSync`, many per frame.

## How links are read now

### Every link, in parallel pages

`selectAllPages` (core `supabase/paging.ts`) reads page 1 with an exact count, then the rest **five pages at a time** (`PAGE_CONCURRENCY`), in page order, so 24 round trips become about 6. Without a count it falls back to reading one page after another until a short page. After a failed page no new page starts. `onProgress` reports `{ loaded, total }` as pages land.

The links are read with **an explicit column list** (core `supabase/linkColumns.ts`, `LINK_COLUMNS`): every field of `Link`, and the tag joins, and nothing else. If a database is missing an optional column (`pin_position`, `to_read_at`, `read_at` before their migrations) or the `link_tags` join, the read retries without it rather than failing.

`links.getByIds(ids)` reads given rows (100 per `in.(…)` request). Polling for a preview that is still on its way uses it (below).

### This device's copy (IndexedDB)

`src/data/localCache.ts` replaces the localStorage persister. Zero dependencies: the browser's own `indexedDB`.

- **Per account.** Every entry is keyed under the user's id. The session names the owner (`SessionContext` → `localCache.setOwner`); on a hard refresh the last owner's copy starts loading before the session is known. Signing out forgets that account's copy. The dev data switch (`DataSwitch.ts`) clears everything.
- **Links one row per entry**, so a delta writes only the rows that changed. The other lists (`PERSISTED_LIST_KEYS` in `src/data/cacheKeys.ts`: jots, notes, tasks, spaces, saved views, decks, deck links, space memberships, tags, counts) are one entry each. Inbox proposals are read fresh.
- **Complete or not at all.** The links' meta (row count, watermark, last full read) is written in the same transaction as the last rows. A copy cut short by a closed tab has the wrong count and is read again in full.
- **When it's written.** A list is written on the task after it changes, so a reload right after (a deck's density switched, a note renamed) paints the change, not the copy before it. Link rows are batched: from 800ms after a change, in idle time, 1,500 rows per transaction, and once more when the page is hidden.
- **Never flashes empty.** Restored lists are put in the React Query cache before the first read resolves; a read waits up to 4 s for the copy before going to the network alone.
- **A cache, never the truth.** A failure anywhere (private browsing, a corrupt or blocked database, a full disk, no IndexedDB) leaves the app reading from the network as if the copy were empty. A copy older than 30 days isn't shown.
- **Schema-versioned.** `CACHE_SCHEMA_VERSION` is the database version: bump it and every stored copy is dropped on the next open.
- The old `EX_P02_REACT_QUERY_OFFLINE_CACHE` key is removed from localStorage on start.

`@tanstack/query-persist-client-core` and `@tanstack/query-sync-storage-persister` are gone from `package.json`.

### Only what changed (delta sync)

Core `linkSync.ts` (`syncLinks`, shared by any client, tested against the in-memory repository) decides each read. The web app calls it from `src/data/linkSync.ts` as the links query's `queryFn`.

- **A delta** when the device has a copy and a **watermark** (the newest server time it has seen, less the length of the read that saw it, so a row that changed mid-read is asked for again): `links.getDelta(since)` reads the rows with `changed_at >= since` and the tombstones in `link_deletions` with `deleted_at >= since`, and `mergeLinkDelta` lays them over the copy. Rows that didn't change keep their identity, so nothing re-renders or is written again for them.
- **`changed_at`, not `updated_at`.** A capture with a platform date (memex-api, the extension's resync) inserts a link whose `updated_at` is when it was saved or posted elsewhere: years back, or up to five minutes ahead. A delta by `updated_at` would miss those rows, and a full read's watermark could land ahead of the server's clock. `changed_at` is set by a trigger to the server's own time on every insert and update, whatever the client sends; a delta reads it and its watermark comes from it. A full read doesn't ask for it (so a database without the migration costs no failed request); its watermark is the newest `updated_at`, never later than when the read began.
- **A 60-second overlap** (`SYNC_OVERLAP_MS`): each delta asks again for the last minute before the watermark, which covers clock skew and writes still committing when the last read ran.
- **A full read** (parallel pages, above) when there is no copy, no watermark, no `link_deletions` table yet, the last full read is over **72 hours** old (`FULL_SYNC_MAX_AGE_MS`), or forced.
- **Self-heal.** After a delta, the merged count is checked against the server's exact count (`repository.counts.get()`, which also keeps the hero's totals fresh). If they disagree (a restore or backfill that ran with triggers off, a copy cut short), everything is read again, at most once every 10 minutes (`MISMATCH_RESYNC_MIN_MS`) so a count that never settles can't loop.
- **Without the migration** `getDelta` answers `{ supported: false, reason: 'no-tombstones' }` (`link_deletions` missing: PostgREST `42P01` / `PGRST205`; or `changed_at` missing), remembered for the session, and every read is a full parallel read. That is how production ran until the migration was applied (2026-12-19, below), and how any database without it still runs.

### Previews still on their way

A link saved from elsewhere (the iOS Shortcut, the share sheet, the extension) arrives with `content_status = 'pending'`. `src/data/pendingPreviews.ts` re-reads only those rows with `getByIds` (at most 50 a poll, every 4 s, from 3 s to 2 minutes after the save) and `patchLinkRows` puts them in place. Before, one pending preview re-read all 23,000 links every 4 s.

### What the bar shows while loading

`src/data/linkLoad.ts` tracks a read (`phase`, `mode`, `loaded`, `total`). On a first load Everything's count reads **“Loading 6,000 of 23,694…”** (the phone's count line: “6,000 of 23,694”), the loaded number in a fixed width so the line never shifts, and a **royal-blue hairline** under the search head fills as pages arrive (`role="progressbar"` with `aria-valuenow`/`aria-valuemax`; a moving segment when the total isn't known yet; a still line under reduced motion). A delta that takes longer than 600ms (`QUIET_SYNC_MS`) shows the hairline with “Bringing your cards up to date” as its name; a quick one shows nothing. The total counts links; notes, tasks and jots load with them and join the final count.

## The grid and filters

- **Struct-of-arrays layout** (`src/utils/masonry.ts`): positions in `Float64Array`s, `boxesInRange` by binary search, `anchorIn` for scroll anchoring. A layout of 25,000 cards is plain arithmetic (tested under 100ms; measured a few milliseconds).
- **No `flushSync`.** `MasonryLayout` keeps a resolved-height cache with dirty keys: a measured height, a new picture ratio or a changed estimate marks only its cards, and one `requestAnimationFrame` re-lays out once per frame. The `ResizeObserver` skips a measurement within 0.5px of the drawn height.
- **Estimates and size tokens are memoized per row** (`StreamPage.tsx`: `WeakMap`s keyed on the row object, checked against width, density, phone, URL and picture ratio). A picture ratio that arrives re-estimates only the cards showing that picture (`subscribeEstimates`).
- **No `new URL` in hot helpers.** `getHostname`, `getLinkTitle`, `xPostRef`, `isAvatarUrl`, `isXPost` and `cardText` are memoized (core `links.ts`, `linkContent.ts`, bounded string memos and `WeakMap`s). The X and twimg checks try a cheap regex first and parse only what might match. `hashUrl` and `guessImageRatio` in `imageRatios.ts` are memoized.
- **Lazy panels.** The View panel's tabs and its shown-links list are built only while the panel is open; the selection's links only when something is selected; the List's day groups only in the List.
- `groupByTime` (core `time.ts`) works out today's start once per call.
- **No Inbox count on every page** (2026-12-19). While the Inbox is hidden (`SHOW_INBOX`), the top bar and ⌘K don't call `useInboxSummary`, which held a settled copy of every link, note, task and jot and re-rendered the top bar when any of them changed.

## The migration

[`supabase/migrations/20261219120000_scale_indexes_and_tombstones.sql`](../supabase/migrations/20261219120000_scale_indexes_and_tombstones.sql), **additive only, applied to production on 2026-12-19, about 11:15 PM ET (04:15 UTC on the 20th), with the owner's go-ahead** (below):

- `idx_links_user_created_id` on `links (user_id, created_at DESC, id)`: the full read's order.
- `idx_links_user_updated_id` on `links (user_id, updated_at DESC, id)`: reads that sort or filter by `updated_at` (from the plan; the delta itself uses the next one).
- **`links.changed_at`** (`timestamptz NOT NULL DEFAULT now()`), its index `idx_links_user_changed_id (user_id, changed_at DESC, id)`, and `set_link_changed_at()`, a `BEFORE INSERT OR UPDATE` trigger that sets it to `now()` whatever the client sent. The default fills existing rows with the moment the migration runs, without rewriting the table (a constant default since Postgres 11).
- `link_deletions (id, user_id, link_id, deleted_at)`: a deleted link's id and time, nothing of its content. RLS on, one SELECT policy (owner only), no write policy; index `idx_link_deletions_user_deleted (user_id, deleted_at DESC)`.
- `record_link_deletion()`, an `AFTER DELETE` trigger on `links` (`SECURITY DEFINER`, `search_path = ''`), writes one tombstone per deleted link, whoever deletes it. It writes none when the account itself is being deleted (its user row is already gone), so account deletion still works. Restores run with triggers off and write none; the count check heals the copy.
- The rollback is in the file's header.

pgTAP: [`supabase/tests/link_deletions.test.sql`](../supabase/tests/link_deletions.test.sql) (23 checks: the schema; `changed_at` is the server's time on an insert dated 2019 and on an update, and `updated_at` keeps the date it was given; a tombstone per delete through RLS and as owner; owner-only reads; direct inserts and deletes refused; another user's delete a no-op; account deletion). It passes 23/23 on production's schema from a backup with the To-Read migration under it (`scripts/test-db.sh --since 20261217000000`, 2026-12-19).

**Applied** to production on 2026-12-19, about 11:15 PM ET (04:15 UTC on the 20th), with the owner's go-ahead, as [`database-migrations.md`](database-migrations.md) says: a backup first (`scripts/backup-supabase.sh` → `~/memex-backups/2026-12-20T041520Z/`, `SHA256SUMS` OK; production had none of the migration's objects), `supabase migration list` (this file the only one pending), `supabase db push --dry-run`, `supabase db push`, and a second backup (`~/memex-backups/2026-12-20T041657Z/`, `SHA256SUMS` OK). The two backups compared: all 23,733 links intact (the same ids, every existing column unchanged), `changed_at` set on every row, `link_deletions` empty, no other table's row count changed; the four indexes, both triggers and the policy are in the schema. The backups stay on that machine, outside the repo.

Nothing in the app needs to change: the next read finds the table and devices move from full reads to deltas on their own. Because every existing row's `changed_at` is the moment the migration ran, each device's first delta after it (the first load of this branch's web app once it is deployed) reads every link once (with the hairline), so a copy made before the migration ends up complete; links deleted before it are caught by the count check. Deltas are small from then on. The web app in production today doesn't read `changed_at` or `link_deletions`; the triggers fill them for it all the same.

## Numbers

`scripts/bench-grid.mjs` on a `--mode bench` production bundle of `VITE_MEMEX_FIXTURES=large:20000` (20,046 cards: 16,693 links plus notes, tasks and jots), headless Chrome at 1280×800, 2× DPR, fresh profile, pictures served with a 60–700ms delay. Two runs each; baseline is `457c356` (`feat/extension-sync`), after is this branch.

| | Before | After |
|---|---|---|
| Load: long tasks / longest / total blocking | 27–28 / 396–402ms / 2,424–2,454ms | **3 / 193–197ms / 254–277ms** |
| Load: first card | 979–983ms | **536–574ms** |
| Load CLS | 0.0004 | 0.0004 |
| Scroll down at 3,000px/s | 16fps, 135–136 dropped, worst frame 267ms, 22 long tasks | **60fps, 0 dropped, worst 17ms, 0 long tasks** |
| Scroll down at 8,400px/s | 11fps, 154–156 dropped, worst 250ms, 23–24 long tasks | **60fps, 0 dropped, worst 17ms, 0** |
| Scroll up at 6,000px/s | 41–43fps, 28–36 dropped, worst 150ms, 4–5 long tasks | **60fps, 0 dropped, worst 17ms, 0** |
| Cards moving on screen while scrolling | 5–22 per run | **0** |
| Loose toggles (4): to paint / worst frame / long tasks | 20–170ms / up to 133ms / up to 131ms | **21–52ms / 17–33ms / none** |
| Search typing: worst event / long tasks | 48–88ms / up to 148ms | **32–48ms / none** |
| Hard refresh: longest task / total blocking | 384–391ms / 994–1,009ms | **194–198ms / 274–275ms** |
| Hard refresh: first card | 977–984ms (the fixtures, from memory) | **572–603ms**, 16,693 links read back from IndexedDB at 428–455ms, then a delta (1 row changed) |

Mounted cards stay at or under 75 while scrolling. The bench's fixtures answer at once, so it measures the main thread; against a real account the first load's network time comes on top, and is where the five-way paging and the IndexedDB copy save most (a return visit shows the copy at once and reads only a delta).

With the scroll rail (2026-12-20, [`library-views.md`](library-views.md) → Scroll rail), two runs: load 3 long tasks, longest 194–209ms, total blocking 252–312ms, first card 530–606ms, CLS 0.0003; all three scrolls still 60fps, 0 dropped, worst frame 17ms, 0 long tasks. Its ticks cost about 3ms once per order or layout change; a frame's binary search under a microsecond.

## Measuring again

```bash
# The bench (local only; deploys build in production mode and never use fixtures)
VITE_MEMEX_FIXTURES=large:20000 npx vite build --mode bench --outDir /tmp/memex-bench
npx vite preview --outDir /tmp/memex-bench --port 4173
node scripts/bench-grid.mjs http://localhost:4173/everything?view=grid   # HYDRATE=0 skips the hard-refresh step

# See a first load's progress: links read in slow pages (ms per round of five pages)
VITE_MEMEX_FIXTURES=large:20000 VITE_MEMEX_FIXTURE_PAGE_MS=700 npm run dev
```

The bench records `performance.mark`s the app leaves: `hypergarden:cache-restored` (lists and links read back) and `hypergarden:links-synced` (mode, reason, rows, changed, removed). They are in any profile of the real app too.

## Choices the owner can reverse

- **A full read every 72 hours** (`FULL_SYNC_MAX_AGE_MS`), whatever the deltas said. Shorter costs a full read more often; longer leaves a missed change around longer.
- **Signing out forgets the device's copy.** Keeping it would make signing back in instant, at the cost of leaving the library on a shared device.
- **Five pages at a time** (`PAGE_CONCURRENCY`). Supabase answers them in parallel; more mostly queues on the browser's connection limit.
- **An explicit column list** instead of `select('*')`. A new column on `links` must be added to `LINK_COLUMNS` to reach the app.
- **The 600ms quiet period** before a delta shows the hairline.
- **The first delta after a full read can be larger than it needs to be** when the newest `updated_at` is older than the newest change (a resync's backdated rows): it reads back to that time once, then the watermark is the server's own.
- **Tombstones are never pruned.** They are small (four columns). A periodic cleanup older than the 72-hour full read would be safe, but needs a scheduled job, which the Free plan's setup doesn't have.

## Limits and next

- **Tag changes from another device** live in `link_tags` and don't move `links.changed_at`, so a delta doesn't see them; the next full read (at most 72 hours) does. The tag interface is hidden, and this device's own tag changes go through the change log as before.
- **Notes, tasks and jots** are still read whole each time (hundreds, not thousands). The same delta could cover them if they grow.
- **The iPhone app** still reads through the plain repository; `syncLinks` is in core for when it wants the same.
