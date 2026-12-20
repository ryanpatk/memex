# AGENTS.md

How to work in this repo, for any coding agent (Claude Code, Codex, Cursor and the rest) and for people. Read [`README.md`](README.md) → [`VISION.md`](VISION.md) → [`ROADMAP.md`](ROADMAP.md) → [`docs/DECISIONS.md`](docs/DECISIONS.md) first; this file is the rules, the commands and the map.

**memex** (shown to people as **HyperGarden** since 2026-12-17, [`design/hypergarden/README.md`](design/hypergarden/README.md)) is a bookmark manager and a portable web context: save anything in about two seconds, find it in about ten, and keep any set of cards as a deck and open it as tabs from any browser. One searchable view of every card (Everything) is home, in one layout with the To-Read reading list (a deck is seen on the grid with the In a deck filter and opened from the Deck Builder); decks are the only way to organise. A React web app (installed on phones as a PWA) on Supabase, two Cloudflare Workers (memex-api, memex-scraper), a capture extension, an Expo iPhone app, and `@memex/core` shared by all of them. One look: Memory Cards ([`design/README.md`](design/README.md)).

## 1. Safety rules

memex holds the owner's real data in one production Supabase project. There is no staging copy. These apply to every agent and every task, whatever the permission mode.

1. **Back up before any migration.** Run `scripts/backup-supabase.sh` and confirm it finished (its folder and row counts; `shasum -a 256 -c SHA256SUMS` inside it checks the files) before `supabase db push` or any SQL against production. Restore steps: [`docs/backups.md`](docs/backups.md).
2. **Additive migrations only, unless the owner signs off.** New tables, columns, indexes and policies are fine. Dropping or renaming anything, changing a column's type, rewriting rows, or tightening a constraint existing rows might break needs the owner's explicit OK in the conversation first. Workflow: [`docs/database-migrations.md`](docs/database-migrations.md).
3. **Never delete or bulk-modify the owner's data unless the owner explicitly says so.** That covers the app, scripts, the SQL editor and the API. Backfills and data fixes run with `--dry-run` first; the real run needs the owner's go-ahead.
4. **Never print, log or commit a secret.** Keys, tokens and passwords live in gitignored env files (`.env`, `.env.*`, `.dev.vars`) or `wrangler secret`. Inspect env files by variable name only. Use throwaway tokens in tests and invented ones in docs. CI runs gitleaks on every push and PR; run it locally when unsure: `gitleaks git --redact --log-opts="--all" .`
5. **The repo is public.** No personal content, emails, real saved links or local paths in code, docs, fixtures or commit messages. Test data is invented. Anything created in production (links, jots, notes, tasks, spaces, decks, tokens) starts with `[test]`, and the agent's report lists what it created.
6. **Prefer a local stack for anything heavy.** `VITE_MEMEX_FIXTURES=1 npm run dev` runs the whole app on made-up data in memory; `scripts/test-db.sh` runs the database tests on a throwaway local Postgres.

## 2. Working rules

- **Releases:** pushing to `main` and deploying the web app and memex-api are allowed once the checks below pass. Don't submit to TestFlight unless the owner asks.
- **Phone first.** The web app installed on a phone is the main client ([`docs/phone-web-app.md`](docs/phone-web-app.md)). Targets at least 44 px. Layout shift about 0 at 375, 390, 430 and 1440 px wide.
- **Saves stay instant.** Every write goes through the change log, on screen at once and sent behind it ([`docs/instant-save.md`](docs/instant-save.md)). Add writes to `src/data/writes.ts`; never `await` a save in a component, never `useMutation`, never call `repository` writes from components. The one exception is the bookmark import (`src/data/importBookmarks.ts`, [`docs/import.md`](docs/import.md)).
- **Keep the Memory Cards look.** Since Milestone A the app is utilitarian by default (neutral surfaces, tight type, a strong search bar, visible counts) and the Memory Cards character lives in the label strip, the gold Pinned button, the wordmark, deck tiles, the share page header and empty states; don't invent a second look, and never mark a card, row or panel with a colour edge down its side or a band along its top: a space's colour goes on the label strip, pills, dots and fills ([`design/README.md`](design/README.md)).
- **Humane by default.** No unread counts, streaks, notifications or digests ([`VISION.md`](VISION.md) → Principles).
- **Decisions.** A coordinator agent plans, coding agents implement. Escalate only real product decisions to the owner; otherwise pick a sensible default, say so in the report, and add it to the doc's “choices the owner can reverse” list. Record decisions that change direction in [`docs/DECISIONS.md`](docs/DECISIONS.md).
- **Docs follow code.** When code and a doc disagree, the code wins; fix the doc in the same change. Update [`TODO.md`](TODO.md) as work lands. Use the words in [`CONTEXT.md`](CONTEXT.md).
- **Roadmap guardrails** ([`ROADMAP.md`](ROADMAP.md) §6): data access goes through the `Repository`; no Supabase-only features; anything the user makes needs a home in the vault format; logic that isn't UI goes in `packages/core`.

## 3. Verify

What CI runs (`.github/workflows/ci.yml`, `secret-scan.yml`) is marked **CI**. Run the rest when you touch what they cover.

| Command | What | |
| --- | --- | --- |
| `npm ci && npm run typecheck && npm run lint && npm test && npm run build` | Web app + `@memex/core`; `npm test` also runs memex-api's, memex-scraper's and the extension's unit tests (`api/src/**/*.test.ts`, `scraper/src/**/*.test.ts`, `extension/sources/**/*.test.ts`; the network is mocked, no test calls X) | CI |
| `node scripts/check-no-fixtures.mjs` | The build carries no demo-data code (after `npm run build`) | CI |
| `(cd api && npm ci && npx tsc --noEmit)` | memex-api types (it has no `npm test` of its own) | CI |
| `(cd extension && npm ci && npm run typecheck && npm run build)` | Capture extension | CI |
| `(cd apps/mobile && npm ci && npm run check && npm run check:release)` | iPhone app: typecheck, lint, tests; release bundle without fixture code | CI |
| `node scripts/check-instant.mjs`, `node scripts/check-capture.mjs` | Every action on screen under 50 ms on a slow network (they build the app themselves) | CI |
| `node scripts/check-everything.mjs` | Everything: landing, the bar, redirects, chips and operators, Timeline, Back to top | CI |
| `node scripts/check-decks.mjs`, `check-open-all.mjs`, `check-density.mjs` | Decks (S, A, hide, Freeze, Back to top on a deck's page), Open all, density | CI |
| `node scripts/check-link-content.mjs` | Link content: a post's text in every density and the Timeline, an avatar never the picture, the open card's text and source line, `from:@handle` and Posts, a search that matches only an excerpt, text arriving after an instant save with no shift, fetched markup shown as plain text | CI |
| `gitleaks git --redact --log-opts="--all" .` | Secrets in the whole history | CI |
| `node scripts/check-pins.mjs <url>`, `check-spaces.mjs <url>` | Pinned sites; no space interface is left, `/spaces/:id` redirects, the drop tray offers decks, New deck and Pin (against `VITE_MEMEX_FIXTURES=1 npx vite --port 5391`) | local |
| `node scripts/check-shift.mjs` | Layout shift on a cold load of Everything (each layout and density), `/decks` and a deck at 375, 390, 430 and 1440 px (see its header) | local |
| `node scripts/check-popovers.mjs <url>`, `scripts/bench-grid.mjs <url>` | Popover placement; grid performance (against a `--mode bench` fixtures build, see each script's header) | local |
| `node scripts/check-vault.mjs [vault]` | A vault export is complete and consistent | local |
| `node scraper/scripts/measure-extract.mjs` | The readable-text extractor's CPU and time on saved pages kept outside the repo (see its header and [`scraper/README.md`](scraper/README.md)) | local |
| `scripts/test-db.sh` | pgTAP database rules on a throwaway local Postgres (needs a schema from a backup) | local |

**Deploy** (after the checks pass): web `npm run deploy` (build + `wrangler deploy`; `.env.production` overrides `.env` at build), memex-api `cd api && npm run deploy`, scraper `cd scraper && npm run deploy`. Verify the live bundle or a smoke request afterwards. iPhone app: [`docs/mobile.md`](docs/mobile.md).

## 4. Commands

```bash
npm run dev                         # Vite dev server (needs .env: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, optional VITE_SCRAPER_URL)
VITE_MEMEX_FIXTURES=1 npm run dev   # the whole app on made-up data in memory: signed in, no network, nothing saved, no .env
                                    # =signed-out starts signed out; =large (or large:<n>) adds thousands of items;
                                    # the switch at the foot of the page (or ?data=worst) swaps in worst-case data
npm run test:watch                  # Vitest while iterating
npm run preview                     # preview a production build
cd apps/mobile && npm install && npm run ios   # iPhone app in the simulator (needs apps/mobile/.env); npm run fixtures = demo data
```

Setup from scratch: [`SETUP.md`](SETUP.md).

## 5. Repo map

| Path | What |
| --- | --- |
| `src/` | The web app (React 19, Vite, React Router 7, React Query, Zustand) |
| `packages/core/` | `@memex/core`: domain types, Journal model, composer syntax, search and the structured query, filters, views, decks and deck rules, link content (`linkContent.ts`: the excerpt, `content_meta`, what a card shows), link sync (`linkSync.ts`: deltas over a cached copy), bookmark import, density, pins, capture rules, the change log, the `Repository` interface and its Supabase adapter. Pure TS, no React or DOM ([`packages/core/README.md`](packages/core/README.md)) |
| `api/` | memex-api Worker: capture API (answers at once, then fills the link's content in the background with `ctx.waitUntil`), iOS Shortcut `POST /api/share`, hosted MCP at `/mcp` (fetched text fenced as untrusted), deck share links ([`api/README.md`](api/README.md), [`docs/mcp.md`](docs/mcp.md)) |
| `scraper/` | memex-scraper Worker: link title, description, preview image, and what the link says: an X post's text from an ordered chain of sources (`X_CHAIN`), a page's readable-text excerpt (capped; `GET` and `POST /api/scrape`) ([`scraper/README.md`](scraper/README.md)) |
| `extension/` | MV3 capture extension, WXT, shown as “HyperGarden” ([`extension/README.md`](extension/README.md)); platform resync walkers in `sources/sync/` and `utils/sync*.ts` ([`docs/extension-sync.md`](docs/extension-sync.md)) |
| `apps/mobile/` | Expo iPhone app with a share extension ([`docs/mobile.md`](docs/mobile.md)) |
| `supabase/` | Migrations and pgTAP tests |
| `scripts/` | Backups, vault export, browser checks, benches |
| `design/` | Current design ([`design/README.md`](design/README.md)) and the Memory Cards work |
| `docs/` | Feature docs and decisions (map below) |

### Architecture

- **Data access:** the `Repository` interface (`packages/core/src/repository.ts`) covers every read and write. `@memex/core/supabase` holds the adapter (`createSupabaseRepository`) and `createMemexClient` (decision 20: web and Expo both use it; RLS protects rows). The app builds one repository in `src/data/repository.ts`; hooks in `src/hooks/` read through it with React Query (`useRows`); `SessionContext` and the auth pages use `repository.auth`. Nothing else in `src/` imports supabase-js. Writes: `src/data/writes.ts` → `changes.ts` → core `changes/`.
- **Auth:** Supabase Auth (email/password, GitHub). `SessionProvider` / `useSession` (`src/context/SessionContext.tsx`); `AuthProtectedRoute` guards routes. Providers compose in `src/Providers.tsx`; routes in `src/router/index.tsx`; landing in `src/router/landing.ts` and `HomeRedirect` (every device → `/everything`; old addresses are mapped in `src/router/redirects.ts`).
- **Shell:** `src/components/MemexShell.tsx` and `components/cards/CardsTopBar.tsx`: top bar (the HyperGarden wordmark, Everything · To-Read, where To-Read is a toggle in the URL as `?show=read`; an old `?show=decks` is dropped, and leaving To-Read keeps Everything's query (`searchWithPane`), the Pinned button, the Inbox (hidden for now: `SHOW_INBOX = false` in `src/constants/modules.ts`; nothing counts it then), account menu, which also links to Timeline and Tasks); ⌘K (`GoToPalette`: decks, links, notes, tasks, jots, pages including Timeline and Tasks; core `search.ts` and `query.ts` are the one matcher it shares with Everything), drags and the drop tray (`DropTray`: the decks opened last, + New deck, Pin; shut while the Deck Builder is on screen, `deckBuilderShown` in the store), the Keys sheet (`ShortcutsSheet`), Back to top (`BackToTop`, its rules in `backToTopRules.ts`: past about a screen of the shell's scroll, bottom right, clear of the Deck Builder, the selection bar and a phone's bars; none in the Timeline), the offline line, the “memex has been updated · Reload” notice (`hooks/useNewerDeploy.ts`). A phone gets the same two as a tab row, with + beside it. `components/ui/Breath.tsx` is the canvas breathing (one fixed layer; a second in the desktop search head).
- **Decks** (no tab: the In a deck filter shows a deck on the grid, the Deck Builder (`DeckBuilderPanel`) opens on the right or as a tray and its Details opens `/decks/:deckId`, which has “← Everything” (`DeckBackLink`); `/decks` redirects to Everything; public `/d/:token`): one kind of deck, whose cards are what its rule matches + cards added by hand − cards hidden; Freeze makes it a fixed set. Core `deckRules.ts` (`evaluateDeck`, `createDeckIndex`) works it out for the app, memex-api and tests. `src/pages/DecksPage.tsx` (a deck's details), `components/decks/` (`DeckView`, `SaveAsDeck` for S, `DeckPicker` for A, `LaunchSheet`, `ShareDeckSheet`, `DensityButton`), `src/pages/SharedDeckPage.tsx` (outside the providers), `hooks/useDecks.ts` (`useDeckData`), `useDeckColor.ts`, `useDeckLabels.ts`, `utils/openAll.ts`, `utils/density.ts`; core `decks.ts`, `density.ts`; memex-api `deckShares.ts`, `publicDeck.ts`. Each space has a deck that follows it (migration `20261213120100`). [`docs/decks.md`](docs/decks.md), [`docs/open-tabs.md`](docs/open-tabs.md).
- **Everything** (`/everything`, home on every device; `/library` and the other old addresses redirect, keeping their query): `src/pages/StreamPage.tsx`. The search bar is the hero (`components/cards/EverythingBar.tsx`): it searches as you type and saves on Enter (`CaptureSheet`), with the count and sort beside it and the chips under it. Layouts Grid · List · Table · Timeline (`?view=`; a phone starts in Timeline, a desktop in the Compact grid, remembered per device): the virtualized grid (`components/stream/MasonryLayout`, `utils/masonry.ts`, `utils/memoryCardEstimates.ts`, `utils/imageRatios.ts`; [`docs/library-grid-performance.md`](docs/library-grid-performance.md)) and `components/cards/TimelineView.tsx`. Counts: core `stream/cardsCount.ts`, `repository.counts`; full-list reads page past Supabase's 1,000-row cap, five pages at a time (core `supabase/paging.ts`). The links come from this device's IndexedDB copy first (`src/data/localCache.ts`, per account), then only what changed since (core `linkSync.ts`, `src/data/linkSync.ts`: `changed_at` and `link_deletions` tombstones, a full read when those are missing, every 72 hours or when the count disagrees); a first load shows “Loading N of M…” and a hairline (`src/data/linkLoad.ts`). [`docs/scale-20k.md`](docs/scale-20k.md). A card opens as a sheet (`OpenCardSheet`, `?link=`), a note in the editor (`?note=`). The ••• View panel (`ViewPanel`): layout, density, saved views, Select cards. Anything that needs every card (⌘A, Shift-click ranges) reads the grid's order, never the DOM. [`docs/library-views.md`](docs/library-views.md).
- **Timeline** (`/everything?view=timeline`; `/journal` and the old `/` land here): what the Journal became. `TimelineView` draws the Journal's feed (core `journal/feed.ts`, `journal/jots.ts`; data `hooks/useJournal.ts`; renderers `components/journal/`) filtered by the search bar and chips, newest at the bottom, composer docked. Composer syntax (core `composer.ts`): text → jot, lone URL → link, `[] ` → task, ⌘/Ctrl↵ → note, `@Space` files it in that space (the only filing left in the interface). Jots edit in place. No selection here. [`docs/journal-17b.md`](docs/journal-17b.md) is the history.
- **Link content** (Milestone B1, [`docs/link-content.md`](docs/link-content.md)): after an instant save, one background request to memex-scraper brings back what the link says; core `linkContent.ts` turns the answer into the four columns (`contentFromScrape`, `fillFromScrape`: never overwrite what has text) and decides what a card shows (`cardText`, `cardAuthor`, `cardPicture`: an avatar is never the picture; `postTitle`). The web app writes it quietly through `src/data/writes.ts`; memex-api does the same after answering a capture. Fetched text is drawn as plain text only. No backfill, retry or Refresh until Milestone B2.
- **To-Read** (`/everything?show=read`, `/read` redirects): the reading list, `components/toread/ToReadView.tsx`; a link is on it while `links.to_read_at` is set and `read_at` isn't (migration `20261217120000`, additive, not applied to production; a database without the columns still saves everything else), core `toRead.ts`, writes `src/data/toRead.ts` (`addToRead`, `removeFromRead`, `markLinkRead`, `toggleToRead`, `restoreToRead` for Undo), `hooks/useToRead.ts`; [`docs/to-read.md`](docs/to-read.md). [`design/hypergarden/README.md`](design/hypergarden/README.md).
- **Extension sync** ([`docs/extension-sync.md`](docs/extension-sync.md)): Settings → Sync (`components/cards/SyncSheet.tsx`, `data/extensionSync.ts`, `utils/extensionSync.ts`) asks the extension over `hypergarden-sync-v1` (core `sync/protocol.ts`) to walk your X bookmarks, Pinterest pins or YouTube likes; it posts 25 at a time to memex-api `POST /api/capture/batch` (core `capture/batch.ts`), which dedupes, keeps `savedAt` as a new link's `created_at` (`capture/savedAt.ts`, X's bookmark time from `sync/snowflake.ts`) and never reads pages behind it; incremental runs stop at the watermark (`sync/watermark.ts`).
- **Inbox** (`/inbox`, `src/pages/InboxPage.tsx`): agents' proposals (approve, reject). Hidden from the top bar and ⌘K for now (`SHOW_INBOX`); the page and `inbox_proposals` stay. Filing suggestions are off (`SHOW_FILING_SUGGESTIONS` in `src/constants/modules.ts`).
- **Spaces:** retired from the interface (2026-12-12); the tables and their data stay. `/spaces/:spaceId` redirects to the space's deck. `SpacePage`, `SpaceBoard`, `SpacePillRow` (Tasks still uses it, read-only), `StickyBar`, `MoveSheet`, `NewSpaceSheet`, `EditSpacesSheet` are kept but nothing else reaches them. [`docs/space-page.md`](docs/space-page.md), [`docs/spaces-row.md`](docs/spaces-row.md).
- **Tasks** (`/tasks`, `src/pages/TasksPage.tsx`, `components/tasks/`, core `tasks/tasks.ts`): off the top bar, reached from ⌘K and the account menu, with no count; grouped by space or due date, Done list, tick with Undo. In Everything a task is `type:task`. [`docs/tasks-view.md`](docs/tasks-view.md).
- **Pinned sites:** `components/cards/PinnedButton.tsx`, `PinLauncher.tsx`, `hooks/usePins.ts`, core `pins.ts`. The launcher is global; a space's own pins lead that space's deck. [`docs/pinned-sites.md`](docs/pinned-sites.md).
- **Drag to a deck:** anything with `data-item-key` spreads `dragAttrs(key, title)` (`src/utils/itemDrag.ts`); one listener (`hooks/useItemDragSource.ts`) turns it into a drag of item keys; the drop tray, the Decks list and an open deck accept the links in it; every drop toasts with Undo.
- **Search and filtering:** one structured query (core `query.ts`: `parseQueryText`, `parseQueryParams` / `formatQueryParams`, `queryChips`, `compileQuery`) for the bar, the chips, ⌘K and a deck's rule. A link's excerpt and a post's author are searched. Operators: `site:`, `type:<link|note|task|image|video|post>`, `from:@handle` (a post's author; `from:<source>` still means the source), `deck:`, `-word`, `"exact phrase"`, `today` · `yesterday` · `last week` · `last month`. Facet chips: type (with Posts), Site, Decks (In any deck, No deck = `in:loose`, each deck; offered with the Deck Builder open too); the Saved facet is hidden (`SHOW_SAVED_FACET = false`), `saved:` still filters. Default sort: Newest saved (core `DEFAULT_SORT`). A card's or row's date is when it was saved (`created_at`, core `shownDate`), never `updated_at` unless it says “Updated …” ([`docs/library-views.md`](docs/library-views.md) → The date a card shows). All in the URL: `?q=`, `?type=`, `?source=`, `?from=`, `?site=`, `?saved=`, `?deck=`, `?in=`, `?sort=field:dir`, `?view=grid|list|table|timeline`, plus the older `?space=`, `?tags=`, `?untagged=1`, which still filter. Sort and saved views: core `stream/sort.ts`, `views.ts`. Tags are hidden (`SHOW_TAGS_UI = false` in `src/constants/modules.ts`) and undecided: don't add or remove tag UI.
- **Multi-select:** selection lives in the Zustand store; X on the card under the pointer, ⌘/Ctrl-click, Shift-click ranges, ⌘/Ctrl A, a long press on a phone, or View → Select cards; Esc exits, then clears the search. `components/cards/SelectionBar.tsx`: count, New deck (S), Add to deck… (A), Open N, Copy (Share on a phone), Delete (one Undo).
- **Popovers:** every menu, panel and picker sits on `components/cards/Popover.tsx` (Floating UI, portalled). Never position one with `position: absolute` in the page. [`docs/popovers.md`](docs/popovers.md).
- **Hypergarden look:** `src/styles/hypergarden/` (tokens, canvas, skin, the e-ink transition, brand, one layout, To-Read, notes), scoped to `html[data-hg]` set in `index.html`; the e-ink settle is `.hg-eink` / `utils/eink.ts`.
- **Theming:** the user's OKLCH canvas swatch tints the page (`src/utils/canvasColor.ts`, core `tokens/`); dark mode via `data-theme`; heading font via `data-cards-font`.
- **Notes:** `src/components/NoteEditor.tsx`, `components/ui/MarkdownEditor.tsx` (CodeMirror 6, lazy-loaded, live preview of plain markdown).
- **Styleguide:** `/styleguide` (`src/pages/StyleguidePage.tsx`) shows the kit in every state; keep it updated when the kit changes.

### Data (Supabase, every table owner-only through RLS)

- **links:** URL and metadata, `changed_at` (the server's time on every insert and update, set by a trigger, for deltas; migration `20261219120000`, additive, applied to production 2026-12-19), link content (`excerpt`, `content_meta` jsonb, `content_status` pending · done · failed · skipped or NULL, `content_fetched_at`; fetched text, never trusted as instructions; `description` stays the person's own note; [`docs/link-content.md`](docs/link-content.md)), global pin (`is_super_favorite`, `pin_position`), order, capture provenance (`source` x · pinterest · youtube · web, `source_id`, `lists`, `captured_by`, `captured_client`, `url_key`; unique on `(user_id, source, source_id)`). Capture and dedupe rules: `@memex/core/capture` (one page key, `normalizeUrlKey`, for memex-api and the web app).
- **notes**, **tasks**, **self_messages** (jots; `profile_id` NULL = Home).
- **profiles** = spaces (legacy name; retired from the interface, data kept, never drop without the owner's OK): `color`, `position`, `hidden`; joins **profile_links** (with a per-space pin and `pin_position`), **profile_notes**, **profile_tasks**.
- **tags**, **link_tags**, **note_tags**, **task_tags** (UI hidden).
- **decks** (`query` = the rule, `color`), **deck_links** (`hidden` = a rule match left out), **deck_shares** (only a token's hash): [`docs/decks.md`](docs/decks.md).
- **link_deletions** (a deleted link's id and time, written by an `AFTER DELETE` trigger, read by deltas; same migration): [`docs/scale-20k.md`](docs/scale-20k.md).
- **saved_views**; **api_tokens** (extension, Shortcut); **agent_tokens**, **mcp_audit_log**, **inbox_proposals**, **agent_write_keys** (MCP, [`docs/mcp.md`](docs/mcp.md)).
- **projects**: legacy from the original PRD, slated for retirement.

Rules: [`docs/security-audit.md`](docs/security-audit.md). Export format: [`docs/vault-format.md`](docs/vault-format.md).

### Conventions

- Any new item type renders as a `MemoryCard` (`components/cards/MemoryCard.tsx`, wrappers in `cards.tsx`) and joins the `StreamItem` union. The card surface and its states live once in `src/styles/cards/kit.css`.
- New surfaces compose the kit (`src/components/cards/`, `.mc-*`) and its tokens (`src/styles/cards/tokens.css`, mirrored for the phone in core `tokens/memoryCards.ts`; `src/styles/memoryCards.test.ts` fails on drift).
- Styles load once from `src/main.tsx`: the base files (`src/index.css`, `src/styles/components.css`, `stream.css`, `library.css`, `journal.css`, which still carry the Pastel Sky tokens the shared Journal, List, Table and note-editor classes use; `src/styles/pastelSky.test.ts` guards them), then `src/styles/cards/`. Rules that re-dress shared base classes are scoped to `html:root`.
- Don't delete or move the tag `classic-design-final` or the branch `archive/classic-design` (the last classic build).
- Notes are plain markdown. Database changes go through Supabase CLI migrations.
- Unit tests sit beside the code as `*.test.ts` (mostly `packages/core`; fixtures in `packages/core/src/testing/fixtures.ts`). Database rules: pgTAP in `supabase/tests/`. Production end-to-end: `api/scripts/v1-smoke.ts` (`[test]` data, cleans up by recorded id).

## 6. Documentation

| Doc | What |
| --- | --- |
| [`README.md`](README.md) | What's here, Start here |
| [`VISION.md`](VISION.md) | North star, principles, nouns (current direction on top, the 2026-10 vision below it) |
| [`ROADMAP.md`](ROADMAP.md) | Status, milestones (done, next, later, skip), open items; the phases and numbered decisions 1–20 |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions and why |
| [`design/README.md`](design/README.md) | The current design: Memory Cards, density and work mode, phone first |
| [`CONTEXT.md`](CONTEXT.md) | The words memex uses, and the ones it avoids |
| [`TODO.md`](TODO.md) | The working checklist: the owner's ops steps, what to build next |
| `docs/*.md` | One doc per feature as built: [`decks`](docs/decks.md), [`open-tabs`](docs/open-tabs.md), [`link-content`](docs/link-content.md), [`to-read`](docs/to-read.md), [`instant-save`](docs/instant-save.md), [`phone-web-app`](docs/phone-web-app.md), [`ios-shortcut`](docs/ios-shortcut.md), [`pinned-sites`](docs/pinned-sites.md), [`spaces-row`](docs/spaces-row.md), [`popovers`](docs/popovers.md), [`library-views`](docs/library-views.md) (Everything), [`library-grid-performance`](docs/library-grid-performance.md), [`scale-20k`](docs/scale-20k.md) (20,000+ links: parallel reads, the IndexedDB copy, deltas), [`import`](docs/import.md) (import, the shared search, the page key), [`tasks-view`](docs/tasks-view.md), [`space-page`](docs/space-page.md), [`journal-17b`](docs/journal-17b.md), [`mcp`](docs/mcp.md), [`mcp-auth`](docs/mcp-auth.md), [`mobile`](docs/mobile.md), [`vault-format`](docs/vault-format.md), [`backups`](docs/backups.md), [`database-migrations`](docs/database-migrations.md), [`security-audit`](docs/security-audit.md), [`v1-signoff`](docs/v1-signoff.md), [`browser-extension-plan`](docs/browser-extension-plan.md), [`extension-setup`](docs/extension-setup.md), [`extension-sync`](docs/extension-sync.md) (platform resync) |
| History | [`PRODUCT.md`](PRODUCT.md), [`DESIGN.md`](DESIGN.md) and [`GUI.md`](GUI.md) (the retired Pastel Sky look, tag `classic-design-final`), [`docs/ex_p02_prd.md`](docs/ex_p02_prd.md), [`JOYFUL_SYSTEMS.md`](JOYFUL_SYSTEMS.md) (the abstract brand design language, still the source for palette decisions) |
