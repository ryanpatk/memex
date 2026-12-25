# TODO

Working checklist to keep memex moving. Updated 2026-12-24 (the Go backend, Phases 0–3) — prune freely as things land. Items below the first section were written before Everything + Decks and keep the words of their day (Cards, the Journal, spaces).

## 🐹 Plain Go backend, Phases 0–3 (built 2026-12-24 on `feat/go-backend-phase1`, `-phase2` and `-phase3`, not merged or deployed)

`backend/README.md`, `docs/DECISIONS.md` → “A plain Go backend, Phase 0 and Phase 1” and “… Phase 2”.

- [x] Phase 0: `backend/db/migrations/0001_baseline.sql` from a read-only production dump (backup `2026-12-25T002303Z`, `SHA256SUMS` OK); replays with goose on Postgres 17 and 14; `pg_dump -s -n public` identical to the backup's but for four grants to the `postgres` role (`backend/scripts/check_baseline.sh`).
- [x] Phase 1: memexd (`backend/`), the read-side `/v1` API, the `$user_id` guard test, RLS via `SET LOCAL`, integration tests on a throwaway database, `createHttpRepository` (reads; writes throw until Phase 2), the parity test (`backend/scripts/parity.sh`), `backend/Dockerfile`, `render.yaml` (not deployed).
- [x] Phase 2 (`feat/go-backend-phase2`): every `/v1` write and `createHttpRepository` complete; memex-api's routes and token auth; `/mcp` with all 13 tools, audit and write keys; the page read on River (`cmd/rivermigrate`, never on start); golden vectors from the TypeScript; `backend/scripts/worker_parity.sh` (Worker vs memexd, live).
- [x] Phase 3, the code (`feat/go-backend-phase3`, 2026-12-24): the web app's opt-in switch (`VITE_API_BACKEND=go`, `VITE_GO_API_URL`; Supabase stays the default and `npm run deploy` refuses it), `render.yaml` and the image ready, `backend/scripts/staging-smoke.sh`, the baseline applies to a new Supabase project; the River tests pass on Postgres 17.12 and `worker_parity.sh` no longer depends on timing or order.
- [ ] Phase 3, on Render (nothing created yet): the owner picks staging's database (a Supabase project of its own is recommended), then the steps in `backend/README.md` → Staging on Render.
- [ ] A Go job in CI (`go vet`, `go test -race` with a Postgres service, `sqlc diff`).
- [ ] **memex-api bugs the live comparison found** (production code, not changed): the MCP agent reads throw on a link with a NULL `created_at`; a batch of MCP calls where only some audit rows carry `result_ref` is refused by PostgREST (PGRST102), so none of that batch's audit rows are written.
- [ ] **The owner:** review and merge `feat/go-backend-phase1`, `feat/go-backend-phase2` and `feat/go-backend-phase3` (nothing changes in the apps as deployed).

## 🛒 Staging tray; Pinned and To-Read become decks (built 2026-12-23 on `feat/staging-tray-decks`, not merged or deployed; its migration is in production)

`docs/staging-tray.md`, `docs/DECISIONS.md` → “One staging tray; Pinned and To-Read are decks”.

- [x] **Migration `20261223120000_pins_and_to_read_to_decks.sql` applied to production on 2026-12-23 (03:10 UTC on the 24th).** Additive: a Pinned deck holding the 8 pinned links in pin order; no To-Read deck (0 links were on the list). `is_super_favorite`, `pin_position`, `to_read_at`, `read_at` untouched; no link row changed. Backed up before and after (`~/memex-backups/2026-12-24T030847Z`, `…T031216Z`, both `SHA256SUMS` OK); pgTAP `supabase/tests/pins_to_decks.test.sql` 16/16.
- [x] The top bar is the wordmark, Go to (⌘K), the light/dark key and the account: no Everything · To-Read pair, no Pinned button. `/to-read`, `/read` and `?show=read` land on Everything.
- [x] No pin or To-Read control on a card, the open card, ⌘K or the keys; the columns, `usePins`, `data/toRead.ts` and the space pins stay for the vault and the MCP.
- [x] One staging tray (`src/components/staging/`) replaces the selection bar, the Deck Builder and the drop tray: stage by X, ⌘/Ctrl-click, Shift-click, ⌘A, the card's + key, the open card's Stage, or a drag to the right edge; save as a new deck (name, colour, Enter), add to an existing deck, `?build=` names a deck to add to, Open N, Copy, Delete… with a confirm. Lasts the tab's session. A pill when collapsed; a bottom sheet on a phone.
- [x] `npm run deploy`'s fixture check works from a folder with a space in its name (`fileURLToPath`, not `URL.pathname`).
- [x] Retired with the UI they checked: `scripts/check-pins.mjs`, `scripts/check-deck-building.mjs`. `check-everything`, `check-decks`, `check-instant`, `check-open-all`, `check-spaces`, `check-popovers`, `check-shift` follow the tray.
- [x] The open tray docks and narrows the grid like the Deck Builder did, keeping your place (2026-12-24, the owner's ask); the phone's Save as deck is an icon key so the chip row fits at 390 px.
- [ ] **The owner:** try the tray on `localhost:5173` (desktop and phone), then merge and deploy the web app. The Pinned deck is already in production; until the deploy, the live app still shows the Pinned button too.
- [ ] **The owner:** decide whether the pin and To-Read columns are ever dropped (not before an export check; never without a backup and your OK).

## Grid stability and the loading columns (built 2026-12-20 on `feat/masonry-stability`, not merged or deployed)

`docs/library-grid-performance.md` → Stable while scrolling, Loading; `docs/DECISIONS.md` → “Cards keep their column”.

- [x] A card keeps its column once reached (pins); a change above the screen is taken up by that column's offset, eased back to 0 on the way up. 20,046 cards: column hops scrolling up after a leap 899 → 0; still 60fps, 0 dropped frames.
- [x] Measured heights in IndexedDB per density and width (sessionStorage stopped saving at this size); an unmounted card is estimated at the ratio it will mount at.
- [x] The loading placeholder has the grid's columns at every width and density (it was 3 where a desktop's Compact grid has 4–7). `scripts/check-masonry-stability.mjs` checks both.
- [ ] **The owner:** try it on `localhost:5173` with the real library, then merge and deploy.

## ⚡ Scale to 20,000+ links (built 2026-12-19 on `feat/scale-20k`, not merged or deployed; its migration is in production)

What it is, the numbers and every default: `docs/scale-20k.md`, `docs/DECISIONS.md` → “Scale to 20,000+ links”.

- [x] Links read five pages at a time with an explicit column list; `links.getByIds`; a pending preview re-reads only its rows.
- [x] This device's copy in IndexedDB (`src/data/localCache.ts`), per account, schema-versioned; the localStorage persister and its two packages are gone.
- [x] Delta sync (core `linkSync.ts`): only what changed (`links.changed_at`, the server's time; a resync's backdated `updated_at` can't be missed) since the watermark, a 60 s overlap, a count check that heals, a full read every 72 hours or when `link_deletions` is missing.
- [x] “Loading 6,000 of 23,694…” and a royal-blue hairline while the first load runs.
- [x] Grid and filters: no `flushSync`, one relayout per frame, memoized estimates and URL helpers. 20,046 cards: 60fps scrolling (was 11–16), no long tasks on filter toggles or typing.
- [ ] **The owner:** review, then merge and deploy the web app. The migration is already in production, so each device's first load after the deploy reads every link once and only what changed after that.
- [x] **Migration `20261219120000_scale_indexes_and_tombstones.sql` applied to production on 2026-12-19, about 11:15 PM ET (04:15 UTC on the 20th), with the owner's go-ahead.** Backed up before and after (`~/memex-backups/2026-12-20T041520Z/` and `~/memex-backups/2026-12-20T041657Z/`, checksums OK), `supabase db push` of that one file, then the two backups compared: all 23,733 links intact, `changed_at` on every row, `link_deletions` empty, no other row count changed. Its pgTAP test (`supabase/tests/link_deletions.test.sql`) passes 23/23 on production's schema from a backup (`scripts/test-db.sh --since 20261217000000`). How: `docs/scale-20k.md` → The migration.
- [ ] **Already failing before this branch:** `deck_rules.test.sql` #36 (“a signed-in user can’t run the fold”) on production's schema; the same on `457c356`.
- [ ] **Known limit:** a tag changed on another device shows here at the next full read (≤ 72 hours); the tag interface is hidden.

### Three timestamps; X bookmarks dated by their post (2026-12-20, same branch)

`docs/extension-sync.md` → Dates, `docs/DECISIONS.md` → “Three timestamps on a link”.

- [x] Migration `20261220120000_add_three_timestamps.sql` (additive): `links.posted_at`, `platform_saved_at`, `hg_saved_at` (the database's time on insert, never changed once set, by trigger). pgTAP `supabase/tests/three_timestamps.test.sql` 48/48 on production's schema from a backup.
- [x] X's `sortIndex` is only the list's order, never a date. A synced X bookmark is filed under its post's time (the id's Snowflake, or `legacy.created_at` for a post older than Snowflakes); Pinterest under the pin's save time; otherwise the sync's time. A live capture stays filed under now.
- [x] memex-api writes the date columns only when the database has them (retries without on `PGRST204`/`42703`); the web app reads none of them, so it works the same before the migration. Extension 0.4.7 sends `postedAt`, `platformSavedAt` and a compat `savedAt`.
- [x] `scripts/backfill-three-timestamps.mjs`: dry run by default; rehearsed on a local restore (matched the dry run, a second run wrote nothing); read-only dry run against production: 23,736 rows, 16,294 synced X bookmarks re-dated by their post, 0 non-X links touched, `updated_at` and `order_index` untouched.
- [x] **Applied to production on 2026-12-20, about 1:30 PM ET (18:30 UTC), with the owner's go-ahead.** Backed up before and after (`~/memex-backups/2026-12-20T182723Z/` and `~/memex-backups/2026-12-20T183140Z/`, checksums OK); `supabase db push` of that one file (the only one pending); the backfill's dry run, then `--apply`, then a dry run that found nothing left to write. 23,743 links, none lost: `hg_saved_at` on every row (0 NULL), `posted_at` on 16,348, `platform_saved_at` on 5,956, `created_at` moved on 16,294 synced X bookmarks and nothing else; comparing the two backups row by row, only `created_at` (those 16,294) and `changed_at` (every row) changed, `updated_at` and `order_index` none. Every row's `changed_at` moved, so each device re-reads its links once in its next delta.
- [ ] **The owner:** deploy memex-api (it then writes `posted_at` / `platform_saved_at` on new captures; until then the extension's compat `savedAt` dates new syncs the same way), and reload the extension (0.4.7) from `extension/.output/chrome-mv3` if it isn't already.
- [ ] **The owner:** decide whether Recently updated should follow the new dates (the backfill leaves `updated_at` alone, so 16,294 bookmarks keep the sync's date there).

### Seven tweaks (2026-12-19, same branch)

`docs/DECISIONS.md` → “Seven tweaks to Everything”.

- [x] No drop tray while the Deck Builder is open; the builder takes the drop.
- [x] The Decks filter stays while the builder is open (building from an old deck; the either/or rule is gone).
- [x] Newest saved is the default sort; a chosen sort (address, saved view) is kept.
- [x] Leaving To-Read keeps Everything's words, chips, sort and layout.
- [x] Loose chip → No deck in the Decks menu (`in:loose` underneath).
- [x] Saved facet hidden (`SHOW_SAVED_FACET`); `saved:` still filters.
- [x] Inbox hidden (`SHOW_INBOX`): no button, no ⌘K entry, no count worked out on every page; `/inbox` and `inbox_proposals` kept.
- [ ] **The owner:** decide when the Saved facet and the Inbox come back (flip the flags in `src/constants/modules.ts`).

### Scroll rail (2026-12-20, same branch)

`docs/library-views.md` → Scroll rail.

- [x] A timeline down the right edge of Everything's grid, a deck's page and To-Read once the list is over three screens: years, months, weeks or days by the span, each tick where that period's cards start, labels that never touch. Quiet at rest (hairline ticks, a blue notch); hovered, scrolled or dragged it shows the labels and a pill with the period. Press to jump, drag to scrub, keys as a slider.
- [x] Non-date sorts and To-Read get a position rail (“1,204 of 20,046”), never dates. None in the List, Table or Timeline.
- [x] Left of the staging tray's panel (was the Deck Builder's), above Back to top and the tray's pill (was the selection bar); on a phone only while scrolling, a 44px notch, clear of edge swipes. 60fps scrolling at 20,046 cards unchanged.
- [x] The date pill is a handle while it shows: a dot grip and a grab cursor, hover keeps it, a drag on it scrubs from where it was taken, and a press on it never clicks the card under it; at rest it takes no pointer. A finger can take it on a phone.
- [x] Fisheye rail: shipped on `main` (`fa51a19`, `41ccdaa`): even until it is taken, then it zooms in around where you are (5× at most); tune with `LENS_*` in `scrollRailRules.ts` if the owner wants it calmer or stronger.

### A card's date is when it was saved (2026-12-20, same branch)

`docs/library-views.md` → The date a card shows.

- [x] List rows (links, notes, tasks) showed `updated_at`, so a resync or a fetched preview made an old save read “just now”; they show when it was saved, like the grid, and “Updated …” only under the Recently updated sort.
- [x] Post cards and post rows showed when the post was written; they show when it was saved. The open card keeps the post's date as “posted …”.
- [x] Every card date is a `<time>` with “Saved …” in full as its tooltip; the Table's tooltips say Saved or Updated.

### Back to top (2026-12-19, same branch)

`docs/library-views.md` → Back to top.

- [x] A Back to top key, bottom right, once Everything, To-Read or a deck's page has scrolled about a screen (600–800px); a short glide up (one jump with reduced motion), focus on the page's heading. Left of the Deck Builder's panel; above a phone's search field, the builder's tray, the selection bar and the +. None in the Timeline. 60fps scrolling at 20,046 cards unchanged.

## Live preview and To-Read data (2026-12-17)

- [x] **A saved link's preview shows without a reload.** The card drawn while the save was `pending` was keeping its first shape, so the picture stayed in the favicon slot until a refresh. It now shows as it arrives (`data-preview-arrived`), and a row left `pending` by another client is re-read for at most two minutes. `docs/link-content.md`.
- [x] **To-Read data layer.** `to_read_at` / `read_at`, migration `20261217120000_add_to_read.sql` (additive; in production's migration history, found 2026-12-20). `useToRead`, `addToRead`, `removeFromRead`, `markLinkRead`, `toggleToRead`. `docs/to-read.md`.
- [x] **The owner:** apply the migration when you want To-Read to persist. *(Done: `supabase migration list` on 2026-12-20 shows `20261217120000` applied to production, and `links` has `to_read_at` and `read_at`; when it was applied isn't recorded here.)* The list UI is Hypergarden's To-Read view (below).

## 🔄 Extension sync (built 2026-12-18 on `feat/extension-sync`, not merged or deployed)

What it is and every default: `docs/extension-sync.md`, `docs/DECISIONS.md` → “Extension sync”.

- [x] `POST /api/capture/batch` (25 items, deduped, one insert, no scraper fan-out); `savedAt` on `/api/capture` and the batch.
- [x] `hypergarden-sync-v1` bridge; X, Pinterest and YouTube walkers in the extension; Settings → Sync in the app; Everything refreshes as items arrive.
- [x] Tests: `savedAt`, X Snowflake dates, the batch route (dedupe, cap, `resync`, no fan-out), the walkers' parsers, the bridge messages and the sheet's states.
- [ ] **The owner:** review, then merge and deploy memex-api and the web app (no migration). Reload the extension (it is called HyperGarden now) and test each platform live (`docs/extension-sync.md` §8). The walkers were built against invented answers shaped like each platform's; only a live run confirms the shapes and how each site pages in a background tab.
- [ ] **Known limits:** a Pinterest pin saved live and later synced can appear twice (different pin ids); YouTube likes have no liked date.

## 📝 Link content (Milestone B1, built 2026-12-13)

## 📝 Link content (Milestone B1, built 2026-12-13)

What it is and every default: `docs/link-content.md`, `docs/DECISIONS.md` → “Milestone B1: link content”.

- [x] **The scraper says what a link says:** an X post's text from an ordered chain (the extension's own text, fxtwitter, X's syndication endpoint, X's oEmbed, the page's meta tags; `X_CHAIN` is the order and the kill switch), a page's readable-text excerpt (capped, CPU measured); an avatar is never the picture. `GET /api/scrape` answers as before with new fields; `POST` carries the text the extension already has.
- [x] **Storage:** migration `20261213130000_link_content.sql` (additive: `links.excerpt`, `content_meta`, `content_status`, `content_fetched_at`, all nullable). No backfill; old rows untouched.
- [x] **Saves stay instant:** the web app's deferred page read writes the content quietly; a memex-api capture answers at once and fills the row afterwards. The extension sends a post's words as `excerpt`, not `description`.
- [x] **Cards lead with the text** in Cozy, Compact, Dense, the Timeline and the open card; rows saved earlier draw from their description, with an avatar never the picture.
- [x] **Search:** the excerpt and the author; `from:@handle`; `type:post` and the Posts chip; both work in a deck's rule.
- [x] **MCP:** fetched text is fenced as untrusted; an agent can't supply an excerpt.
- [x] **Checks:** scraper unit tests (mocked network) in `npm test`; `scripts/check-link-content.mjs` (new, CI); `supabase/tests/link_content.test.sql`; `scraper/scripts/measure-extract.mjs` (local).
- [ ] **The owner:** reload the extension (chrome://extensions → memex → Reload) so it sends a post's words as the excerpt. Reload any open memex tab and, on the phone, close and reopen the app. Then save a post from X and a long article and look at the cards; try `from:@handle` and the Posts chip.
- [ ] **The owner, to decide** (each is small to change; the list is in `docs/link-content.md` → “Choices the owner can reverse”): fxtwitter sees which post ids are saved (take it out of `X_CHAIN` if that isn't acceptable); the line counts per density; a post's card title is the first 80 characters of its text; the extension no longer writes a post's words to the description.
- [ ] **Known limits until Milestone B2:** links saved before 2026-12-13 have no excerpt (they draw from their description); a failed fetch stays failed (no retry, no Refresh); a page's whole text isn't searched.

## 🌱 Hypergarden (built 2026-12-17 on `hypergarden/opus-lead`, not deployed)

What it is and every default: [`design/hypergarden/README.md`](design/hypergarden/README.md), `docs/DECISIONS.md` → “Hypergarden”.

- [x] Look: royal blue on cool e-ink paper (`src/styles/hypergarden/`), WCAG AA checked by `tokens.test.ts`; the e-ink transition (`eink.css`, `utils/eink.ts`).
- [x] Brand: the mark (a pixel sprout on a hyperlink's underline), wordmark, favicon, PNG icons, OG image, manifest, titles and user-facing words.
- [x] One layout: Everything · To-Read; `/decks` and `/read` redirect; the builder's either/or rule kept (dropped 2026-12-19: the Decks filter stays while the builder is open).
- [x] Owner review (2026-12-17): no Decks tab or strip (the In a deck filter shows a deck on the grid; the Deck Builder's Details opens it; ← Everything on a deck); the pixel-sprout mark scrapped for an HG monogram on icons; the wordmark “HyperGarden”, Hyper bold, Garden regular, royal blue; the canvas breathes (three slow focal points, compositor only, still with reduced motion).
- [x] The canvas is dithered light instead of a dot grid over a gradient (prototype, 2026-12-20, `feat/dithered-gradient`, not merged). The owner: look at it in light and dark, on a laptop and a phone, then keep it or say what to change (inks, strength and places are in `src/utils/fluid.ts`).
- [x] The canvas flows and answers scrolling (2026-12-23, `feat/dithered-gradient`, not merged): a WebGL shader, domain-warped pools through the Bayer screen at 2 CSS px cells; scrolling carries, stretches and swells it, the rail and view switches pulse it. The owner: look at it in light and dark and scroll a long list; say if it is too much, too little, or too fast (`src/utils/fluid.ts`).
- [x] The canvas is smooth: the dither is gone (2026-12-23, the owner: “focus more on the fluid aspect and remove the dither”; `feat/dithered-gradient`, not merged). Layered sine currents swirl the light at rest; scrolling drags and shears it, the pointer leaves a wake, the rail and view or layout switches send a wave. The owner: try it on localhost and a phone; say if it should move faster or slower, or cover more or less of the page (`WARPS`, `SHAPE` in `src/utils/fluid.ts`).
- [x] Light's canvas is white and blue only (no amber); dark mode's signal is visited-link purple everywhere, the canvas included (2026-12-23, the owner; `feat/dithered-gradient`, not merged). The owner: check dark mode on a laptop and a phone; say if the purple should be redder, bluer, lighter or quieter (`tokens.css` dark block, `DARK_PALETTE` in `src/utils/fluid.ts`).
- [x] The fluid light moves slower: about 0.62× at rest, at most 2.3× its resting pace while scrolling (was 3.4×), a longer settle (2026-12-23, the owner: “slow it down a little bit”; `feat/dithered-gradient`, not merged). The owner: say if it should be slower or faster still (`WARPS`, `POOLS`, `CHURN` in `src/utils/fluid.ts`).
- [x] A light/dark key in the top bar beside Pinned (2026-12-23, the owner; `feat/dithered-gradient`, not merged): icon only, the avatar's size, shares one switch with Settings → Dark mode (`utils/theme.ts`). The owner: try it on a phone; say if Settings → Dark mode should go.
- [x] To-Read view on the `to_read_at` / `read_at` contract (`docs/to-read.md`); from a card's sheet or a selection; mark read, unread and take off with Undo; Copy links and Copy as Markdown.
- [x] A saved link's preview arriving live settles in Hypergarden's e-ink steps (`data-preview-arrived`, `eink.css`).
- [x] Notes editor: one column of paper, a quiet bar, mono save state, one blue focus line.
- [ ] Owner: review on a phone, then decide whether to merge and deploy.
- [ ] Later: To-Read in the iPhone app and memex-api's MCP tools; `is:toread` in the search; the extension's “Read later”.

## Design lab

- [x] [Round 4 · Pocket Cards](design/explorations/round-4/RATIONALE.md) — refine Lively controls, motion and phone layouts in the fixture lab.

- [x] [Round 3 · Pocket Cards](design/explorations/round-3/RATIONALE.md) — compare Calm and Lively on fixture data. Production design unchanged.

## 🃏 Everything + Decks (Milestone A, built 2026-12-12)

What it is and every default: `docs/DECISIONS.md` → “Everything + Decks (Milestone A)”, `docs/decks.md`, `docs/library-views.md`.

- [x] **Navigation:** Everything · Decks in the top bar and the phone's tab bar; Timeline and Tasks in the account menu and ⌘K; `/everything` is home; `/library`, `/journal`, `/home` and `/spaces/:id` redirect and keep their query.
- [x] **The search bar as hero:** operators (`site:`, `type:`, `deck:`, `-word`, `"a phrase"`, `today`…) that stack as chips, facet chips (type, Site, Saved, In a deck, Loose), the count and sort beside the bar.
- [x] **One kind of deck:** a rule + added − hidden, Freeze, the header in plain words; share links show a rule deck's current cards (memex-api, at most 500); the vault carries the rule, colour and hidden ids. Migration `20261213120000_deck_rules.sql` (additive).
- [x] **Fast deck making:** S (Save as deck), A (Add to deck…), X, O, ⇧O, the selection bar, the “Deck made” toast with Open, Open tabs and Undo, the drop tray on decks, the Decks list by last opened with a filter.
- [x] **Spaces to decks, phase 1:** one deck per space that follows it (`public.memex_fold_spaces_into_decks()`, migration `20261213120100_spaces_to_decks.sql`, additive and idempotent); filing into spaces left the interface; the spaces tables are untouched.
- [x] **Timeline:** the Journal as a layout of Everything, composer docked, filtered by the bar and chips.
- [x] **Checks:** `scripts/check-everything.mjs` (new), `check-decks.mjs` extended; `check-spaces.mjs` reduced to what is left (no space interface anywhere, the redirect, the drop tray's decks); `check-shift.mjs` (new, local) measures layout shift.
- [ ] **The owner:** reload any open memex tab and, on the phone, close and reopen the app (it opens on Everything in Timeline now). Then try: type a search and press S; select a few cards (X, or a long press on the phone) and press A; open a deck that follows a space, hide a card and put it back; Freeze a deck and Undo.
- [ ] **The owner, to decide** (each is small to change; the whole list is in `docs/decks.md` → “Choices the owner can reverse”): a phone opens in Timeline and a desktop in the Compact grid; decks start Dense on a desktop; `@Space` in the composer still files into the space; card labels name the first deck (decided 2026-12-13: a card in no deck shows no words on its strip); the Inbox no longer suggests spaces; Tasks keeps its space pills as a filter; no selection in Timeline; no Delete on the phone's selection bar.
- [ ] **Spaces, phase 2** (retiring the spaces tables and the `@Space` filing): deferred 2026-12-13, not additive. Needs the owner's explicit OK before anyone starts. Tasks keeps its space pills and “By space” grouping until then.
- [x] **Milestone A follow-up** ✓ 2026-12-13 — no “Loose” on label strips; layout shift at or under 0.001 on all 56 page and width combinations in `check-shift.mjs` (List Compact at 375 px and the deck page at 390 px were 0.015).

**Next:** Milestone B2 (old links and depth: retry, a backfill script, the whole text and a Read view, full-text search), B3 (the extension: save a window as a deck, address-bar search, decks in the popup; no tab groups), B4 (out of the app: export formats, the share page, MCP deck and content tools, icon fetching, “Recently opened”), then Milestone C (the iPhone app catches up, a note per card, memex's own copies of pictures, link health, sections and notes inside a deck, pinned decks). `ROADMAP.md` → “Where it stands”.

## 🚀 v1 (scope approved 2026-11-01)

v1 stays on Supabase + Cloudflare Workers. Details and phase mapping: `ROADMAP.md` §5 “Releases” and decisions 18–20. v2 (later): leave Supabase for the vault backend, Tauri desktop app, embeddings.

- [x] **M7: v1 hardening + sign-off** ✓ 2026-11-02 — `docs/v1-signoff.md` (what shipped, what was verified, known limits) and `docs/security-audit.md`. Same-owner checks in the database (migration `20261104120000_same_owner_checks.sql` after backup `~/memex-backups/2026-11-03T030204Z`; pgTAP via `scripts/test-db.sh`); memex-api per-IP limit + streamed 413 caps (`4ab2233c`); web/mobile error and offline states (web `7a137b2d`); production smoke `api/scripts/v1-smoke.ts` 33/33 with cleanup
  - [ ] **Ryan:** the “Needs Ryan” list in `docs/v1-signoff.md` §4 (TestFlight + Safari share + Airplane Mode tests, extension v0.3.0, revoke old `[test]` tokens, rotate the GitHub OAuth secret, dismiss the M1-B approval, design docs, optional backfill, mobile questions, and M7's new ones: open sign-ups, `.env.migrate`, a signed-in pass of the error states)
- [x] **Memory Cards is the default look** ✓ 2026-11-17 — the redesign from `design/memory-cards/` (tokens, kit, every screen, `/styleguide` kit page) is the web default; `?look=classic` or Settings → Look keeps the old Pastel Sky look, and the last classic-only build is tag `classic-design-final` / branch `archive/classic-design` (`9d2ccdb`). Space colours: migration `20261116120000_add_space_color.sql` (additive `profiles.color`) applied after backup `~/memex-backups/2026-11-17T124353Z`; web version `40eb7aba` deployed. Grid still 60fps / 0 dropped on 2,400 cards. Notes: `design/memory-cards/SHIPPED.md`
- [x] **Finding, part one: one search, “Already saved” by page key, Import bookmarks** ✓ 2026-12-12 — ⌘K and Cards share one matcher (every word, any order, accents ignored) and ⌘K now finds links, notes and tasks; the web app's “Already saved” uses memex-api's page key; Settings → Import bookmarks takes a browser's HTML export, Pinboard JSON or a CSV, skips what's saved and makes a deck per folder (`docs/import.md`). No database changes. Commit `138203c`; web `e112fda0` deployed.
  - [ ] **Ryan:** import your own browser's bookmarks (Settings → Import bookmarks) and say whether folders-as-decks, no pictures on imported links, and Enter-opens-the-site in ⌘K are right (`docs/import.md` → “Choices the owner can reverse”).
- [x] **Milestone 1: Decks, memex as a portable web context** ✓ 2026-12-12 — a deck is an ordered set of links you open together as tabs (`docs/decks.md`): `/decks` (a desktop's landing page; the phone keeps the Journal and gains a Decks tab), the deck page (rename, reorder by drag or Shift+↑/↓, take out with Undo), Save as deck… and Open N in Cards' selection bar, Add to deck… on an open card, decks in ⌘K (⌘↵ opens the tabs); Open all with the launch sheet when pop-ups are blocked (what Chrome and iOS Safari do: `docs/open-tabs.md`); density Cozy · Compact · Dense with work mode (D key); private read-only share links (`/d/<token>`, memex-api `POST /deck-shares` and `GET /share/decks/<token>`, revocable in the deck's Share link… sheet). Migration `20261212120000_add_decks.sql` (additive: `decks`, `deck_links`, `deck_shares`) applied after backup `~/memex-backups/2026-12-12T014625Z` (verified with SHA256SUMS); a second backup `~/memex-backups/2026-12-12T014850Z` shows every existing table's row count unchanged. Commits `1c879a9`…`227413c`; memex-api `00092724-48be-42ab-b84d-79e86343b34a` (with the new `SHARE_RATE_LIMITER`), web `f4c82dd1-2d66-456b-b3c1-6bb5e9c46064`. Production smoke test with `[test]` data passed (share read, headers, a signed-out browser, revoke → the same 404 as a made-up link). It left, undeleted: the deck “[test] Deck smoke” (`ca6fadcd-1379-4285-ae7a-929e1e237706`, across spaces), its two links “[test] Deck smoke link 1/2” (example.com), and its share “[test] smoke”, revoked.
  - [ ] **Ryan:** reload any open memex tab (a desktop now opens on Decks). Try Open all on your own browsers, with pop-ups blocked and then allowed for memex; on the Mac, Safari wasn't measured (it needs Developer → “Allow remote automation”, `docs/open-tabs.md`). Make a share link for a deck, open it in a private window, then revoke it and reload (“This link isn't available.”). Remove the `[test]` smoke-test items listed below when you like.
  - [ ] **Ryan, to decide (all one-line changes):** a desktop's default density is Compact and a phone's Cozy; share links expire in 30 days unless you pick otherwise; a desktop lands on Decks; Dense rows are 44px on a touch screen.
- [x] **Home-screen icon, Cards field at the bottom, iOS share-sheet Shortcut** ✓ 2026-12-11 — the installed web app's icon is the iPhone app's (180 / 192 / 512 / maskable 512); on phones the Cards save/search field and its ••• sit at the bottom above the tab bar, with results and “Save as a jot” brought up above it and the keyboard (`docs/phone-web-app.md`); **Save to memex** in the iPhone share sheet is a signed Shortcut (Settings → iOS Shortcut) posting to memex-api's new `POST /api/share` with an ordinary access token: links dedupe like the extension's, text becomes a jot (`docs/ios-shortcut.md`). No database changes. Commit `159514f`; memex-api `b407c6bc`, web `e9e56f8c` deployed.
  - [ ] **Ryan:** delete the memex icon from the home screen and add it again from Safari (iOS keeps the old blank one); then Settings → iOS Shortcut: Make the token, Get “Save to memex”, and share a page from Safari and some text from Notes.
- [x] **Phone web app + the eight polish decisions** ✓ 2026-12-11 — long names fit, phones open on the Journal, sheets swipe shut, tasks rename in place, the iPhone app's Cards count matches the web, the current tab goes back to the top, odd space tiles keep their width, “Save as a jot” is in reach; plus the installed app's whole screen, the keyboard, + and Paste (`docs/phone-web-app.md`).
  - [ ] **Ryan:** close and reopen memex on the phone, then: Journal → Paste a link; swipe a sheet shut; rename a task. The iPhone app's half waits for the next TestFlight build.
- [x] **UI polish** ✓ 2026-12-11 — Emil Kowalski's five skills (`.claude/skills/`) run over the web app and the iPhone app: screens hold up to worst-case data (dev switch “Demo data / Worst case”), pages draw once instead of assembling in jumps, hovers don't stick on phones, sheets sit above the keyboard, and motion is quicker, interruptible and gentler with reduced motion. No change to the brand look; proposals held back are in the report.
  - [ ] **Ryan:** reload any open memex tab, walk the real-iPhone list, then cut a TestFlight build for the phone's half.
- [x] **Everything saves instantly** ✓ 2026-12-11 — every write in the app (new things, edits, ticks, due dates, filing, pins, order, spaces, views, Inbox decisions, deletes) shows in the next frame, is kept on the device and sent behind it: offline, a reload or a closed tab lose nothing. One engine for web and phone (core `changes/`). `docs/instant-save.md`; `scripts/check-instant.mjs`, in CI. No database changes. Commit `7f5da08`, web version `da3643eb` deployed.
  - [ ] **Ryan:** reload any open memex tab. The phone's half ships with the next TestFlight build.
- [x] **Saving a link is instant** ✓ 2026-12-11 — Enter, Enter, and the card is there in about 35ms (it took 2–10 seconds): the link is kept on this device and sent behind it, with Retry on its card if that fails. Nothing is fetched again after a save; List and Table render a page of rows at a time. `docs/instant-save.md`, checked by `scripts/check-capture.mjs`. No database changes. Commit `9fb0172`, web version `8be102f0` deployed.
  - [ ] **Ryan:** reload any open memex tab, then save a few links in a row.
- [x] **Drop tray reliability + update notice** ✓ 2026-11-19 — the tray now opens on every real drag (a held-button pointer move no longer ends the drag; it opens on the next frame or after 80ms), and an open tab offers “memex has been updated · Reload” when a newer build is deployed. `check-spaces.mjs` now uses real mouse drags. Commit `fb71606`, web version `3e962c8c` deployed. Ryan: reload any memex tab opened before today’s deploys.
- [x] **The spaces row** ✓ 2026-11-19 — Ryan's picks A + C + B from the “Cards grid and spaces” canvas: a compact bar sticks on Cards, space boards and Tasks once the pills scroll away (↑ back to top, the pills, Pinned); the pill row fits as many spaces as the window allows, the rest in More (then Edit spaces…); a drop tray of every space, + New space and Pin opens on every card drag; Edit spaces (More or Settings) orders spaces and hides them from the row; the phone's Spaces tab and pills follow (long-press a tile). Migration `20261119120000_add_space_order.sql` (additive `profiles.position`, backfilled 1…n by creation date, and `profiles.hidden` default false) applied after backup `~/memex-backups/2026-11-18T175125Z`; checked against `~/memex-backups/2026-11-18T175225Z` (row counts identical, no existing value changed). Web version `b912b42f` deployed; phone changes ship with the next TestFlight build. Notes: `docs/spaces-row.md`
  - [ ] **Ryan to check signed in:** scroll Cards, a space board and Tasks until the bar sticks, then press ↑; resize the window and watch the row fit (rest in More); drag a card while scrolled down and drop it on a space from More, on + New space, and a link on Pin; open More → Edit spaces…, reorder (drag or Alt+↑/↓) and hide one, check it leaves the row but stays in More, Move to… and ⌘K, and that colours didn't change
- [x] **Pinned sites back in the top bar** ✓ 2026-11-18 — design C (Ryan's call after trying A + C, web `4976b15d`, which crowded the nav pill): one gold pin button beside the Inbox opens the Pinned launcher with every pin; a space's pins inside a space (its page, or Cards with one space chosen), the global ones elsewhere; ⌥1–9; drag to reorder in the launcher, drag out or Edit pins to unpin, with Undo; drop a link card on the button to pin it; the phone's Spaces tab shows the global pins (long-press: move earlier/later, unpin). Pin order: migration `20261118120000_add_pin_positions.sql` (additive `pin_position` on `links` and `profile_links`, today's by-name order backfilled, no other value changed) applied after backup `~/memex-backups/2026-11-18T152623Z`; web version `5691ce1d` deployed. Phone changes ship with the next TestFlight build. Notes: `docs/pinned-sites.md`
  - [ ] **Ryan to check signed in:** the nav pill is just Journal · Cards · Tasks; the gold button opens your 11 pins in your order (keeps any order you set in the A + C build); drag one into place and reload; ⌥1 opens the first; drop a card on the gold button to pin it; on Cards with one space chosen the launcher shows that space's pins (or says how to pin one)
- [x] **Classic look retired on the web** ✓ 2026-11-17 — Memory Cards is the only look: the look flag, `?look=`, Settings → Look and every classic-only component, page and CSS rule are gone (64 files, ~31k lines; base CSS 16.6k → 2.8k lines; JS gzip 448 → 378 KiB, CSS gzip 59 → 28 KiB), computed styles unchanged on 28 screens, grid still 60fps / 0 dropped. Old `?look=classic` links are ignored and stale browser keys cleared. Web version `a8db2e92` deployed. The classic build stays at tag `classic-design-final`. Notes: `design/memory-cards/SHIPPED.md` → “Retiring the classic look”
  - [ ] **Ryan:** signed in on production, walk the main screens once (Journal, Cards with ••• → List / Table / a saved view, open a card and a note, Tasks, a space page, Inbox, Settings) and check nothing you used is missing; the one classic-only action not carried over is “Convert to link” on a note that is just a URL
- [x] **Popovers stay on screen** ✓ 2026-11-17 — one collision-aware Popover (Floating UI: flip, shift, size, portalled on `--mc-z-popover`) under every menu and panel; fixes the open card's ••• running off the window and the More pill's menu hiding behind the grid. `docs/popovers.md` (before/after screenshots), `scripts/check-popovers.mjs`
  - [ ] **Ryan:** on production, open a card near the bottom of the window → ••• (opens above), and with more than seven spaces press More (floats over the grid)
- [x] **GitHub avatar on the account button** ✓ 2026-11-17 — web (Memory Cards top bar, classic sidebar) and mobile (both looks) show the session's GitHub `avatar_url`, letter fallback when missing or broken (core `account.ts`). Web version `2c68984c` deployed. **Ryan:** sign in and check the picture shows (top bar, the phone app after its next build).
  - [ ] **Ryan:** signed in on production, pick a colour for a space (Space page → ••• → Space details), reload and check it stays; set it back to Automatic if you don't want it
  - [x] **Mobile:** Memory Cards is the phone's only look ✓ 2026-11-17: m01–m09 built, the flag and classic look removed (`design/memory-cards/SHIPPED.md` → Mobile). Checked by Jest/RNTL and the release-bundle check only, not on a simulator or device
  - [ ] **Ryan:** look at the phone app in the simulator or on a device (m01–m09), then cut a TestFlight build (nothing builds automatically; checklist in `docs/mobile.md`)
- [x] **Smooth Library grid** ✓ 2026-11-12 — the grid is virtualized and never shifts as pictures load: 5–10fps → 60fps with 0 dropped frames and 0 long tasks while scrolling 2,435 cards, DOM 40.5k → ~1k nodes, filter toggles and typing without long tasks. Causes, design, numbers and how to re-measure: `docs/library-grid-performance.md`
  - [ ] **Ryan:** decide on storing picture dimensions at capture (additive `links` columns + memex-scraper; makes every picture's box exact from the first frame) (`docs/library-grid-performance.md` → Next). Paging past Supabase's 1,000-row cap is done (2026-11-19)
- [x] **Safety rails** ✓ 2026-11-01 — `scripts/backup-supabase.sh` (first backup in `~/memex-backups/`, restore tested locally, `docs/backups.md`); gitleaks on every push/PR + local command (`SETUP.md`); “Safety rules for agents” in `CLAUDE.md`; signed-out app routes go to sign-in and come back
- [ ] **Hosted MCP on memex-api** (headline) — Grok Bots read and store project context; token auth first (ROADMAP Phase 7a, 7d)
  - [x] **M3-A read tools** ✓ 2026-11-02: `/mcp` on memex-api (Streamable HTTP, stateless, MCP 2026-07-28 + 2025-era clients), agent tokens (`agent_tokens`: scope, expiry, revocation; `scripts/agent-token.mjs` create/list/revoke/revoke-all), per-token rate limit, `mcp_audit_log`, read tools `search` · `get_item` · `get_journal` · `list_spaces` · `space_overview` · `timeline_stats`. Migration applied after backup `~/memex-backups/2026-11-02T005325Z`; memex-api `b45b765b` deployed and smoke-tested (every tool in both protocol eras, revoke and expiry refused at once, rate limit engages, audit rows written). Docs: `docs/mcp.md`, `docs/mcp-auth.md`
  - [ ] **Ryan:** revoke the M3-A smoke-test token `[test] agent-smoke-test-m3` (now one click in Settings → Agent tokens; it also expires 2026-11-09)
  - [x] **M3-B write tools + token UI** ✓ 2026-11-02: `add_jot` · `save_link` · `create_note` · `create_task` · `append_to_note` · `propose_change` for `read_write` tokens (hidden from and refused for `read`), idempotency keys, `get_images`; Inbox proposals (`inbox_proposals`) with approve/reject in the Journal's Inbox; “via <client>” on agent writes; Settings → Agent tokens (create via memex-api `POST /agent-tokens`, shown once; revoke; revoke all). Migration `20261103120000` after backup `~/memex-backups/2026-11-02T012529Z`; memex-api `aa9e9443`, web `3edee69d`; production smoke test passed (`api/scripts/mcp-write-smoke.mjs`). Docs: `docs/mcp.md`
  - [ ] **Ryan:** create your real token in Settings → Agent tokens (Read & write) and connect your Grok Bot (`docs/mcp.md` §2 quick start). Then tidy the smoke tests' `[test]` leftovers: the pending proposal in the Inbox (approve or reject; it only renames a `[test]` task), the `[test] m3b smoke …` jot, note (filed in your memex space), task and link, and the `[test] agent-smoke-test-m3b` token (Settings → Agent tokens → Revoke; it expires 2026-11-08 anyway)
  - [ ] **M3-C** (only if a connector needs it): OAuth for grok.com / claude.ai connectors, designed in `docs/mcp-auth.md`
- [x] **Journal-first web for desktop** ✓ 2026-11-01 — Phase 1 desktop done (~~space board~~ ✓ 2026-11-01 (M5-C, `docs/space-page.md`), ~~Library views~~ ✓ 2026-11-02, ~~drag to space~~ ✓, ~~Tasks view~~ ✓ 2026-11-01 (M5-B, `docs/tasks-view.md`), ~~decision 17B + Journal polish~~ ✓ 2026-11-01 (M5-D, `docs/journal-17b.md`))
  - [ ] **Ryan:** run the signed-in checklist in `docs/journal-17b.md` and confirm the eight design choices listed there
  - [ ] **Ryan:** run the signed-in checklist in `docs/space-page.md` and confirm the eight design choices listed there
  - [ ] **Ryan:** run the signed-in checklist in `docs/tasks-view.md` and confirm the design choices listed there
- [ ] **Live capture** — extension + memex-api deployed and verified on the real sites (Phase 3; memex-api first deploy ✓ 2026-11-01, `docs/extension-setup.md`)
- [x] **Walk-away export** ✓ 2026-11-01 — `scripts/export-vault.mjs` writes everything (images included) to `~/memex-vault/` as an Obsidian-ready vault; format + fixture in `docs/vault-format.md` / `docs/vault-fixture/`; nightly at 03:30 via launchd (`scripts/install-export-agent.sh`, log `~/Library/Logs/memex-export.log`). Next: a parser + round-trip test in `packages/core` (Phase 2)
- [x] **`packages/core` + first tests** ✓ 2026-11-01 — npm workspace, shared logic and tokens in `@memex/core`, the `Repository` interface with a Supabase adapter (no supabase-js imports left in `src/`), 185 Vitest tests, CI (typecheck, lint, test, build)
- [ ] **React Native (Expo) app on TestFlight** (Phase 6, on `packages/core`; talks to Supabase through `@memex/core/supabase` with SecureStore session storage, decision 20)
  - [x] Shell ✓ 2026-11-01 (M6-A): `apps/mobile` on Expo SDK 58: tabs (Journal, Library, Spaces, Inbox), sign-in (email + GitHub PKCE), read-only Journal feed with pull to refresh, light/dark, CI job. Run/architecture/screenshots: `docs/mobile.md`
  - [x] Journal composer, interactions, link detail, Library ✓ 2026-11-01 (M6-B): composer on core's syntax (jot, link, `[]` task, `@Space`, note button) with optimistic saves, the @ picker and the filer's suggestion; tick, delete with Undo, filing chips, long-press menu; link detail (open in Safari, spaces, share, delete); Library masonry with source chips, search, infinite scroll. Links save through core's capture service (`captured_by: 'app'`). Jest + RNTL component tests. `docs/mobile.md`
  - [x] Spaces, Inbox, Tasks, notes ✓ 2026-11-01 (M6-C): Spaces tab (counts, newest entries) and a space's board (pinned sites, scoped Journal, composer files there); Inbox with agents' proposals (approve / reject via core) and filing suggestions (File / Not now, with Undo; badge counts both); Tasks screen from the Journal header (by space or due date, filter, add, tick with Undo, due dates with the system calendar, Done); note view with plain-markdown editing. `docs/mobile.md`
  - [x] Share extension + offline saves ✓ 2026-11-01 (M6-D): iOS share extension “Save to memex” (expo-share-intent 9, App Group `group.com.joyfulsystems.memex`) opens the app's share sheet (preview, note with `@Space`, recent-first space chips; links saved with `captured_by: 'share'`; signed out it keeps the item through sign-in); saves that can't reach Supabase wait in core's outbox on the phone, show as pending in the Journal (Retry, Discard with Undo) and send at launch, on foreground, when the connection returns and after backoff, never twice. Inter italics load. `docs/mobile.md`
  - [ ] Next (M6): TestFlight (needs Ryan's Apple accounts; checklist in `docs/mobile.md`, now with the share extension's App ID and App Group)
  - [x] `https://` URLs on TLDs outside core's allowlist (e.g. `are.na`) save as links ✓ 2026-11-01 (Ryan's call): any lone input with an explicit `http://` or `https://` is a link on web and phone (`normalizeUrlInput`); bare `word.word` text still needs an allowlisted TLD
  - [ ] Ryan: add `memex://auth/callback` to Supabase Auth → Redirect URLs, and work through the TestFlight checklist in `docs/mobile.md` (Apple Developer Program, App Store Connect record + bundle id, API key, Expo account)
- [ ] **Portfolio-ready screens** — v1 screens will appear on Ryan's public portfolio; plan demo data so screenshots don't show real jots

## 🔑 Your action items (need your credentials / accounts — code is ready and waiting)

These unlock everything built this session. Roughly 10 minutes total, in order:

- [x] **Apply the Notes to Self + per-space super favorite migrations** — applied (the Journal loads real jots, seen 2026-10-15)
- [x] **Migrate legacy Notes to Self** — 322 messages migrated into Home ✓ 2026-09-07 (`node --env-file=.env.migrate scripts/migrate-self-messages.mjs --email …`; `.env.migrate` holds the keys, gitignored — keep it for the notes migration, delete after)
- [x] **Migrate legacy notes** — 85 notes migrated into the root, no space association by decision ✓ 2026-09-07 (`scripts/migrate-notes.mjs`; legacy collections ignored). `.env.migrate` can be deleted now unless more legacy data is coming.
- [x] **Apply the token migration** — `supabase db push` ✓ 2026-09-06
- [ ] **Deploy the scraper** — `cd scraper && npx wrangler login && npm run deploy`
  - [ ] Add your production app origin to `ALLOWED_ORIGINS` in `scraper/wrangler.jsonc` first
  - [ ] Set `VITE_SCRAPER_URL` in `.env` (a commented line is already there) and in your production host's env
  - [ ] Re-test a Pinterest pin through the *deployed* worker (worked locally; datacenter IPs can differ — fallback plan is in `scraper/README.md`)
- [ ] **Browser extension v0.3 setup** — server side done ✓ 2026-11-01 (capture provenance migration applied, memex-api `151d132d` deployed and smoke-tested: dedupe across X / Pinterest / YouTube URL shapes). Left for you, in `docs/extension-setup.md`: create an access token (and revoke `agent-smoke-test` and `[test] agent-smoke-test-m2`), `cd extension && npm install && npm run build`, load or ↻ reload `extension/.output/chrome-mv3`, paste the token, Test connection, run the §4 checks (now incl. YouTube likes, the ✓ and Add to a space). Delete the `[test]` links listed there when done
- [x] **Scraper fix** ✓ 2026-11-02 — memex-api couldn't reach memex-scraper (Cloudflare error 1042 on Worker → workers.dev fetches), so API/extension captures since 2026-11-01 went unscraped; now a service binding (memex-api `bc7e29f2`). Only agent `[test]` links were affected; repaired with `backfill-metadata.mjs --since 2026-11-01 --via-api --apply`. Web-app saves were never affected
- [ ] **Backfill old links — needs your OK** — dry run 2026-11-01: of 410 links, 85 miss a title, description or image; 82 checked (3 X posts skipped, the scraper can't see X), **4 would change** (2 titles, 3 descriptions, 3 images), 50 nothing new, 28 blocked by their sites (403 / Cloudflare challenge). Report: `~/memex-backups/backfill-metadata-2026-11-01T2359-dry-run.json`. To apply: back up, then `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… SCRAPER_URL=… node scripts/backfill-metadata.mjs --apply` (dry run is now the default)
- [ ] **Rotate the GitHub OAuth secret** — `.env` has `VITE_GITHUB_CLIENT_SECRET` in it; `VITE_`-prefixed vars are bundled into the client, so treat it as exposed. Rotate it in GitHub and keep the secret out of frontend env. *2026-11-01: `.env` no longer has the variable and the gitleaks history scan is clean, but any build made while it was set shipped it, so rotation still stands unless it's already done*
- [ ] **Walk-away drill** — open `~/memex-vault` in Obsidian once (File → Open folder as vault) and spot-check; after pulling changes to the export scripts, re-run `scripts/install-export-agent.sh install`
- [ ] **Back up regularly** — `scripts/backup-supabase.sh` (needs Docker Desktop running; 2026-11-01 run took ~1 min, 2.1 MB). Always before `supabase db push`. Consider a weekly reminder or launchd job
- [ ] **Migration history doesn't replay from scratch** — found 2026-11-01: a fresh local `supabase start` stops at `20260204134500_add_tags_and_profiles.sql`, so a local stack can't be built from `supabase/migrations/` alone (production is fine; restoring a backup's `schema.sql` works). Decide whether to squash into a baseline migration

## ✅ Verify after setup

- [x] Save a new link in the app → real title/description + preview image ✓ verified locally 2026-09-06, **including a Pinterest pin** (re-verify once against the deployed worker)
- [ ] Extension on real sites (⌘⇧S, X bookmark, Pinterest save, offline queue) — checklist in `docs/browser-extension-plan.md` → “Verify on the real sites"
- [ ] Dev server boots clean (the QueryClient crash is fixed; confirm no console errors)

## ☁️ Cloudflare migration (config done — run these in order)

- [x] Scraper deployed (`memex-scraper.joyfulsystems.workers.dev`) ✓
- [x] `.env.production` filled with deployed scraper URL ✓
- [x] App live at `https://memex.joyfulsystems.workers.dev` ✓
- [x] Scraper `ALLOWED_ORIGINS` includes production origin ✓
- [x] Verified live: scraper working on the deployed domain ✓ 2026-09-07
- [x] DigitalOcean app deleted ✓ 2026-09-07
- [ ] **Custom domain (Namecheap)**: add domain to Cloudflare (free plan) → switch nameservers at Namecheap → attach custom domain to the memex worker → update Supabase auth URLs + scraper `ALLOWED_ORIGINS` for the new origin → redeploy scraper

## 🎨 UX redesign (decided 2026-10-15 via `/mocks`, built same day)

- [x] **Stream** — masonry (1A) ⇄ reading list (1C) toggle; `?view=list`, remembered per browser. Tasks are a checklist band (grid) or inline rows (list), time-grouped in list view
- [x] **Link preview cards** — 7C image-first with frosted caption on hover; Settings → “Link cards” picks Hover (7C), Overlay (7A), or Inset (7E). Default lives in `src/utils/linkCaptions.ts`
- [x] **Pinned sites** — 2C labelled launcher row under the page heading; footer bar removed, settings at the sidebar foot (phones: wordmark → drawer)
- [x] **Link details** — 3C expand in place (`?link=`), neighbours animate via `MasonryLayout`. *Evaluate the feel; fallback is 3A side panel*
- [x] **Search & capture** — 4A command palette (`CommandBar`): ⌘↵ note, ⇧⌘↵ task, Add link for URLs, cross-type results, “/” to focus
- [x] **Note editor** — 5A document column, large title, metadata line, “Saved” as text, ··· menu
- [x] **Spaces** — 6A colour dot (swatch palette, creation order) + space heading with count and Edit space
- [x] **Undo** — deletes hide immediately and commit after 6s unless undone (no confirm dialogs)
- [ ] **Per-space description** — needs a `profiles.description` column (migration). The colour picker shipped 2026-11-17 (`profiles.color`)
- [ ] **“Why I saved this” note on links** — needs a `links.note` column (migration)
- [x] **Retire** `LinkDetailsPanel`, `Omnibar`, `TaskGridCard`, the old `.memex-grid` CSS ✓ 2026-10-16 — `/mocks` still to go once the new surfaces settle
- [x] **Notes to Self → Journal** (10B: continuous jot list by day with each day's activity folded; jot → note/task; 9A labelled header button, shortcut J) ✓ 2026-10-15; replaced the short-lived 8D Today column; `NotesToSelfPanel` / `TodayPanel` removed
- [ ] **Round 4 mocks** — mobile layout, tags (ship or remove), swatch presence

## 🔨 Next build tasks (ask Claude, no credentials needed)

- [x] **Phase 1, slice 1** ✓ 2026-10-25 — Journal home at `/` (11D entries, composer syntax, filing chips + one-press suggestions + “File to…”, Inbox per 12B), Library at `/library`, `/home` redirects, Joyful Utility depth pass. Try it: jot, paste a link, `[] ` a task, `@Space` to file, accept a suggestion
- [x] **15A Library views** ✓ 2026-11-02 — tabs (Everything · Unfiled · From X/Pinterest/YouTube · your views · Save view), Source/Space/Sort menus, Table view; `saved_views` migration applied after backup `~/memex-backups/2026-11-02T000351Z`; spec + choices to confirm in `docs/library-views.md`. **Ryan to check signed in**: save a view, reopen it, try the Table (sort, ⌘/Shift-click, X/Delete keys, Undo)
- [ ] **Phase 1, next** — ~~14B space board~~ ✓ 2026-11-01, 16A phone tab bar (Journal · Library · Spaces · Inbox). ~~Drag an entry onto a sidebar space~~ and ~~a real Tasks view~~ ✓ 2026-11-01
- [ ] **Tasks follow-ups** (if wanted): due dates in the composer syntax (e.g. `[] call Dana ^fri`), reorder by drag inside a group, task detail/notes, a `completed_at` column (Done uses `updated_at` today)
- [ ] **Journal polish**: ~~edit a jot in place~~, ~~move a jot between scopes~~, ~~jots in the command palette~~ ✓ 2026-11-01 (M5-D, `docs/journal-17b.md`); still open: markdown-lite in jots
- [x] **JOYFUL pass** ✓ 2026-09-08: color model (hue-keyed neutrals, paper-first canvas, tint pairs), Geist Mono for data, press travel, canvas grain, capture pop-in — listen/look test in both themes; next candidates: a hue per space, haptics on mobile
- [ ] **Stream refinements** (layout refactor landed 2026-09-07): ~~visual pass on note/task cards vs. the link card~~ ✓ 2026-10-16 (one card surface, shared selection check, note cards show last-edited, keyboard-selectable task rows); ~~space rename/delete from the sidebar~~ ✓ 2026-09-08; empty-space onboarding copy; keyboard nav across cards
- [x] **Remove list-view leftovers** ✓ 2026-10-16 — components deleted, styleguide shows the live stream cards
- [x] **Prune dead CSS** ✓ 2026-10-16 — `index.css` 8.6k → 4.6k lines; computed styles identical across 12 app states
- [x] **Surface audit** ✓ 2026-10-16 — one ghost icon button, Journal toggle on the shared secondary button, outline colours, complete type roles, note-editor CSS ownership
- [x] **Multi-select polish** ✓ 2026-10-16 — selection bar (count, Add to space, Delete + Undo), ⌘/Ctrl-click, Shift range, ⌘A, Esc; selection survives filters; calmer grid; sidebar spaces keep their dots
- [ ] **Multi-select follow-ups** — long-press to start selecting on touch; bulk "Remove from this space" and "Mark done" if wanted
- [ ] **Surface audit leftovers** — `memex-pin-toggle` / `memex-space-chip` keep their own toggle treatment (coherent, option-badge tint for pinned); `index.css` still holds live structure under legacy `bookmark-*` names (rename with the profiles → spaces pass)
- [x] **Deep-link check** — the extension opens saved links at `/home?link=<id>`; the API doesn't hardcode routes ✓ 2026-10-18

- [x] **Browser extension v0.2** ✓ 2026-10-18 — WXT rewrite, automatic X-bookmark + Pinterest-save capture, context menus, offline queue, server-side dedupe, `links.source`
- [x] **Capture provenance (M2)** ✓ 2026-11-01 — `source` / `source_id` / `lists` / `captured_by` / `captured_client` / `url_key` on links (additive), dedupe on (user, source, source id) with a normalized-URL fallback, capture rules in `@memex/core/capture` for the MCP write tools, memex-api on one user-scoping helper with id validation + rate limit, extension v0.3.0 (YouTube likes, ✓, space picker)
- [ ] **Browser extension next steps** — tracked in `docs/browser-extension-plan.md` (post-capture tags, selection → note, a “from X” filter in the Library, app-side dedupe, store listing)
- [x] Sound design pass in the app (confirm/dismiss/error/move/toggle via `src/utils/sound.ts`, mute in Settings) ✓ 2026-09-08 — listen-test the mix; the palette is retunable in one map
- [ ] Image proxy route on the scraper worker if preview hotlinking breaks for some domains
- [ ] Per-device token names/revocation polish (Settings modal exists; lean per-device early)

## 🗺 Standing roadmap — now lives in `ROADMAP.md` (2026-10-24)

Phases there: 1 Journal-first web → 2 `packages/core` seam + vault export → 3 extension (parallel) → 4 vault backend (leave Supabase) → 5 Tauri desktop (re-sync + mirror) → 6 React Native app → 7 agents (MCP). *2026-11-01: split into releases. v1 = 1 (desktop), 2, 3, 6 (TestFlight), 7a–7d; v2 = 4, 5, offline sync, 7e embeddings.* Older items, re-homed:

- [ ] Profiles → spaces rename: **UI copy only**. Skip the DB rename; the tables go away in Phase 4 and the vault uses `spaces/` from the start
- [ ] Attach-to-space modals → replaced by filing in the Journal + Inbox (Phase 1); retire legacy project views
- [x] Cross-primitive search — inherent to the stream / Library
- [ ] Supabase exit → `ROADMAP.md` Phase 4 (local-first event log + markdown vault in R2, not D1/Neon tables) — **v2** (2026-11-01)
- [ ] Encryption → Later; mobile polish → the PWA bridges until the Expo app (Phase 6, v1 on TestFlight). PWA hardening landed 2026-09-19: re-add to home screen to pick up the new manifest/meta; test bottom bar, safe areas, and input zoom on device
- [x] Testing setup → Vitest with `packages/core` ✓ 2026-11-01 (`npm test`, CI); Playwright later

## 📌 Parking lot / open questions

- [x] Hosting move DigitalOcean → Cloudflare — config in place (root `wrangler.jsonc`, `npm run deploy`); see ☁️ checklist above
- [ ] Extension distribution: stay load-unpacked or publish to Chrome Web Store?
- [ ] Old canvas swatch IDs (blush, lilac…) silently fall back to grey — fine, or add a migration toast?
