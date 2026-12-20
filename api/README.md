# memex-api

Cloudflare Worker exposing a small capture API for the browser extension (and
any future client). Token-authenticated; today it writes through to Supabase
with a service-role key, and when the database migrates only this worker
changes — clients keep the same contract.

## Hosted MCP server (`/mcp`)

`POST /mcp` is memex's remote MCP server for agents (Grok Bots, Claude Code,
Cursor…): Streamable HTTP, stateless, read tools (`search`, `get_item`,
`get_journal`, `list_spaces`, `space_overview`, `timeline_stats`). It takes
**agent tokens** (`mxa_…`, table `agent_tokens`, made with
`scripts/agent-token.mjs`), never the extension's `mx_…` tokens, and has its
own scopes, per-token rate limit (`MCP_RATE_LIMITER`, 60/min) and audit log
(`mcp_audit_log`). Read tools for every token; write tools (`add_jot`,
`save_link`, `create_note`, `create_task`, `append_to_note`,
`propose_change`) for `read_write` tokens only, which add items or file Inbox
proposals and never delete. Everything about it, client config included:
`docs/mcp.md`; auth decisions: `docs/mcp-auth.md`. Smoke tests:
`node --env-file=../.env.agent scripts/mcp-smoke.mjs <url>/mcp` (reads) and
`scripts/mcp-write-smoke.mjs` (writes, `[test]` content).

`POST /agent-tokens` creates an agent token for the web app (Settings → Agent
tokens): auth is the app's Supabase session, checked by Supabase Auth; the
token is generated server-side, only its hash stored, the plaintext returned
once (`src/agentTokens.ts`).

## Deck share links

`POST /deck-shares` makes a private, read-only share link for one of your
decks (`src/deckShares.ts`); `GET /share/decks/<token>` is what the public
page at `/d/<token>` reads (`src/publicDeck.ts`). Made the same way as agent
tokens (Supabase session, token generated here, only its SHA-256 stored in
`deck_shares.token_hash`, plaintext returned once); listed and revoked in the
app through RLS. Details under Security model below.

## Routes

All `/api/*` routes require `Authorization: Bearer mx_…` (create tokens in memex under
**Settings → Access tokens**). Responses are `{ success: true, data }` or
`{ success: false, error }`.

| Route                      | Method | Body / result |
| -------------------------- | ------ | ------------- |
| `/api/share`               | POST   | `{ text?, url?, title?, client? }`: what the iOS “Save to memex” Shortcut shared (`src/share.ts`, `docs/ios-shortcut.md`). Read like the iPhone app's share sheet (core `parseSharedContent`): a link is captured as `/api/capture` does (`captured_by: share`; 201 new, 200 `duplicate: true`), text becomes a jot. Every answer, errors included, has a one-line `message` for the Shortcut to show |
| `/api/capture`             | POST   | `{ url, title?, description?, image?, favicon?, note?, source?, sourceId?, list? \| lists?, capturedBy?, client?, spaceId?, tagIds? }` → `{ link, duplicate, listsAdded, attached: { space, tags } }`: 201 when new, 200 with `duplicate: true` when the same item was already saved. Also takes `excerpt?`, `authorName?`, `authorHandle?` (below), `platformSavedAt?` (ISO, when it was saved on the platform: a new link's `created_at` and `platform_saved_at`; `savedAt?` is the older name for it, ignored for X) and `postedAt?` (ISO, when it was published: `posted_at`; an X post's comes from its id). An existing link keeps its own dates; the date columns are written only once the database has them (`docs/extension-sync.md` §4). **Answers as soon as the link is stored**; memex-scraper reads the page after the answer (see “Reading the page after the answer”) |
| `/api/capture/batch`       | POST   | `{ items: [capture body + position?] (1–25), run?: { startedAt?, orderBase? } }` → `{ inserted, skipped, errors, results: [{ index, status: inserted \| skipped \| error, id?, url?, listsAdded?, error? }], run }`: a resync from the extension (`captured_by: resync`). Deduped like a capture; an existing link is never changed except for a new list; one INSERT; **no page reads behind it** (no `waitUntil`, no scraper). Body up to 256 KB. `docs/extension-sync.md` §2 |
| `/api/links/:id`           | DELETE | undo a capture (the token's user only); 404 if there's nothing to delete |
| `/api/links/:id/spaces`    | POST   | `{ spaceId }` → file a saved link into a space (idempotent) |
| `/api/lookup?url=`         | GET    | `{ found: false }` or `{ found: true, link }`, read-only, same matching as capture |
| `/api/spaces`              | GET    | `[{ id, name }]` |
| `/api/tags`                | GET    | `[{ id, name }]` |
| `/deck-shares`             | POST   | **Supabase session**, not an `mx_` token. `{ deckId, label?, expiresInDays? }` (`label` ≤ 80 characters, blank → none; `expiresInDays` 7 · 30 · 90, default 30, `null` never expires) → 201 `{ token, share: { id, deck_id, label, created_at, expires_at, revoked_at, last_viewed_at } }`, `Cache-Control: no-store`; the token (`mxd_…`) is shown only here. 404 for a deck that isn't yours; 409 at 5 live shares per deck or 50 per user; rate-limited per user (`RATE_LIMITER`) |
| `/share/decks/<token>`     | GET    | **Public**, no auth. `{ name, links: [{ title, url, favicon_url }] }` (200), or the same 404 `{ success: false, error: "Not found" }` for anything else |

A `link` is `{ id, url, title, description, favicon_url, preview_image_url,
source, source_id, lists, captured_by, captured_client, url_key, created_at,
excerpt, content_meta, content_status, content_fetched_at }`. In a capture's
answer a new link has `content_status: "pending"` and whatever title the
client sent (often none yet).

**Capture fields** (vocabulary in `CONTEXT.md` → Sources):

- `source`: `x` · `pinterest` · `youtube` · `web`. The server works it out from
  the URL; a value the client sends must agree. v0.2 tags (`x:bookmark`,
  `pinterest:save`, `extension`) are still accepted and translated.
- `sourceId`: the post / pin / video id. Must match the URL.
- `list` / `lists`: `bookmarked` · `saved` · `liked`. Merged into an existing link.
- `capturedBy`: `extension` · `resync` · `share` · `api` (default `api`). `app`
  and `agent` are set by servers, never claimed by a client.
- `client`: free-form client name, e.g. `memex-extension/0.3.0`.
- `excerpt`: what the saved thing says, read by the client where it was saved
  (the extension sends a post's text). Plain text, tidied and capped at 4,000
  characters; anything that isn't a string is a 400. Stored as the link's
  excerpt with `content_meta.source: "extension"` and sent to the scraper as
  `known.text`. It is not the description: `note` / `description` stay the
  person's own words.
- `authorName`, `authorHandle`: who wrote it, when the client could see that.
  A handle that doesn't look like one (letters, digits, `_`, up to 15) is
  dropped; the capture still goes through.
- `spaceId`, `tagIds`: UUIDs, checked for ownership before anything is written
  (404 if not the user's). Applied to duplicates too.

**Dedupe**, in order: the same `(source, source_id)` (unique in the database),
the same item under another URL (`twitter.com/i/web/status/1` ≡
`x.com/a/status/1`; `youtu.be/ID` ≡ `watch?v=ID` ≡ `/shorts/ID`), then the same
normalized URL (no scheme, `www.`, trailing slash, fragment or tracking
parameters like `utm_*` / `fbclid`). Platform items are stored at their
canonical URL. Links saved before 2026-11-01 have no `source_id`/`url_key`
and are still matched by URL.

## Code layout

- `src/index.ts`: routing, auth, rate limit, error mapping
- `src/db.ts`: PostgREST client and `userScope(db, userId)`, the one door to
  user data: it adds `user_id=eq.<token's user>` to every read, update and
  delete and stamps `user_id` on every insert
- `src/store.ts`: the `CaptureStore` adapter over `userScope`
- `src/scraper.ts`: `scrapeContent`, the one request to memex-scraper (`POST /api/scrape` with `{ url, known? }`, 9 s, never throws)
- `src/mcp/fence.ts`: fetched text in MCP results is fenced as untrusted (`docs/mcp.md` → Security model)
- `src/deckShares.ts`, `src/publicDeck.ts`: deck share links (making one; the
  public read). The public JSON's shape is core's `toPublicDeck`
  (`packages/core/src/decks.ts`)
- `src/mcp/`: the MCP endpoint (`handler.ts`: auth → rate limit → MCP SDK →
  audit), agent-token auth (`auth.ts`), the tools and their scopes
  (`tools.ts`) and the `AgentReadStore` over `userScope` (`store.ts`). The
  read logic itself (validation, caps, keyset paging) is `@memex/core/agent`
- The rules themselves (identify, normalize, validate, dedupe) are
  `@memex/core/capture` (`packages/core/src/capture/`), so the hosted MCP
  server's write tools call the same `createCaptureService`
- Tests: `src/**/*.test.ts`, run by the root `npm test` (install `api/` first:
  the MCP tests import the SDK from `api/node_modules`)

## Deploy

```bash
cd api
npm install
npx wrangler login                          # once
npx wrangler secret put SUPABASE_SERVICE_KEY # paste the service-role key
npm run deploy                              # → https://memex-api.<account>.workers.dev
```

### Reading the page after the answer

A capture (`/api/capture`, `/api/share`, the MCP `save_link` tool) no longer
waits for memex-scraper. The link is inserted with what the client sent and
`content_status: 'pending'`, the answer goes out, and the read runs behind it
in `ctx.waitUntil` (core `capture/enrich.ts`, `createLinkEnricher`):

1. One `POST /api/scrape` to memex-scraper with `{ url, known? }` (`known` =
   the excerpt and author the client sent). 9 s at most; no retry.
2. The link is read again, then written once: `excerpt`, `content_meta`
   (`fetched_by: "api"` or `"mcp"`, `attempts`), `content_status`
   (`done` · `skipped` when the page has nothing to read · `failed`),
   `content_fetched_at`; and `title`, `description`, `favicon_url`,
   `preview_image_url` **only where the link has none**. Nothing a person or
   a client wrote is replaced, and an avatar is never stored as the picture.
3. No answer from the scraper → `failed`, `attempts` + 1; text the client
   sent is kept (`done`, source `extension`). The whole job is in a
   try/catch: it can't change the capture's answer, and it logs a status or
   an error name only (never the URL, a token or fetched text).

Saving something that is already saved: a link that is `done` is not read
again; one that never got its text (an older row, `pending`, `failed`) gets
one more read, and an `excerpt` sent now fills an empty one. A failed read
otherwise stays `failed` until Milestone B2's retry. The `links` table has an
`updated_at` trigger, so this write bumps `updated_at` (the web app's own
quiet update doesn't go through here).

Because the answer no longer waits, a new link's `title` in the answer is
what the client sent, or null: `/api/share` then names the site in its
message (“Saved to memex: example.com”).

memex-scraper is reached
through the `SCRAPER` **service binding** in `wrangler.jsonc` (deploy
`scraper/` first). Don't swap it for a URL fetch: Cloudflare refuses a
Worker's fetch to another Worker's `workers.dev` URL on the same account
(`error code: 1042`), which silently left every capture unscraped until
2026-11-02. `SCRAPER_URL` is only the fallback for local dev; failed scrapes
are logged (`npx wrangler tail`). Apply the token table first:

```bash
supabase db push   # applies api_tokens, links.source and capture provenance migrations
```

Deck share links need the `decks` migration (`20261212120000_add_decks.sql`)
and the `SHARE_RATE_LIMITER` binding (`ratelimits` in `wrangler.jsonc`,
namespace `1004`), which `npm run deploy` creates; nothing else to set up.

## Local dev

```bash
npm run dev   # http://localhost:8788 — still talks to the production database,
              # so label anything you create with [test] (AGENTS.md → Safety rules)
# secrets for dev go in api/.dev.vars (gitignored):
#   SUPABASE_SERVICE_KEY=...
curl -X POST http://localhost:8788/api/capture \
  -H "Authorization: Bearer mx_..." -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}'
```

## Security model

- Tokens are 256-bit random values; only their SHA-256 hash is stored
  (`api_tokens` table). Revocation = deleting the row (Settings UI).
- The service-role key exists only as a Cloudflare secret — never in the repo
  or any client.
- The service role bypasses RLS, so every user-data query goes through
  `userScope` (`src/db.ts`), and join rows (space membership, tags) are only
  written after both ids are ownership-checked.
- Every id that reaches a filter is validated first: UUIDs for links, spaces
  and tags; platform patterns for source ids; tokens must look like `mx_…`
  before they're hashed and looked up.
- Bodies over 64 KB get `413` on every route (`/agent-tokens` and `/deck-shares`: 4 KB). The
  cap counts bytes as the body streams in (`src/limits.ts`), so a request
  without or lying about `Content-Length` can't make the Worker buffer more.
- Two rate-limit layers, both Workers rate limiting bindings (`ratelimits` in
  `wrangler.jsonc`): every route is limited to 600 requests a minute **per
  client IP before any token lookup** (`IP_RATE_LIMITER`), so floods of bad
  tokens never reach the database; then each token gets about 120 a minute
  on `/api/*` (`RATE_LIMITER`) and 60 on `/mcp` (`MCP_RATE_LIMITER`). Counts
  are per Cloudflare location and approximate: a brake, not a quota. Over the
  limit → `429` with `Retry-After: 60`. `/deck-shares` uses `RATE_LIMITER`
  per user; the public `/share/decks/<token>` has its own `SHARE_RATE_LIMITER`
  (30 a minute per IP). Why the binding rather than a Durable
  Object or KV counter: `src/limits.ts`.
- The database backs all of this up: since migration
  `20261104120000_same_owner_checks.sql`, a trigger refuses any row that
  points at another user's space, tag, project, token or item, even from the
  service role (`docs/security-audit.md`).
- Database errors are logged and returned as a generic 502, never echoed.
- `/mcp`: agent tokens are checked for revocation and expiry on every
  request, tools are filtered by scope, and every message is audited without
  its content. Details: `docs/mcp.md` → Security model.
- Deck share links (`/share/decks/<token>`, the only unauthenticated route):
  - What's exposed: the deck's name and, in order, each link's title (its
    host when it has none), URL and icon: exactly `{ name, links: [{ title,
    url, favicon_url }] }`, built field by field by core's `toPublicDeck`.
    Only `http(s)` URLs and icons; `javascript:`, `data:` and the like are
    dropped. Every query names its columns, and nothing but those three
    fields and the name leaves the Worker. At most 500 links
    (`MAX_SHARED_LINKS`).
  - A deck with a rule (matches + added by hand − hidden) is worked out in
    the Worker on each view with core's `createDeckIndex`, the code the app
    uses, so the share shows the deck's current links in the app's order
    (notes and tasks are never shared). For that it reads the owner's links
    (id, url, title, description, icon, source, saved date; spaces and tags
    only as embeds under those links, only when a rule asks), the deck's
    rows, and the owner's other decks only when the rule names a deck or
    asks “in a deck”. The rule, the hidden rows and the deck's colour are
    never in the answer; a hidden row is never shown. A hand-picked deck
    reads its own rows and nothing else. Saved-date words in a rule use UTC
    days here. Needs `deck_links.hidden` (migration `20261213120000`) in the
    database before this Worker is deployed.
  - Tokens are `mxd_` + 256 random bits; only the SHA-256 is stored and
    looked up, and the token is never logged. A malformed token is refused
    before any database call. Every read after the share lookup is scoped to
    the share's owner (`user_id=eq.<owner>` on the deck, its rows and the
    embedded links) on top of the same-owner triggers.
  - Every failure answers the same 404 (status, body and headers): unknown,
    malformed, revoked or expired token, deleted deck, and database errors
    (logged, but a 502 would tell a prober which tokens got further).
  - Nothing is cached: revoking a share or taking a link out of the deck
    takes effect on the next view.
  - Headers on every answer: `X-Robots-Tag: noindex, nofollow`,
    `Referrer-Policy: no-referrer`, `Cache-Control: no-store`,
    `X-Content-Type-Options: nosniff`, `Access-Control-Allow-Origin: *` with
    `GET, OPTIONS` and no credentials. Other methods (HEAD too) get 405.
  - Rate limits: the per-IP limiter first, then `SHARE_RATE_LIMITER`, 30
    requests a minute per IP, before any lookup (429 with `Retry-After: 60`).
    Guessing a 256-bit token is hopeless anyway; this keeps guessing from
    becoming database load.
  - `last_viewed_at` is updated at most once a minute per share, in the
    background (`waitUntil`); a failure never affects the answer.
