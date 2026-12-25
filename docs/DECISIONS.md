# Decisions

Product and architecture decisions, newest first, with why and what followed. Short entries; the detail lives in the linked docs. Decisions 1–20 from the first roadmap (2026-10-24 to 2026-11-01) are a table in [`ROADMAP.md`](../ROADMAP.md) §8 and aren't repeated here except where they still steer.

**Dates.** Commit dates are local time (US Central); docs written the same evening often carry the next day's UTC date. Where they differ, both are given. **Status** is *decided* (the owner chose it), *default* (an agent chose it and the owner can reverse it) or *shipped* (in production).

**Adding one:** date, decision, why, consequences, links. Add a new entry rather than editing an old one; when one is reversed, add the new decision and mark the old one *superseded by* it.

---

## 2026-12-24 · A plain Go backend, Phase 3 prepared

*Default* (an agent built it on `feat/go-backend-phase3`; not merged, nothing on Render). A web build can run on memexd with `VITE_API_BACKEND=go` and `VITE_GO_API_URL`; unset, it is Supabase as before. `render.yaml`, the image and `backend/scripts/staging-smoke.sh` are ready for a staging service.

- **A wrong setting stops the app** rather than falling back to Supabase: a build meant for staging must never write to production by accident. For the same reason such a build sends memex-api's calls to memexd, and `npm run deploy` refuses it.
- **Sign-in stays Supabase's**, and its token is read for every request, never kept.
- **The database is made ready by hand** (goose, then `cmd/rivermigrate`), never by a deploy.

*Choices the owner can reverse:* staging runs from the branch `feat/go-backend-phase3` until it is merged; the smoke test's write is off unless asked for; the recommended staging database is a Supabase project of its own (which one is the owner's to pick). [`backend/README.md`](../backend/README.md) → Staging on Render.

## 2026-12-24 · A plain Go backend, Phase 2

*Default* (an agent built it on `feat/go-backend-phase2`, from Phase 1; not merged or deployed). memexd now writes too: every `Repository` write on `/v1`, each in one read-write `auth.UserTx` under RLS with the `$user_id` guard extended to writes, and `createHttpRepository` complete (`createSupabaseRepository` stays the default). It also serves memex-api's routes at the same paths with the same answers (`/api/*`, `/agent-tokens`, `/deck-shares`, `/share/decks/<token>`) and `/mcp` with its 13 tools, scopes, audit rows and write keys. *Why these shapes:*

- **Two ways into the database.** Where the Worker used the service key because no policy lets a user act (a token looked up by its hash before the user is known, `last_used_at`, `mcp_audit_log`, `agent_write_keys`, an agent's `inbox_proposals`), memexd switches to `service_role` in `auth.ServiceTx` for that statement only; those queries still carry `$user_id`, and the hash lookups are the guard's only named exceptions.
- **River for the page read**, in its own schema, created only by `cmd/rivermigrate` (never on start), strictly additive; each job is scoped to one user's rows.
- **Ports checked against the TypeScript, not rewritten.** The capture rules, the agent tools and the deck rules are ported to Go and replayed against golden vectors the real TypeScript writes (`UPDATE_GO_VECTORS=1`), and `backend/scripts/worker_parity.sh` runs the Worker and memexd side by side on the same data.

*Choices the owner can reverse:* rate limits per instance and in memory; the session for `/agent-tokens` and `/deck-shares` checked locally (an auth outage is a 401, not a 502); River retries a scraper that didn't answer before writing `failed`; creating an API token doesn't return `token_hash` (the adapter adds it back); `setTags` and adding links to a deck are atomic and a reorder is one transaction; `revoked_at` and `decided_at` take the server's clock; a PATCH with an unknown key is 400; agent reads skip rows without `created_at`. The live comparison found two bugs in the Worker, left alone (`TODO.md`). [`backend/README.md`](../backend/README.md).

## 2026-12-24 · A plain Go backend, Phase 0 and Phase 1

*Decided* (the owner chose plain Go: stdlib `net/http`, `pgx/v5`, `sqlc`, `goose`, hosted on Render, built-in Go sessions with closed sign-up later, Supabase Postgres kept through Phase 5). Built on `feat/go-backend-phase1`, not merged or deployed. Phase 0: `backend/db/migrations/0001_baseline.sql`, production's true schema from a read-only dump, replayed from scratch and diffed clean against it. Phase 1: memexd's read-side `/v1` API, every query filtered by `$user_id` (a test enforces it) with RLS as a backstop through `SET LOCAL`, and `createHttpRepository` (`@memex/core/http`), reads only, checked equal to the Supabase adapter by a parity test. Nothing uses it yet; `createSupabaseRepository` stays the default. *Default* choices the owner can reverse: the policies keep calling `auth.uid()` (a shim on plain Postgres) instead of being rewritten; a missing space, tag or project by id is `null`, as the interface says, where Supabase's adapter throws. [`backend/README.md`](../backend/README.md).

## 2026-12-24 · The staging tray docks and narrows the grid

*Decided* (the owner, after trying the first build: “when we add something to the stage, and the stage goes from closed to open, it should shrink the grid like the old deck builder instead of overlaying it”). On a computer the open tray takes a right margin of its width from Everything's cards and a deck's page, so the grid lays out fewer columns beside it; the card at the top of the screen keeps its place across the change. Collapsed to its pill, or while a drag only shows the drop zone, it takes no room. Supersedes the “floats over the cards” default below. On a phone the chip row's Save as deck is a 44 px icon key, so the row fits at 375–430 px. [`staging-tray.md`](staging-tray.md).

## 2026-12-23 · One staging tray; Pinned and To-Read are decks

*Decided* (the owner's brief for this milestone; `feat/staging-tray-decks`, not merged; the migration is in production). The details that weren't specified are *default*, listed in [`staging-tray.md`](staging-tray.md) → Choices the owner can reverse.

- **Decks are the only way to keep a set.** The pinned links became a hand-picked deck named Pinned, in pin order; a To-Read deck is made only when links are on the list (there were none, so none was made). Migration `20261223120000_pins_and_to_read_to_decks.sql`: additive, idempotent (a marker in `decks.layout`, `ON CONFLICT DO NOTHING`), and it changes no link row. `links.is_super_favorite`, `pin_position`, `to_read_at` and `read_at` stay, read by the vault export and the MCP; dropping them needs the owner's OK.
- **The top bar is ultra-clean:** the wordmark, Go to (⌘K), the light/dark key and the account. No Everything · To-Read pair (`/to-read`, `/read`, `?show=read` land on Everything) and no Pinned button. No pin or To-Read control on a card, the open card, ⌘K or the keys.
- **One staging tray** replaces the selection bar, the Deck Builder and the drop tray: staged = selected, so every way of picking cards (X, ⌘/Ctrl-click, Shift-click, ⌘A, a card's +, the open card's Stage, a drag to the right edge) fills one list, and the tray does the rest (Save as new deck, Add to existing deck…, Open N, Copy, Delete… with a confirm). It floats over the cards (no layout shift), lasts the tab's session, and is a pill and a bottom sheet on a phone.
- **Why:** three surfaces did overlapping jobs (the bar for a selection, the builder for one deck, the tray for a drag), each with its own rules about which was open. One cart is easier to learn and to keep fast at 20,000 cards.
- **Consequences:** `DropTray`, `DeckBuilderPanel`, `SelectionBar`, `ToReadView`, `PinnedButton`, `PinLauncher`, `useToRead` are gone; `scripts/check-pins.mjs` and `check-deck-building.mjs` with them. ⌥1–9 no longer opens a pinned site. [`staging-tray.md`](staging-tray.md); [`to-read.md`](to-read.md) and [`pinned-sites.md`](pinned-sites.md) are history now.

## 2026-12-23 · Light or dark from the top bar

*Decided* (the owner: “please put a light/dark mode toggle button directly in the header”; `feat/dithered-gradient`, not merged). A square, icon-only key between Pinned and the account button: a moon in light, a sun in dark, named for what pressing it does (“Switch to dark mode”, “Switch to light mode”), the avatar's size and Pinned's paper, hairline, corner and focus ring. The nav stays Everything · To-Read. *Default:* Settings → Dark mode stays, as the place people already look; the two used to keep their own copies of the state, so `useDarkMode` now reads one store (`utils/theme.ts`, the `data-theme` attribute on `<html>` as the truth, localStorage `darkMode` as the memory, which index.html reads before the first frame), and another tab follows a change. One quirk goes with it: opening Settings with nothing saved no longer switches a dark-system device to dark; the page stays as it loaded (light), as it always loaded.

## 2026-12-23 · The fluid light moves slower

*Default* (the owner asked: “can we slow it down a little bit”; `feat/dithered-gradient`, not merged). The currents and the pools' wander run at about 0.62× their old speed, so at rest the light drifts about a thirtieth of a screen a second instead of a twentieth. Scrolling still stirs it, but the currents turn at most 2.3 times their resting pace instead of 3.4 (`CHURN` 2.4 → 1.3), and the settle is unhurried: the spring is ω = 3.5/s instead of 4 (a fling coasts in over about 1.7 s), and the stir coasts back over about four seconds instead of three. Colours, contrast and layout are unchanged. *Why:* calmer and more meditative, still clearly alive. Every number is in `src/utils/fluid.ts` (`WARPS`, `POOLS`, `CHURN`, `step`).

## 2026-12-23 · Light is white and blue; dark's signal is visited-link purple

The owner: “Can we remove the yellow and just make it white and blue? And the dark mode can swap all instances of blue in the app to purple (like the ‘already visited link’ purple)” (*decided*); the exact values are *default*. On `feat/dithered-gradient`, not merged or deployed; no migration. [`design/hypergarden/README.md`](../design/hypergarden/README.md) → Colour and Canvas.

- **Light's canvas is royal blue and clean white currents only**; the amber is gone. The light theme's signal stays royal blue.
- **Dark's signal is visited-link purple**: the classic `#551a8b` / `#681da8` lifted for a dark ground, a `#8a2bd6` fill (white on it 6.2:1) and `#c88aff` for words, lines and the wordmark (7.6:1 on the ground, 5.4:1 at the canvas' strongest). Done in the dark values of the `--sc-blue-*` tokens, which keep their names, so every rule that wears the signal follows; the favicon's dark variant, the toast's action and the dark canvas (violet over plum) changed with it. A visited link becomes a quieter lilac, `#bf9fd9`, so it still differs.
- **Judgement calls:** colours people chose for their own decks (some blue or cyan) are content, not the signal, and stay; the dark neutrals keep their faint cool cast (chroma under 0.02), which reads as grey; semantic colours (ok, warning, error, today) are unchanged. A computed-style sweep of dark mode in every view, menu, popover, focus, selection and rail state finds no other blue.

## 2026-12-23 · The canvas is smooth fluid light: the dither is gone

The owner, after trying the flowing dithered print: “still not loving it … can we focus more on the fluid aspect and remove the dither maybe?” (*decided*); how is *default*. On `feat/dithered-gradient`, not merged or deployed; no migration. The design: [`design/hypergarden/README.md`](../design/hypergarden/README.md) → Canvas. Supersedes the screen in the two entries below; the field, its reactions and its fallbacks carry on.

- **No screen, no cells.** The shader shades the light continuously on a half-resolution canvas the browser scales up bilinearly (`image-rendering: auto`); a ±1/255 triangular noise only stops 8-bit banding. *Why:* the owner wants the fluid, and the dither read as texture over it.
- **Rich fluid motion.** Four layers of sine currents fold the field (each bending one axis by the other), turning a whole number of times a screen down the page so it still repeats with no seam; at rest the light visibly drifts and swirls. *Why:* a smooth gradient that barely moves reads as static.
- **Stronger reactions.** Scrolling drags the field at about a third of the page's speed, shears the middle ahead of the edges, stretches it and churns the currents up to three and a half times faster, then coasts back; the pointer leaves a wake; the rail and view or layout switches send a soft wave down the page. Still spring-damped, a leap capped, listeners passive.
- **Contrast is held at the light's strongest over any mix of the two colours** (the second ink 4.58:1 light, 5.86:1 dark; the wordmark 4.95:1 and 4.87:1); the second colour gives way under the blue so the two never muddy.
- Choices the owner can reverse: `design/hypergarden/README.md` → Choices the owner can reverse.

## 2026-12-23 · The canvas flows and answers scrolling

The owner, after seeing the still dithered print: “I really want something more fluid and dynamic and alive … I can barely even perceive the new gradient. Make it feel fluid and have it respond to actions in the app like scrolling” (*decided*); how is *default*. On `feat/dithered-gradient`, not merged or deployed; no migration. The design: [`design/hypergarden/README.md`](../design/hypergarden/README.md) → Canvas.

- **A WebGL shader draws it every frame**, replacing three pre-drawn canvases that faded. *Why:* a fluid field can't be pre-drawn, and the shader on a canvas of one pixel per cell costs the main thread only a few uniforms a frame. Without WebGL the same field is a still print drawn on the CPU.
- **Bigger cells, stronger inks.** A cell is about 2 CSS pixels (it was 1), with two tones per ink, and a warm amber in light and a midnight indigo in dark beside the blue. *Why:* the owner could barely see it. Contrast is still held at the worst fully inked cell.
- **Scrolling moves it, damped.** The field travels with the page at a quarter of its speed, stretches and swells, then settles; the rail and view switches pulse it; the pointer leans it slowly. Critically damped springs, a cap on any one leap, and passive listeners only. *Why:* alive, never twitchy, and never in the way of scrolling.
- **Moving a dithered field is fine when the screen doesn't move.** The Bayer screen stays fixed to the cells and only the field under it flows, so it reads as ink moving rather than the pixel shimmer the 2026-12-20 entry avoided. Supersedes “It breathes by fading, not drifting” there.
- Reduced motion: one still frame. Hidden tab: paused. More contrast or forced colours: plain paper.
- Choices the owner can reverse: `design/hypergarden/README.md` → Choices the owner can reverse.

## 2026-12-20 · The canvas is dithered light, not a dot grid over a gradient

The owner asked for it (“can we try a gradient with a dither effect instead?”, *decided* as a try); the details are *default*. A prototype on `feat/dithered-gradient`, not merged or deployed; no migration. The design: [`design/hypergarden/README.md`](../design/hypergarden/README.md) → Canvas.

- **The dot grid and the smooth gradients are gone.** Pools of royal blue are printed through an ordered 8×8 Bayer screen: each pixel inked or bare. *Why:* a fixed dot grid over a soft gradient is two textures that don't know about each other; dithering makes the texture *be* the gradient, as it is on e-ink.
- **Bayer, not blue noise.** Both were tried on the real page; blue noise read as static.
- **Drawn once, on canvases, not in CSS.** CSS can't compare a gradient with a screen without a filter or a blend mode over the whole page, which would cost every frame.
- **It breathes by fading, not drifting** (24 and 31s; it was 12 to 19s). *Why:* moving a dithered layer by part of a pixel makes it shimmer. Supersedes how item 4 of 2026-12-17 (the owner's review) is done, not that it breathes.
- Choices the owner can reverse: `design/hypergarden/README.md` → Choices the owner can reverse.

## 2026-12-20 · Cards keep their column; the loading placeholder has the grid's columns

The owner reported cards rearranging while scrolling a 20,000-card list, and a 3-column placeholder before a 4-column grid (*decided*: fix both); how is *default*. Built on `feat/masonry-stability`, not merged or deployed; no migration.

- **A card keeps its column once the reader reaches it.** Shortest-column placement re-dealt every card after any card whose height settled, so cards on screen jumped across columns (899 hops in three seconds of scrolling up after a leap on 20,046 cards). Every card up to the end of the render window is now pinned to its column before it first paints; a later height change moves only the cards under it in that column. *Why:* a card the eye has found must not move sideways.
- **Per-column anchoring, eased back on the way up.** A change above the screen goes into that column's offset so the cards on screen hold still; the offsets shrink in proportion as the reader scrolls up and are 0 when the top shows (a pixel or so a frame against the page's 100). It replaced moving the scroll offset by the first card's change, which held one column and shoved the others. *Why:* with pinned columns, columns change independently; one scroll offset can't hold them all.
- **Measured heights in IndexedDB**, per density and width: `sessionStorage` silently stopped saving past a few thousand cards.
- **The placeholder uses the grid's own geometry**: an element with the grid's classes in its place, the same hook and formula (`useGridGeometry` → `masonryGeometry`) and the same minimum column (core `gridMinColumn`). It was a fixed 3-column CSS grid. *Why:* the same number of columns, as wide, at every width, density and with the Deck Builder open.
- 60fps and 0 dropped frames at 20,046 cards unchanged. Checked by `scripts/check-masonry-stability.mjs` and unit tests (`src/utils/masonry.test.ts`, `gridSkeleton.test.ts`). Choices the owner can reverse: [`library-grid-performance.md`](library-grid-performance.md) → Choices Ryan can reverse.

## 2026-12-20 · Three timestamps on a link; X bookmarks dated by their post

The owner chose the model and the fallback (*decided*); the details are *default*. Built on `feat/scale-20k`, not merged or deployed. *Shipped to the database:* with the owner's go-ahead, the migration (`20261220120000_add_three_timestamps.sql`, additive) and the backfill were applied to production on 2026-12-20 at about 1:30 PM ET (18:30 UTC), backed up before and after; the numbers are under The backfill below. memex-api isn't redeployed yet. Detail: [`docs/extension-sync.md`](extension-sync.md) → Dates.

- **Why.** X's `sortIndex` is not a bookmark time. It is an opaque, monotonic ordering key that lags real time, so the 2026-12-18 sync dated bookmarks made in December 2026 as 2024 (2,303 of them), and the rest, where it couldn't be decoded, at the sync's own time (13,991 on 2026-12-18 and 19). X exposes no bookmark time at all.
- **Three new nullable columns on `links`**, `created_at` unchanged as the one date the interface uses: `posted_at` (when the thing was published; an X post's Snowflake id), `platform_saved_at` (when you saved it on its platform, only when the platform gives a real time: Pinterest yes, X never), `hg_saved_at` (when the row entered HyperGarden: the database's time on insert, never changed once set, by trigger).
- **What a synced link is filed under:** `created_at = platform_saved_at ?? posted_at ?? sync time` (the owner: “fall back to posted_at”). A live capture is filed under now (its `posted_at` is still recorded). `sortIndex` and the list's order only set `order_index`.
- **Compatible before the migration:** the web app reads no new column; memex-api writes the two date columns only when it has them and retries without them if the database lacks them. The extension (0.4.7) also sends `savedAt = platformSavedAt ?? postedAt`, so a memex-api that hasn't been redeployed dates new links the same way.
- **The backfill** (`scripts/backfill-three-timestamps.mjs`, one transaction, idempotent, dry run by default). Read-only dry run against production on 2026-12-20, 23,736 links: `hg_saved_at` on all 23,736 (14,622 from `created_at`; 9,114 synced rows whose `created_at` is a platform's date get their sync run's time, 2026-12-18 or 19); `posted_at` on 16,342 X links (none without a Snowflake id); `platform_saved_at` on 5,956 synced Pinterest pins; `created_at → posted_at` on all 16,294 synced X bookmarks (13,991 dated at sync time, 2,303 dated from `sortIndex`: 2,289 in 2024, 14 in 2025); 48 X links saved live keep theirs; 0 non-X links, 0 NULLs, 0 dates out of range, 0 moved later; `updated_at` and `order_index` untouched (the `updated_at` trigger is off for the transaction). X links by year after: 2012 1 · 2017 1 · 2018 1 · 2019 8 · 2020 9 · 2021 6 · 2022 21 · 2023 995 · 2024 3,990 · 2025 5,122 · 2026 6,188. Rehearsed on a local restore of the 2026-12-20 backup: the result matched the dry run exactly and a second run wrote nothing. **Applied** the same day on 23,743 links (7 saved since the preview: 6 synced X bookmarks already filed under their post's time by the extension's compat `savedAt`, and one YouTube like): `hg_saved_at` 23,743 (14,629 from `created_at`, 9,114 from the sync run), `posted_at` 16,348, `platform_saved_at` 5,956, `created_at → posted_at` on the same 16,294 (13,991 + 2,303); a dry run afterwards found nothing to write. `source = 'x'` links by year after: 2012 1 · 2017 1 · 2018 1 · 2019 8 · 2020 9 · 2021 6 · 2022 21 · 2023 995 · 2024 3,990 · 2025 5,118 · 2026 6,158 (the script's X count also takes in 40 x.com status links saved without a source, whose `created_at` it leaves alone).
- **Choices the owner can reverse:** live captures filed under now, not `posted_at`; `updated_at` left at its old date by the backfill (16,294 synced bookmarks keep the sync or `sortIndex` date under Recently updated); `hg_saved_at` from the sync run for platform-dated synced rows (rather than NULL); only synced rows' `created_at` moves; Pinterest `platform_saved_at` only from whole-second dates; synced YouTube likes (866) left as they are.

## 2026-12-20 · A scroll rail for long lists

The owner asked for it (*decided*); the details are *default*. Built on `feat/scale-20k`, not merged or deployed; no migration.

- **A timeline in the scrollbar's place.** On 20,000 cards a native thumb is a few pixels tall and tells you nothing. Past three screens, Everything's grid, a deck's page and To-Read get a rail down the right edge: under a date sort, ticks for years, months, weeks or days at the point where each period's cards start (the layout's own positions, so busy years take more of the rail and empty ones none); under any other sort, and in To-Read, a plain position rail with “n of N”. *Why:* knowing where you are, and getting to 2023, in a list too long to scroll through.
- **Worked out once, read once a frame.** Ticks are computed when the order or layout changes; scrolling does a binary search and a transform. 60fps at 20,046 cards unchanged.
- **Choices the owner can reverse:** listed in [`library-views.md`](library-views.md) → Choices the owner can reverse → Scroll rail.

## 2026-12-19 · The scale migration is in production

*Shipped* (the database only; the web app that uses it is still on `feat/scale-20k`). The owner gave the go-ahead to apply `20261219120000_scale_indexes_and_tombstones.sql` (the entry below, “Scale to 20,000+ links”, said it was not applied). Applied about 11:15 PM ET (04:15 UTC on the 20th), backed up before and after; all 23,733 links intact. Production's current web app ignores the new column and table; the branch's turns on deltas when it is deployed. Detail: [`docs/scale-20k.md`](scale-20k.md) → The migration.

## 2026-12-19 · Seven tweaks to Everything: Newest saved, Decks with No deck, the builder and the filter together, Inbox and Saved hidden

The owner asked for each of these (*decided*); the details are *default*. Built on `feat/scale-20k`, not merged or deployed; no migration.

1. **The Decks filter stays while the Deck Builder is open.** *Supersedes* the either/or rule (2026-12-17, item 1 below). *Why:* building a new deck from the contents of old ones: narrow the grid to an old deck, then click + or drag its cards into the builder.
2. **No drop tray while the builder is open.** A drag that starts while the builder is on screen (its panel, or its tray on a phone) opens no tray of every deck over the page; the builder is the drop target. The builder says it's on screen through the store (`deckBuilderShown`); `dropTrayLinkIds` in `utils/itemDrag.ts` keeps the tray shut. Pinning by drag waits until the builder is closed.
3. **The default sort is Newest saved** (`DEFAULT_SORT` in core `stream/sort.ts`), not Recently updated. A sort someone chose is kept: in the address (`?sort=updated:desc` now that Recently updated isn't the default) and in saved views (they store their sort). An address with no `sort=` now opens newest saved first. The Sort menu and the View panel put Newest saved first.
4. **Leaving To-Read keeps Everything as it was.** The Everything link drops only `show=read` and keeps the words, chips, sort and layout (`searchWithPane` in `src/constants/modules.ts`); it used to be a plain link to `/everything`, which dropped them all. The wordmark is still a plain link home.
5. **The Loose chip is gone; No deck is in the Decks menu.** The facet is now **Decks ▾**: In any deck, No deck, then each deck. No deck is `in:loose` underneath, and its active chip reads “No deck”. `in:loose`, `?in=loose` and deck rules using it are unchanged.
6. **The Saved facet is hidden** for now (`SHOW_SAVED_FACET = false`). `saved:`, the date words and `?saved=` still filter and still show as a chip with its ✕.
7. **The Inbox is hidden** for now (`SHOW_INBOX = false`): no button in the top bar and no entry in ⌘K, and nothing works out its count, so `useInboxSummary` (which reads every link, note, task and jot) no longer runs on every page. `/inbox` still opens the page, and `inbox_proposals` keeps its rows.

- **Choices the owner can reverse:** the facet's name, **Decks** (it was In a deck); the active chip's words, “No deck”; the order In any deck, No deck, then decks; the wordmark still resetting Everything; no Pin by drag while the builder is open; both flags.

## 2026-12-19 · Scale to 20,000+ links

*Default* (an agent's choices, the owner can reverse them); built on `feat/scale-20k`, not merged or deployed. The migration is additive and not applied. Detail and numbers: [`docs/scale-20k.md`](scale-20k.md).

- **The device keeps a copy in IndexedDB**, per account, one row per link, instead of React Query's localStorage blob, which stopped saving at about 3,500 links. A cache, never the truth: any failure reads from the network.
- **Only what changed, after the first time.** A delta reads links whose `changed_at` is since the watermark (less 60 s) and tombstones from a new `link_deletions` table filled by an `AFTER DELETE` trigger. `changed_at` is a new column the server sets on every insert and update; `updated_at` can't serve, because a resync's `savedAt` dates it years back (or minutes ahead). A full read when there is no copy, no tombstone table, the last full read is over 72 hours old, or the merged count disagrees with the server's.
- **A full read is five pages at a time** with an explicit column list (no unused `projects` join).
- **The grid does one relayout a frame** and never `flushSync`; per-card estimates and URL parsing are memoized.
- **Choices the owner can reverse:** the 72-hour full read; signing out forgets the device's copy; five pages at a time; the explicit column list (a new `links` column must be added to it); the 600 ms quiet period before a delta shows the hairline; tombstones are never pruned.

## 2026-12-18 · Extension sync: X bookmarks, Pinterest pins, YouTube likes

Built on `feat/extension-sync`, not merged or deployed; no migration. Spec: [`docs/extension-sync.md`](extension-sync.md).

- **The extension walks, the app asks.** Settings → Sync talks to the extension over `hypergarden-sync-v1` (`window.postMessage`, strict origins, every field checked both ways). The extension reads each list in a background tab in the person's own signed-in browser, paging with the page's own requests at 2.5–4.5 s a page. No platform API, no credentials, no new extension permissions.
- **One batch route, sized for Workers Free.** `POST /api/capture/batch`: at most 25 items, a fixed handful of subrequests (packed candidate reads, one INSERT), no scraper calls or `waitUntil` per item. Cards show the platform's own metadata; `content_status` stays NULL when the platform gave no text.
- **Original saved dates, honestly.** *(The X part is superseded by 2026-12-20 · Three timestamps: `sortIndex` turned out to be an ordering key, not a bookmark time.)* `savedAt` (validated: ISO with a zone, ≤ 5 min in the future, ≥ 2005-01-01) becomes a new link's `created_at` and `updated_at`; an existing link's are never touched. X: the bookmark's time from the entry's `sortIndex` Snowflake, never the post's time, omitted when it can't be a bookmark time. Pinterest: the saved pin's `created_at`, and its board as `board:<name>` in `lists`. YouTube: no date exists, none is invented; likes keep their exact order (`order_index`, and sync-time `created_at` 1 ms apart).
- **Watermark.** Incremental runs stop after 20 already-saved items in a row; Full backfill walks to the end.
- **Choices the owner can reverse:** listed in `docs/extension-sync.md` §7 (`updated_at` follows `savedAt`; boards in `lists`; sync-time dates for likes; the watermark, batch size and pace; the extension's Chrome name is now HyperGarden).

## 2026-12-17 · HyperGarden, the owner's review: no Decks tab, a wordmark, a breathing canvas

The owner reviewed the Hypergarden build (“a really good foundation”) and asked for four changes. Status: *decided* (the owner asked for each; the details are *default*). Supersedes items 2 and the mark in the entry below.

1. **No Decks tab or strip.** The top bar is Everything · To-Read. A deck is seen as context on the grid through the **In a deck** filter; the **Deck Builder** (right on a desktop, a tray on a phone) opens a deck's details through **Details**; a deck's page has **← Everything**. `/decks` redirects to Everything, and an old `?show=decks` is dropped from any address. The builder and the In a deck filter stay either/or (*superseded* 2026-12-19: the Decks filter stays while the builder is open). *Why:* a separate strip duplicated the builder and the filter.
2. **No pictorial mark.** The pixel sprout is gone everywhere. Icons (favicon, PWA icons, apple-touch-icon, OG image) are an **HG** monogram: bold H, regular G, royal blue on e-ink paper.
3. **The wordmark is “HyperGarden”**: Hyper bold, Garden regular, no space, royal blue (`#0135e1` light, `#7d9bff` dark, both 7.1:1). The name is written HyperGarden in titles, the manifest and meta tags.
4. **The canvas breathes**: three soft focal points drift on slow, out-of-step loops (19 to 27s), transform and opacity only, still under reduced motion, faint enough that text on bare canvas stays AA. [`design/hypergarden/README.md`](../design/hypergarden/README.md) → Canvas.

---

## 2026-12-17 · Hypergarden: the rebrand, one layout and To-Read

memex becomes **Hypergarden** (a hyperlink, hypertext garden), in one look grown from the speed-combined lab: royal blue on cool e-ink paper, Inter and Geist Mono, 4/3/2/1 corners, one card edge. The whole design: [`design/hypergarden/README.md`](../design/hypergarden/README.md). Status: *default* (built on `hypergarden/opus-lead`, combined on `design/hypergarden`; not deployed).

1. **The name changes where people read it, nowhere else.** Package names, storage keys, API paths, the domain and `wrangler.jsonc` keep `memex`. The iOS Shortcut keeps its installed name, “Save to memex”.
2. **One layout.** The Decks page is retired: the top bar is Everything · Decks · To-Read, where Decks and To-Read are toggles that show part of Everything (`?show=decks,read`). `/decks` redirects to `/everything?show=decks`; `/decks/:id` stays a deck's page with the strip above it.
3. **To-Read is a part of Everything.** Its storage is the two timestamps in the entry below (`to_read_at`, `read_at`); a first cut that kept it in `links.lists` was replaced before it shipped. No count of what's waiting outside the list (Humane by default).
4. **The e-ink transition.** A hard layout snap, then a ~140ms stepped settle; never an animated size or position. A preview arriving after a save (`data-preview-arrived`, below) uses the same settle.

**Supersedes** “Keep the Memory Cards look” in `AGENTS.md` §2 for this branch: Hypergarden is the look; the label strip, pills and dots still carry a space's or deck's colour, and the no-colour-edge rule stands.

---

## 2026-12-17 · Live preview on save, and To-Read columns

A saved link's preview shows on the card as the page answers, without a reload. To-Read is two timestamps, not a value in `lists`.

**Why.** The card drawn while a save was still `pending` kept its first shape for good: the picture was parked in the favicon slot until the card was created again, which a refresh did. A row left `pending` by the Shortcut or the extension never updated until that same refresh. `links.lists` already means which of the source's lists held the link, and capture merges into it, so it can't also be the reading list or carry an order.

### Default (an agent chose it; the owner can reverse it)

1. **The text box still holds its size** when the words arrive, so that fill doesn't move the grid. **The picture shows the moment it exists**, and the card's height changes in one step. `data-preview-arrived="true"` then runs Hypergarden's e-ink settle (`src/styles/hypergarden/eink.css`: four steps of opacity and contrast, ~140ms), and nothing when `prefers-reduced-motion: reduce`.
2. **Another client's pending row** is re-read every 4 seconds from 3 seconds of age until 2 minutes. A link this visit is filling is not re-read.
3. **To-Read is `to_read_at` and `read_at`**, both nullable. The open list is oldest-first. Marking read keeps `to_read_at`. The migration is additive and was not applied to production. Detail and the hook contract: [`to-read.md`](to-read.md).

---

## 2026-12-13 · Milestone B1: link content

A card says what was saved. A post's words (X) or the start of a page's readable text is fetched once, in the background after the save, kept on the link (`excerpt`, `content_meta`, `content_status`, `content_fetched_at`), shown on the card and searched. Saves stay instant. The whole model: [`link-content.md`](link-content.md).

**Why.** A saved X post showed “Name (@handle) on X” as its title and, when the post had no photo, the author's avatar as its picture: X's `og:image` for a text-only post is the profile image, and the scraper took it as the preview. The post's words were filed under `links.description`, which doubles as the person's own note. An ordinary page had no readable text at all. So a wall of saved posts was a wall of names and faces.

### Decided (the owner, 2026-12-13)

1. **X post text comes from a free chain, tried in order, stopping at the first answer:** (a) the text the extension already captured on the page; (b) fxtwitter (`api.fxtwitter.com`); (c) X's syndication endpoint (`cdn.syndication.twimg.com`); (d) X's official oEmbed (`publish.twitter.com/oembed`); (e) the page's meta tags, as before. Which one answered is recorded (`content_meta.source`). The official X API stays an optional *future* first link: the chain is a short ordered list of sources behind one interface, set by a variable (`X_CHAIN`), so adding one is a new entry and not a redesign. No X API client was built and no secret was added.
2. **Old links are Milestone B2.** B1 adds the status columns and touches no existing row: no backfill, no script. A link saved before B1 keeps `NULL` in all four columns.
3. **Stay on the current Cloudflare Workers plan.** No plan change, no Browser Run, no Queues, no cron trigger. The readable-text extractor is capped and its CPU and time are measured, designed to the Free plan's 10 ms of CPU per request as the worst case.
4. **No named tab groups.** Open all stays exactly as shipped ([`open-tabs.md`](open-tabs.md)); “a deck opens as a named tab group” and the bridge from the web app are off the roadmap.

**Supersedes** the “Next: Milestone B (planned)” list that [`ROADMAP.md`](../ROADMAP.md) carried from 2026-12-12 (the extension's tab groups and bridge, export formats, share-page polish, MCP deck tools, icons, “Recently opened”): Milestone B is now B1 (this), B2 (old links and depth), B3 (the extension), B4 (out of the app). No earlier entry in this file set a Milestone B scope, so none is marked.

### What X's terms allow, said plainly

X's terms of service do not allow scraping its site or reading it by automated means without X's consent. Of the five sources, only two are within X's published terms: **the text the extension reads from a page the person has open**, and **the official oEmbed endpoint**, which exists for embedding posts. fxtwitter (a third-party service that reads X) and the syndication endpoint (the one X's own embeds call, undocumented and unsupported for this use) are not. The owner chose to use them anyway, knowing this. What keeps the risk small:

- one request per saved post, made once, when the person saves it; nothing is crawled, listed or followed;
- nothing is cached or republished by memex-scraper; the text goes to the owner's own private row;
- every step is one attempt with a 3 s limit, 8 s for the whole chain, and no retries;
- a kill switch: `X_CHAIN` turns any source off, or the whole chain down to the meta tags, with one variable and a deploy;
- no cookies, no credentials, no account: nothing of the owner's X account is involved.

Either endpoint can stop answering at any time. Then the chain falls through to the next source, and at worst a post keeps its title and whatever the meta tags gave.

### Privacy

**fxtwitter sees which post ids are saved**, with memex-scraper's Cloudflare address and its user agent, never the owner's identity, session or IP. The same is true of X for the syndication and oEmbed steps. If that is not acceptable, take `fxtwitter` out of `X_CHAIN`. Fetched text never appears in a log; nor do URLs that carry tokens.

### The avatar, at the root

An address under `pbs.twimg.com/profile_images/` (any size) is an avatar and is never a card's picture. The scraper returns it as `author.avatar` and leaves `image` empty; core's `isAvatarUrl` and `cardPicture` apply the same rule when drawing, so a row saved before B1, whose `preview_image_url` still holds an avatar, shows a text card with a small round avatar on its author line. The stored value of old rows is not changed (B2 moves it into `content_meta` and clears the preview).

### Fetched text is not trusted

It is somebody else's words. It is drawn as plain text (never as HTML), links in it are never opened on their own, and in MCP every fetched field is fenced as `untrusted_content` with a line in each tool's description telling the agent to treat it as data ([`mcp.md`](mcp.md)). An agent cannot supply an excerpt: an agent-added link is filled by the scraper.

### Defaults

Chosen by an agent while building; each is the owner's to reverse (the same list, with where each lives, is in [`link-content.md`](link-content.md) → “Choices the owner can reverse”).

| Default | Why |
| --- | --- |
| The extension's text wins, unless the chain's text is longer and starts with it | The extension reads what the person saw; a longer text with the same start is the same post, untruncated |
| A post's excerpt is capped at 4,000 characters; a page's at 1,500, taken from at most 20,000 collected over the first 500 KB via a small `indexOf` tag scanner | Long posts fit; a page's excerpt is a preview, not a copy (the full text is B2); extra `HTMLRewriter` handlers blew past the 10 ms Free-plan CPU budget whereas the 500 KB plain-text scanner keeps worst-case CPU at 8.5 ms (1 of 28 pages lost) |
| Each chain step gets 3 s and one attempt; the chain gets 8 s | A save's background read must end well inside memex-api's 9 s wait |
| The fxtwitter address and the chain's order are variables (`FXTWITTER_BASE`, `X_CHAIN`) | A kill switch and a self-hosted fxtwitter without a code change |
| The number of tries is kept in `content_meta.attempts` | B2's retry needs it; no extra column |
| Old rows stay `NULL`; drawing them hides an avatar picture and shows the description as the post's text | No backfill in B1, yet old posts read properly at once |
| The extension sends a post's words as `excerpt` and no longer writes them to `description` | `description` is the person's own note |
| An X card's title is the first 80 characters of its text, worked out when drawing; the stored title stays “Name (@handle) on X” | Old clients and the vault keep a stable title |
| `from:@handle` also matches older X rows by the handle in their address | They have no `content_meta` yet |
| Posts is a facet over links (`type:post`); a post is still a link for `type:link` | One item type; counts stay honest |
| The scraper answers `POST /api/scrape` as well as the old `GET` | The POST carries the text the extension already has |
| No likes, reposts or view counts, anywhere | Humane by default ([`VISION.md`](../VISION.md) → Principles) |
| A failed fetch stays `failed` until B2 | No retry cron and no Refresh action in B1 |
| The memex-api capture answers before the scraper does, and fills the row afterwards | A capture took up to 9 s; now it is one insert |
| The vault writes the excerpt in a link's frontmatter only, never in its Markdown body | Fetched text shouldn't be rendered as Markdown or followed as wikilinks |

## 2026-12-13 · Milestone A follow-up

The owner's answers to the three questions the Milestone A report left open. Status: *decided*.

1. **A card in no deck shows no words on its label strip.** Why: “Loose” on most cards was noise; being in no deck is the normal state and needs no label. What followed: the strip stays (same height and neutral colour, the source or time still on its right), so a card is the same height in a deck or out of one and nothing moves when it joins or leaves. The **Loose** chip under the search bar, `in:loose` and `?in=loose` are unchanged. This supersedes the 2026-12-12 default below.
2. **Tasks keeps its space pills and “By space” grouping for now.** Why: they are a read-only filter over data that is still there. Nothing changed.
3. **Spaces, phase 2, waits.** Retiring the spaces tables and the `@Space` filing in the composer is not planned and needs the owner's explicit OK before anyone starts.

Two *defaults* chosen while fixing layout shift (both in [`decks.md`](decks.md) → “Choices the owner can reverse”):

- *Default.* On a phone, a Compact List row has a one-line title that ends in an ellipsis (Cozy keeps two lines, Dense was already one). Why: a two-line clamp changes a row's height when the heading font arrives and a title re-wraps.
- *Default.* A deck's header lines never wrap: a long rule shortens with an ellipsis and the counts after it (`· 1 added · 1 hidden`) always show; the card count and “opened …” sit on one line below. Why: the same, the line re-wrapped when the font arrived.

## 2026-12-12 · Everything + Decks (Milestone A)

*Decided (the owner, 2026-12-12 evening): the five decisions below. Everything marked* default *further down was chosen by an agent while building and is the owner's to reverse.* memex is one giant searchable view of every card, **Everything**, plus lots of cheap **decks**. Everything is home; decks are the only way to organise; making a deck takes one key. *Why:* the app had five ways to group things (spaces, decks, saved views, tags, the Journal's own feed) and three home pages; a bookmark manager needs one place to find and one cheap way to keep a set.

1. **Spaces fold into decks, keeping all the data.** *Decided.* Each space gets a deck that follows it. The spaces tables (`profiles`, `profile_links`, `profile_notes`, `profile_tasks`) are untouched; filing into spaces leaves the interface. *Why:* a space and a deck were two containers doing nearly the same job. *What followed:* migration `20261213120100_spaces_to_decks.sql` (`public.memex_fold_spaces_into_decks()`: additive, idempotent, one new `decks` row per space with a rule on that space, its colour and its order; hidden and empty spaces too). The space pill row, Move to…, the space picker in card menus, Edit spaces, New space and drag-to-space are gone from the interface; `/spaces/:id` and `?space=<id>` land on that space's deck. **Phase 2** (retiring the spaces tables) is not planned and needs the owner's OK.
2. **One deck concept.** *Decided.* A deck's cards = what its search rule matches + cards added by hand − cards hidden from the rule. **Freeze** turns a deck with a rule into a fixed set. The interface has no “smart” and “manual” kinds. *Why:* two kinds would mean two sets of actions to learn. *What followed:* migration `20261213120000_deck_rules.sql` (`deck_links.hidden`, `decks.color`; `decks.query` holds the rule); core `deckRules.ts` works out every deck in the app, in memex-api's share links and in the tests.
3. **The Journal becomes Everything's Timeline layout.** *Decided.* The Journal tab goes; old Journal addresses land on Everything in Timeline. *Why:* the Journal was the same items in time order with a composer: a layout, not a second home.
4. **Tags: decide later.** *Decided.* Nothing about tags changed: `SHOW_TAGS_UI` stays `false`, the tags tables and `?tags=` / `?untagged=` behave as before, and there is no tag facet.
5. **Tasks leaves the top bar.** *Decided.* A task is a type in Everything (`type:task`); `/tasks` stays, reachable from ⌘K and the account menu, with no count on it. *Why:* memex is a bookmark manager first; the bar is Everything · Decks.

**Supersedes** the landing choices of 2026-12-11 (“Decks, decisions 1–4”, number 2, and “The phone web app is the main client”) and of “Milestone 1 defaults” (the first two rows): a desktop and a phone both open on Everything now.

### Defaults

Each is a *default*: an agent's choice, small to change. The same list, with where each lives, is in [`docs/decks.md`](decks.md) → “Choices the owner can reverse”.

**Landing and layout**

- *Default.* A desktop opens Everything in the layout it used last, the Compact grid the first time; a phone opens in Timeline, with Compact cards in the grid. The layout is remembered per device.
- *Default.* Density is Compact everywhere on Everything; a deck page starts Dense on a desktop and Compact on a phone.
- *Default.* On a phone the search bar is at the top and scrolls with the page (it sticks on a desktop); the count sits in the chip row; sort and density are under •••.
- *Default.* The old Journal page component is deleted; its feed, composer and renderers are what Timeline draws.

**Search**

- *Default.* The bare words `today`, `yesterday`, `last week` and `last month` are saved-date operators; put them in quotes to search for the words.
- *Default.* A typed operator filters as you type. It becomes a chip on space only when it is written `key:value`, and on Enter when the text has an explicit operator or is only operators; otherwise Enter saves what you typed.
- *Default.* `?space=<id>` with one space becomes a `deck:` chip for that space's deck; a space with no deck yet shows a “Space: <name>” chip. A saved view that filters by a space still works but no longer shows as the active view.
- *Default.* The built-in “Unfiled” view tab is gone; the **Loose** chip (in no deck) takes its place.
- *Default.* Jots drop out of any search that asks for a type, site, source, deck or tag.

**Decks**

- *Default.* `decks.kind` is written `smart` when a deck has a rule and `manual` otherwise; the app reads the rule, never the kind.
- *Default.* Freeze writes the deck's current links as hand-added rows, then clears the rule. Notes and tasks a rule matched leave on Freeze (only links can be added by hand), and can't be hidden one by one.
- *Default.* Taking out a hand-added card that the rule also matches hides it (otherwise it would come straight back).
- *Default.* Open N tabs opens what the deck shows now; more than 20 asks first.
- *Default.* The Decks list is ordered by last opened, then position; the order holds still while the page is open. The device density switch left the Decks page head.
- *Default.* A deck's colour is its own (eight colours under •••), else its space's, else neutral.
- *Default.* A share link of a deck with a rule shows its current cards, worked out by memex-api on each view; at most 500 links; saved-date rules use UTC days there.
- *Default.* Pinned decks are deferred.

**Selecting and making**

- *Default.* Timeline has no selection. **S** there still makes a deck that follows the search; jots can't go in a deck.
- *Default.* The phone's selection bar has New deck, Add to deck, Open and Share; Delete is on a desktop only.
- *Default.* The drop tray (it opens when a link is dragged) lists the 12 decks opened last, **+ New deck** and the gold **Pin**. It replaced “Drop on a space”.

**Spaces left behind**

- *Default.* `@Space` in the composer still files into that space, so the space's deck picks it up. It is the only thing in the interface that writes the space joins.
- *Default.* A card's label strip names the first deck that shows the card (and “+N” for more), in the deck's colour; a card in no deck reads “Loose”.
  - *Superseded 2026-12-13:* a card in no deck now shows no words on its strip (see the follow-up above).
- *Default.* The Inbox no longer suggests a space for a save (`SHOW_FILING_SUGGESTIONS = false`); agents' proposals still land there.
- *Default.* Tasks keeps its space pills as a read-only filter and its “By space” grouping; “File in…” is gone. The note editor lost “+ Space”; Settings lost “Spaces: order and hiding”.
- *Default.* The Pinned launcher is global; a space's own pins lead that space's deck.
- *Default.* Hidden spaces get a deck too.

Links: [`docs/decks.md`](decks.md), [`docs/library-views.md`](library-views.md), [`CONTEXT.md`](../CONTEXT.md), [`ROADMAP.md`](../ROADMAP.md) → “Where it stands”.

## 2026-12-12 · Finding first: one search, one page key, import

*Decided (the owner said to proceed with search and import ahead of Milestone 2); shipped. The details are defaults.* Three parts of Milestone 3 were built before the extension work, because a bookmark manager that can't find a saved link from ⌘K, or take in the bookmarks someone already has, isn't one yet.

- **One matcher** (core `search.ts`) for ⌘K and Cards: every word must match, any order, accents ignored; title beats site beats address beats other text. ⌘K lists links, notes and tasks; Enter on a link opens the site, ⌘↵ its card.
- **One page key** (core `capture/urlKey.ts`) decides “already saved” in the web app, as it already did in memex-api.
- **Import is the one write outside the change log.** Batches of 200 through `links.createMany`, online only, safe to run twice. *Why:* the log sends one change at a time and stores each in the browser. No other write may copy this.
- **An import fetches nothing:** no previews, no Google favicons. Folders become decks with no home space; Pinboard tags are dropped while the tags UI is hidden.

Links: [`docs/import.md`](import.md) (with the list of defaults the owner can reverse).

## 2026-12-12 · Milestone 1 defaults

*Default, shipped; awaiting the owner's confirmation.* Chosen while building Decks; each is one line to change.

| Default | Where |
| --- | --- |
| A desktop lands on Decks; a phone keeps the Journal | `src/router/landing.ts`, `HomeRedirect` |
| Density: Compact on a desktop, Cozy on a phone | core `density.ts` (`defaultDensity`) |
| Share links expire in 30 days (7, 90 or never on offer) | `DEFAULT_DECK_SHARE_EXPIRY` |
| A deck made from Cards on All has no home space | Cards' Save as deck… |
| Dense rows are 44 px on touch screens, 34 px with a mouse | density styles |
| A share link is shown once: only its hash is stored, so it can't be shown again | memex-api `deckShares.ts` |

Links: [`docs/decks.md`](decks.md) → the choices the owner can reverse.

*Superseded in part by “Everything + Decks (Milestone A)”, 2026-12-12: both landing rows and both density rows.*

## 2026-12-11 · Decks, decisions 1–4

*Decided, shipped 2026-12-12 (commits dated 2026-12-11 local).*

1. **A deck is a light container, separate from spaces.** An ordered set of links opened together as tabs; an optional home space; links from any space; a link can be in many decks. *Why:* spaces are few and long-lived contexts; a working set of tabs changes more often and crosses spaces. *Rejected:* making spaces do it (they'd need order and would stop being contexts); saved views only (a filter has no hand-picked order).
2. **A desktop opens on a space's decks; the phone keeps the Journal** and gains a Decks tab. *Why:* the desktop is where tabs are opened; the phone is where things are captured.
3. **Open all without an extension.** One click opens every tab; when the browser blocks pop-ups, a launch list opens the rest one key press each, plus a one-time tip and Copy links. *Why:* works today in any browser; the extension comes later. What browsers actually did: [`docs/open-tabs.md`](open-tabs.md).
4. **Private, read-only share links** instead of “just sign in” on a borrowed browser, moved into Milestone 1. Hashed, revocable, expiring, identical 404 for every failure. *Why:* the point is opening your links where you aren't signed in.

*Consequences:* tables `decks`, `deck_links`, `deck_shares` (additive migration `20261212120000_add_decks.sql`); `kind` reserves `session` and `smart` for later; density and work mode so a working screen can calm the Memory Cards look. Links: [`docs/decks.md`](decks.md).

*Decisions 1 and 2 superseded by “Everything + Decks (Milestone A)”, 2026-12-12: spaces fold into decks, and every device opens on Everything.*

## 2026-12-11 · Refocus: a bookmark manager and a portable web context

*Decided (the owner's direction; recorded here for the first time).* memex is the bookmark manager the owner wishes they had, and a portable web context: open a project's links as tabs from any browser, and switch between projects or research threads. *Why:* the second-brain features (Journal, notes, tasks) diluted it; a review of memex as a bookmark manager the same day found saving strong and finding weak ([`VISION.md`](../VISION.md) → “Where it stands”). *Consequences:* Milestone 1 became Decks; the Journal stays but is secondary on a desktop; Cards is where you find and file, decks are where you work. “Portable web context”, not “portable profile”: it carries links, their order and what was last opened, never logins, cookies, history or extensions.

## 2026-12-11 · The phone web app is the main client

*Decided, shipped.* The web app installed on a phone opens on the Journal, uses the iPhone app's icon, puts the Cards field at the bottom within thumb reach, and saves from the share sheet through an iOS Shortcut that calls memex-api `POST /api/share` with an ordinary access token (256-bit, stored only as its hash, revocable in Settings). A desktop opened on Cards, then Decks from Milestone 1. *Why:* the PWA ships the same day; the iPhone app waits on TestFlight. Links: [`docs/phone-web-app.md`](phone-web-app.md), [`docs/ios-shortcut.md`](ios-shortcut.md).

*The landing pages superseded by “Everything + Decks (Milestone A)”, 2026-12-12: the phone opens on Everything in Timeline.*

## 2026-12-10/11 · Every save is instant

*Decided, shipped 2026-12-11.* Every write goes through a change log: on screen at once, kept on the device, sent behind it; offline and refused writes are handled without a spinner. Saving a link went from 2.2–2.6 s on an ordinary network (3.8–9.5 s on a slow one) to 20–40 ms; every action is checked under 50 ms on a slow network in CI. A polish pass followed (the Emil Kowalski design-engineering skills, added to the repo 2026-12-11), with layout shift at 0. *Why:* capture in about two seconds is a principle; waiting on the network broke it. Links: [`docs/instant-save.md`](instant-save.md).

## 2026-11-18/19 · The spaces row

*Decided, shipped.* A compact sticky bar on Cards, space boards and Tasks (↑ back to top, the pills, Pinned); pills fit the window with the rest under More; a drop tray opens on every card drag (every space, + New space, Pin); Edit spaces reorders and hides spaces (additive `profiles.position`, `profiles.hidden`). *Why:* filing by drag needed a target that's always in reach, and the pill row overflowed. Links: [`docs/spaces-row.md`](spaces-row.md).

## 2026-11-18 · Pinned sites behind one gold button

*Decided, shipped.* One gold Pinned button opens a launcher (design C): a space's pins inside a space, the global ones elsewhere; ⌥1–9 opens them; drag to reorder or out to unpin; drop a card on the button to pin it (`pin_position`). *Why:* pins in the navigation cluttered it. Links: [`docs/pinned-sites.md`](pinned-sites.md).

## 2026-11-17 · One look: Memory Cards

*Decided, shipped.* Memory Cards became the only look; the classic Pastel Sky look was retired with its toggle (`?look=classic` is ignored, its browser keys cleared). *Why:* two looks doubled every UI change. The last classic build is tag `classic-design-final` / branch `archive/classic-design`; don't delete or move either. Links: [`design/memory-cards/SHIPPED.md`](../design/memory-cards/SHIPPED.md), [`design/README.md`](../design/README.md).

## 2026-11-16 · Memory Cards navigation and space colours

*Decided (design pass 2 dated Nov 16; built and committed 2026-11-17).* A top bar with space pills on a desktop, space tiles on a phone; the docked Journal panel cut; space colours chosen by the user (additive `profiles.color`, migration `20261116120000_add_space_color.sql`). Links: [`design/memory-cards/SHIPPED.md`](../design/memory-cards/SHIPPED.md) → “Choices made along the way”.

## 2026-11-04 · Brand: Joyful Systems

*Unverified date.* memex belongs to the Joyful Systems brand, “Make work feel like play”: a memory toy whose saves are memory cards and save files, and a shared memory bank for the owner and many agents. The repo first records this in [`design/memory-cards/README.md`](../design/memory-cards/README.md) (committed 2026-11-17), which calls it “only a design idea” and mentions “the Nov 4 hold”; Memory Cards then shipped on it. The abstract design language is older ([`JOYFUL_SYSTEMS.md`](../JOYFUL_SYSTEMS.md), 2026-09-07).

## 2026-11-01 · v1 scope (ROADMAP decisions 18–20)

*Decided, shipped 2026-11-02* ([`docs/v1-signoff.md`](v1-signoff.md)).

- **18:** v1 stays on Supabase + Cloudflare Workers: capture → app → hosted MCP, single user, the Expo app on TestFlight, the walk-away export. Leaving Supabase, the Tauri app and embeddings are v2.
- **19:** the MCP server lives on memex-api; agents add things, changes to existing things arrive as Inbox proposals, no tool deletes.
- **20:** the Expo app talks to Supabase through `packages/core` with RLS; memex-api stays focused on capture and MCP.

Links: [`ROADMAP.md`](../ROADMAP.md) §5 “Releases”, §8; [`docs/mcp.md`](mcp.md).

## Before 2026-11-01

Decisions 1–17 (feed direction, where the vault lives, Tauri, images in the vault, capture scope, MCP auth order, filing, the space page, Library views, the phone tab bar, the notebook Journal and more): [`ROADMAP.md`](../ROADMAP.md) §8, with the as-built docs [`docs/space-page.md`](space-page.md), [`docs/library-views.md`](library-views.md), [`docs/journal-17b.md`](journal-17b.md).
