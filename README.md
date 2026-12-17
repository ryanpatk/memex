# Hypergarden

This branch explores the Hypergarden web app. Use the layers button to browse decks, or choose **Add to To-Read** from a link’s menu. Existing integrations and package names retain their memex identifiers.

**The bookmark manager you wish you had, and a portable web context.** Save anything in about two seconds and find it in about ten; open a project's links together as tabs from any browser, even one you aren't signed in to (**decks**, with private read-only share links). **Everything** is one searchable view of every card and is home on every device; **decks** are the only way to organise, and making one takes a key (a deck follows a search, or holds what you picked by hand). Jots, notes and tasks are kinds of card, and Everything's Timeline layout shows them in time order with a composer. Captures arrive from the web app (installed on a phone, it's the main client), the iPhone app and its share sheet, a Chrome extension (including X bookmarks, Pinterest saves and YouTube likes), and AI agents over MCP, all in the Memory Cards design (big cards, few options). Everything can be exported as a plain Markdown vault you own.

## Start here

1. This README: what's in the repo and how to run it.
2. [`VISION.md`](VISION.md): the north star, principles and nouns.
3. [`ROADMAP.md`](ROADMAP.md) → “Where it stands”: done, next, skipped, open.
4. [`docs/DECISIONS.md`](docs/DECISIONS.md): what was decided, when and why.
5. [`AGENTS.md`](AGENTS.md): safety rules, working rules, checks and the repo map, for agents and people.

## What's in this repo

| Part | Where | Runs on |
| --- | --- | --- |
| Web app (React 19, Vite) | `src/` | Cloudflare Worker `memex` (static assets): https://memex.joyfulsystems.workers.dev, memoryextension.app |
| Shared logic (`@memex/core`) | `packages/core/` | imported by every client and memex-api |
| iPhone app (Expo) | `apps/mobile/` | Expo Go / dev build; TestFlight next |
| Capture API + hosted MCP server | `api/` | Cloudflare Worker `memex-api`: https://memex-api.joyfulsystems.workers.dev (`/api/*`, `/mcp`) |
| Link scraper: title, picture, and what the link says (a post's words, a page's excerpt) | `scraper/` | Cloudflare Worker `memex-scraper` (memex-api reaches it by service binding) |
| Chrome extension (MV3) | `extension/` | load unpacked from `extension/.output/chrome-mv3` |
| Database | `supabase/migrations/`, `supabase/tests/` | Supabase (Postgres + Auth + RLS), project `zwgotlojioprtjvrxltc` |

## Local setup

Needs Node 22+ (CI uses 22), npm, and for database work Docker Desktop and the Supabase CLI (`npx supabase@2`).

```bash
npm install                     # web app + packages/core (npm workspace)
(cd api && npm install)         # memex-api; also needed for the root test run (MCP SDK)
cp .env.example .env            # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, optional VITE_SCRAPER_URL
npm run dev                     # http://localhost:5173
VITE_MEMEX_FIXTURES=1 npm run dev   # or: the whole app on invented demo data, no account or .env needed
```

Checks (the same ones CI runs): `npm run typecheck && npm run lint && npm test && npm run build`, `(cd api && npx tsc --noEmit)`, `(cd extension && npm ci && npm run typecheck && npm run build)`, `(cd apps/mobile && npm run check && npm run check:release)`, and the headless-Chrome checks (`scripts/check-instant.mjs`, `check-capture.mjs`, `check-decks.mjs`, `check-open-all.mjs`, `check-density.mjs`, `check-everything.mjs`); the full list is in [`AGENTS.md`](AGENTS.md) §3. Database tests (pgTAP, against a throwaway local Postgres loaded with production's schema from a backup): `scripts/test-db.sh`.

iPhone app: `cd apps/mobile && npm install && npm run ios` (Expo Go; needs `apps/mobile/.env`) or `npm run fixtures` for demo data. Details: [`docs/mobile.md`](docs/mobile.md). Fuller setup notes, including GitHub OAuth: [`SETUP.md`](SETUP.md).

Production holds the owner's real data and there's no staging copy: read the **Safety rules** in [`AGENTS.md`](AGENTS.md) before running anything that writes, and label any test data `[test]`.

## Deploy

Each Worker deploys with Wrangler from its own folder (`npx wrangler login` once). Every deploy prints a version id; `npx wrangler deployments status` shows the live one.

| What | Command | Notes |
| --- | --- | --- |
| Web app (`memex`) | `npm run deploy` (repo root) | builds with `.env` + `.env.production`, uploads `dist/` (root `wrangler.jsonc`) |
| memex-api | `cd api && npm run deploy` | needs the `SUPABASE_SERVICE_KEY` secret once (`npx wrangler secret put SUPABASE_SERVICE_KEY`); rate limits and the scraper binding are in `api/wrangler.jsonc`. [`api/README.md`](api/README.md) |
| memex-scraper | `cd scraper && npm run deploy` | deploy before memex-api; origins in `ALLOWED_ORIGINS`. [`scraper/README.md`](scraper/README.md) |
| Database migrations | back up first (below), then `supabase db push` | additive only without Ryan's OK. [`docs/database-migrations.md`](docs/database-migrations.md) |
| Chrome extension | `cd extension && npm run build`, then load or ↻ reload `extension/.output/chrome-mv3` | [`docs/extension-setup.md`](docs/extension-setup.md) |
| iPhone app | TestFlight via EAS (not set up yet) | the checklist, including what Ryan provides: [`docs/mobile.md`](docs/mobile.md) → TestFlight checklist |

After deploying memex-api, `api/scripts/v1-smoke.ts` runs the whole capture → display → agent loop against production with `[test]` data and cleans up after itself (usage in its header).

## Backups and restore

`scripts/backup-supabase.sh` writes schema, data, roles, per-table row counts and checksums to `~/memex-backups/<UTC timestamp>/` (outside the repo, mode 700). It only reads, needs Docker running and a Supabase CLI login, and no database password. **Always take one before a migration**, then check it: `cd ~/memex-backups/<timestamp> && shasum -a 256 -c SHA256SUMS`.

Restore into a **new, empty** project or a local stack, never on top of live data: `psql --file roles.sql`, then `schema.sql` + `data.sql` in one transaction with `session_replication_role = replica`, then compare against `row-counts.txt`. The exact commands, a tested local restore drill, and how to restore a single table: [`docs/backups.md`](docs/backups.md).

Separately, the walk-away export writes everything (images included) as an Obsidian-ready Markdown vault, nightly at 03:30: `node scripts/export-vault.mjs` (default `~/memex-vault/`, `--out DIR` for elsewhere). Format: [`docs/vault-format.md`](docs/vault-format.md).

## Agent tokens and MCP

memex-api hosts an MCP server at `https://memex-api.joyfulsystems.workers.dev/mcp` (Streamable HTTP, stateless) so a Grok Bot, Claude Code, Cursor or any MCP client can read memex and, with a write token, store project context.

- **Create a token:** web app → Settings → **Agent tokens** → name it after the client (it shows in the Journal as "via <name>" and in the audit log), pick **Read only** or **Read & write**, pick an expiry, Create, Copy. It's shown once; memex stores only its SHA-256. From a terminal: `scripts/agent-token.mjs create --name … --scope read_write --expires 90d --out .env.agent` (needs the service-role key in the environment; see the script's header).
- **Scopes:** `read` sees the 7 read tools (`search`, `get_item`, `get_journal`, `list_spaces`, `space_overview`, `timeline_stats`, `get_images`). `read_write` also gets 6 write tools (`add_jot`, `save_link`, `create_note`, `create_task`, `append_to_note`, `propose_change`), which only add new items; any change to something that already exists arrives in your Inbox as a proposal. No tool deletes.
- **Revoke:** Settings → Agent tokens → Revoke (or **Revoke all agent tokens…**), or `scripts/agent-token.mjs revoke <id>` / `revoke-all`. It takes effect on the next request.
- **Connect a client:** send `Authorization: Bearer <token>`. Claude Code: `claude mcp add --transport http memex https://memex-api.joyfulsystems.workers.dev/mcp --header "Authorization: Bearer $MEMEX_AGENT_TOKEN"`. Grok via the xAI API: a remote MCP tool with `server_url` set to the endpoint and `authorization` set to the token. Cursor and the MCP SDK configs, the quick start for a Grok Bot that keeps project context, and troubleshooting: [`docs/mcp.md`](docs/mcp.md).
- **Limits and audit:** 600 requests a minute per IP, 60 per token, 64 KB bodies; every MCP call is logged without its content in `mcp_audit_log` (readable by you through RLS). The security model: [`docs/mcp.md`](docs/mcp.md) §4 and [`docs/security-audit.md`](docs/security-audit.md).

The Chrome extension uses a different kind of token (`mx_…`, Settings → **Access tokens**) for `/api/*`; neither kind works on the other's endpoints.

## Documentation

| Doc | Purpose |
| --- | --- |
| [`VISION.md`](VISION.md) | The north star (2026-12): a bookmark manager and a portable web context; principles, nouns, where it stands. The 2026-10 vision below it, as history |
| [`ROADMAP.md`](ROADMAP.md) | Where it stands (done, Milestones B2 to B4 and C next, later, skip, open items), then the destination: requirements, architecture, phases, releases (v1/v2), decisions 1–20 |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions since 2026-11-01, with why and what followed |
| [`AGENTS.md`](AGENTS.md) | For agents and people: safety rules, working rules, checks, deploys, repo map, architecture, data |
| [`CLAUDE.md`](CLAUDE.md) | Claude Code's entry point: imports `AGENTS.md`, plus skills and worktree notes |
| [`design/README.md`](design/README.md) | The current design: Memory Cards, density and work mode, phone first |
| [`design/memory-cards/`](design/memory-cards/) ([`README.md`](design/memory-cards/README.md), [`SHIPPED.md`](design/memory-cards/SHIPPED.md)) | Memory Cards' brief, mockups, coverage and what shipped. Every component in every state at `/styleguide` |
| [`CONTEXT.md`](CONTEXT.md) | Domain language (Everything, Card, Deck, Timeline, Jot, Post, Excerpt, Capture, Vault…) and the words to avoid |
| [`TODO.md`](TODO.md) | The working checklist, including the owner's pending steps |
| [`docs/decks.md`](docs/decks.md), [`docs/open-tabs.md`](docs/open-tabs.md) | Decks: the one kind (a rule + added − hidden, Freeze), making them with S and A, the decks made from spaces, Open all and what browsers do with it, density, private share links |
| [`docs/link-content.md`](docs/link-content.md) | Link content (Milestone B1): a saved post's words and author, a page's excerpt; where the text comes from, how it is stored, drawn, searched and fenced for agents |
| [`docs/instant-save.md`](docs/instant-save.md), [`docs/phone-web-app.md`](docs/phone-web-app.md), [`docs/ios-shortcut.md`](docs/ios-shortcut.md) | Instant saves; the installed phone web app; the iOS “Save to memex” Shortcut |
| [`docs/pinned-sites.md`](docs/pinned-sites.md), [`docs/spaces-row.md`](docs/spaces-row.md), [`docs/popovers.md`](docs/popovers.md) | Pinned sites; the spaces row (retired from the interface 2026-12-12; the drop tray now drops on decks); popovers |
| [`docs/v1-signoff.md`](docs/v1-signoff.md), [`docs/security-audit.md`](docs/security-audit.md) | What shipped in v1 and what was verified; the RLS, token and memex-api audit |
| [`docs/mcp.md`](docs/mcp.md), [`docs/vault-format.md`](docs/vault-format.md), [`docs/backups.md`](docs/backups.md), [`docs/mobile.md`](docs/mobile.md) | Agents over MCP; the walk-away vault; backups and restore; the iPhone app |
| [`docs/`](docs/) | The rest of the feature notes (`library-views.md` for Everything's bar, chips and layouts; `journal-17b.md` and `space-page.md`, now history; `tasks-view.md`, `library-grid-performance.md`, `database-migrations.md`, extension docs) |
| [`JOYFUL_SYSTEMS.md`](JOYFUL_SYSTEMS.md) | The brand's design language (palette, spacing, motion, sound) |
| History: [`PRODUCT.md`](PRODUCT.md), [`DESIGN.md`](DESIGN.md), [`GUI.md`](GUI.md), [`docs/ex_p02_prd.md`](docs/ex_p02_prd.md) | The original positioning, the classic Pastel Sky design (retired 2026-11-17; git tag `classic-design-final`, branch `archive/classic-design`) and the first PRD |
