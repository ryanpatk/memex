# memexd — the plain Go backend

HyperGarden's own backend, replacing Supabase's REST API one phase at a time: Go (stdlib `net/http` with 1.22+ routing), `pgx/v5`, `sqlc`, `goose`, hosted on Render, on Supabase's Postgres through Phase 5. Built-in Go sessions (closed sign-up) come later; until then it accepts the Supabase access token the apps already hold.

**Phases 0–2 are done: the schema baseline, the read- and write-side `/v1` API, memex-api's routes and `/mcp`, and the page read on River. Phase 3 is prepared, not deployed: the web app can be built against memexd, and `render.yaml` describes the staging service.** `createSupabaseRepository` is still the default everywhere.

| Path | What |
| --- | --- |
| `cmd/memexd` | The server: env config, a pgx pool (UTC, 15 s statement timeout), `/healthz`, `/readyz`, graceful shutdown |
| `cmd/devseed` | Writes the synthetic fixtures into a database on this machine (refuses any other host) |
| `internal/http` | Router, middleware (request id, one JSON log line per request, recover, CORS, bearer auth), the `/v1` handlers. Package `httpapi` |
| `internal/auth` | Token verification (Supabase JWT by HS256 secret and/or JWKS; test tokens outside production), the request's user, `UserTx` (`SET LOCAL` user + role per transaction) |
| `internal/memexapi` | memex-api's routes (`/api/*`, `/mcp`, `/agent-tokens`, `/deck-shares`, the `/share/decks/` hook), mounted beside `/v1` |
| `internal/pgstore` | The capture, agent (MCP) and token stores over sqlc, through `auth.UserTx` or, where no policy lets a user act, `auth.ServiceTx` |
| `internal/ratelimit` | In-memory fixed-window rate limits (per instance, fail open) |
| `internal/store` | sqlc-generated queries (`sqlc generate`; don't edit) and the `$user_id` guard test |
| `internal/pgjson` | Timestamps written exactly as PostgREST writes them |
| `internal/fixtures`, `internal/testdb` | Synthetic data for two users; a throwaway database per integration test |
| `db/migrations` | goose migrations; `0001_baseline.sql` is production's schema |
| `db/queries` | The SQL sqlc compiles |
| `scripts/` | `baseline_from_dump.py`, `check_baseline.sh`, `parity.sh`, `worker_parity.sh`, `staging-smoke.sh` |

## Schema baseline (Phase 0)

`db/migrations/0001_baseline.sql` is the **true production schema**, generated from a read-only `supabase db dump` (`scripts/backup-supabase.sh`) by `scripts/baseline_from_dump.py`, which reads only `schema.sql`. It includes what the repo's `supabase/migrations` never recorded (tags, `links.tag_id`, their policies and indexes): 23 tables, 88 B-tree indexes (61 named, 27 from primary keys and unique constraints), 27 triggers, 10 functions, 82 policies, RLS on every table, and the grants.

Dropped as Supabase-only: `pg_stat_statements`, `supabase_vault`, the `supabase_realtime` publication, `COMMENT ON SCHEMA public`, every `OWNER TO "postgres"` and the grants to the `postgres` role (the role running the migration owns what it makes). Added, each a no-op where the real thing exists:

- roles `anon`, `authenticated`, `service_role` (NOLOGIN), created if absent;
- schema `auth` with a minimal `auth.users (id, email, created_at)`, only when there is no `auth.users` (a Supabase project's `postgres` role can't create anything in `auth`): every `user_id` references it and `record_link_deletion` reads it;
- **`auth.uid()`**, created only when none exists: Supabase's own definition (`request.jwt.claim.sub`, then `request.jwt.claims ->> 'sub'`) falling back to `app.current_user_id()`. *Choice:* keep the 82 policies byte-for-byte as production has them (all call `auth.uid()`) rather than rewriting them to `app.current_user_id()`, so the baseline diffs clean against production and the same policies hold on Supabase and on plain Postgres;
- **`app.current_user_id()`**: `current_setting('app.user_id', true)` as a uuid, NULL when unset.

**Check it:** `scripts/check_baseline.sh ~/memex-backups/<stamp>/schema.sql` replays the baseline from nothing with goose in a Postgres 17 container, loads the backup's `schema.sql` into a second database beside it, and diffs `pg_dump -s -n public` of the two. Result on the 2026-12-25T002303Z backup: identical, apart from the four grants to `postgres` listed above. `LOCAL_PG_URL=...` also replays it on a local server (checked on Homebrew Postgres 14.13).

**Never run the baseline against production**: it already has this schema. When memexd takes over migrations there, mark version 1 applied instead (`goose` creates `public.goose_db_version`; insert version 1 by hand after a backup). The Down migration refuses to run.

## The read API (Phase 1)

Every `/v1` route needs `Authorization: Bearer <token>`. Lists answer `{"items": [...]}`; rows have the same fields, values and order as the Supabase adapter's (`packages/core/src/supabase/*.ts`), timestamps included (`2026-01-02T03:04:05.12+00:00`).

| Route | Repository method |
| --- | --- |
| `GET /v1/counts` | `counts.get` in one query (the adapter made five) |
| `GET /v1/links` | `links.getAll`, `getByIds`, `getDelta`, `getByTag`, `getByProject(s)`: keyset pages, see below |
| `GET /v1/links/{id}` | `links.getById` (404 → null) |
| `GET /v1/link-deletions?since=` | `getDelta`'s tombstones, keyset pages on `(deleted_at, id)` |
| `GET /v1/notes`, `/tasks`, `/jots`, `/saved-views`, `/tags`, `/spaces`, `/projects` | the `getAll`s (notes with `note_tags`, tasks with `task_tags`, projects with `links: [{count}]`) |
| `GET /v1/tags/{id}`, `/tags/{id}/usage`, `/spaces/{id}`, `/projects/{id}` | `getById`, `getUsageCount` |
| `GET /v1/spaces/{id}/links`, `/space-links`, `/space-notes`, `/space-tasks` | `spaceLinks.getBySpace`, the `listMembership`s |
| `GET /v1/decks`, `/decks/{id}/links`, `/deck-links`, `/deck-shares` | decks, one deck's links (by place), all deck links, shares |
| `GET /v1/api-tokens`, `/agent-tokens`, `/inbox-proposals` | tokens (never a hash), pending proposals |

**`GET /v1/links`** takes `order` = `created` (default: `created_at` newest first, then id; a NULL `created_at` first, as PostgREST sorts it), `changed` (`changed_at` newest first) or `manual` (`order_index`, NULLs last); `limit` (1–5000, default 1000); `cursor` (opaque, from `next_cursor`, bound to its `order`); filters `ids` (comma-separated, ≤1000), `tag_id`, `project_id` (repeatable), `changed_since` (ISO time); `include_total=1` adds `total` to the first page. Each row is `LINK_COLUMNS` + `changed_at` + `tag` + `link_tags` (with their `tag`).

## The write API (Phase 2)

Every write method of the Repository, behaving as the Supabase adapter's does (`packages/core/src/supabase/*.ts`). Each request is parsed first (JSON only, unknown fields → 400, 1 MiB; 16 MiB for `links/batch` and deck rows; ids must be UUIDs), then runs as **one read-write transaction** as the caller (`auth.UserTx.Write`), so a request is all-or-nothing. A create answers **201** with the row, or **200** with the row already saved when a retry sends an id it already made; an update answers **200** with the whole row, as PostgREST's `.select().single()` gives it; everything else answers **204**. A row that isn't the caller's is **404**, never 403. Deleting or removing something that isn't there (or isn't yours) is 204, as a Supabase delete is.

| Route | Body | Repository method |
| --- | --- | --- |
| `POST /v1/links` | `CreateLinkData` | `links.create`: the Library project when none is given (found or made), on top of its order (`min − 1`) unless `order_index` is given |
| `POST /v1/links/batch` | `{"rows": [CreateLinkData & {id}]}` | `links.createMany`: every row needs an id; a row sent before is left as it is; `order_index` 0 unless given |
| `PATCH /v1/links/{id}` | `UpdateLinkData` | `links.update` |
| `DELETE /v1/links/{id}` | — | `links.delete` (the `record_link_deletion` trigger keeps the tombstone deltas read) |
| `POST /v1/links/reorder` | `{"links": [{id, order_index}]}` | `links.reorder` (other users' ids are ignored) |
| `PUT /v1/links/{id}/tags` | `{"tag_ids": [...]}` | `links.setTags`: replaces them; the first is also `links.tag_id` (none: NULL) |
| `POST /v1/notes`, `PATCH`/`DELETE /v1/notes/{id}`, `PUT /v1/notes/{id}/tags` | `CreateNoteData`, `UpdateNoteData`, `{"tag_ids"}` | `notes.*` |
| `POST /v1/tasks`, `PATCH`/`DELETE /v1/tasks/{id}`, `PUT /v1/tasks/{id}/tags` | `CreateTaskData`, `UpdateTaskData`, `{"tag_ids"}` | `tasks.*`; a new task goes on top unless `order_index` is given |
| `POST /v1/tags`, `PATCH`/`DELETE /v1/tags/{id}` | `{name, color}`, `{name?, color?}` | `tags.*`; a delete first takes the tag off every link (`tag_id` and `link_tags`) |
| `POST /v1/jots`, `PATCH`/`DELETE /v1/jots/{id}` | `CreateSelfMessageData`, `{body?, profile_id?}` | `jots.*` (only the text and where it lives change) |
| `POST /v1/spaces`, `PATCH`/`DELETE /v1/spaces/{id}` | `{id?, name, color?}`, `{name?, color?, position?, hidden?}` | `spaces.*` |
| `POST /v1/spaces/{id}/links` · `/notes` · `/tasks` | `{"link_ids"}` · `{"note_ids"}` · `{"task_ids"}` | `spaceLinks.addLinks` and the others: after the space's last, skipping ones already in it; the space and every item must be yours (404) |
| `DELETE /v1/spaces/{id}/links/{itemId}` · `/notes/…` · `/tasks/…` | — | `removeLink`, `removeNote`, `removeTask` |
| `PATCH /v1/spaces/{id}/links/{itemId}/pin` | `{is_super_favorite, pin_position?}` | `spaceLinks.setSuperFavorite` (`pin_position` left out keeps its value) |
| `POST /v1/saved-views`, `PATCH`/`DELETE /v1/saved-views/{id}` | `CreateSavedViewData`, `UpdateSavedViewData` | `views.*` |
| `POST /v1/decks`, `PATCH`/`DELETE /v1/decks/{id}` | `CreateDeckData`, `UpdateDeckData` | `decks.*`: `kind` follows the rule (`deckKindFor`, ported to Go and checked against the TypeScript); a given `created_at` is also `updated_at`; `layout` defaults to `{}` |
| `POST /v1/decks/{id}/links` | `{"rows": [{id?, link_id, position, hidden?}]}` | `deckLinks.add` (a link already in the deck is left as it is) |
| `PATCH /v1/decks/{id}/links` | `{"moves": [{link_id, position, hidden?}]}` | `deckLinks.reorder`, in one transaction |
| `DELETE /v1/decks/{id}/links/{linkId}` | — | `deckLinks.remove` |
| `POST /v1/deck-shares/{id}/revoke` | — | `deckShares.revoke` (once; the first time stays) |
| `POST /v1/api-tokens`, `DELETE /v1/api-tokens/{id}` | `{name, token_hash}` | `apiTokens.*`; the hash is stored and never sent back |
| `POST /v1/agent-tokens/{id}/revoke`, `POST /v1/agent-tokens/revoke-all` | — | `agentTokens.revoke`, `revokeAll` → `{"count": n}` |
| `POST /v1/inbox-proposals/{id}/decide` | `{"status": "applied" \| "rejected"}` | `proposals.decide`: only a pending one; otherwise 409 `already_decided` |
| `POST /v1/projects`, `PATCH`/`DELETE /v1/projects/{id}` | `CreateProjectData`, `UpdateProjectData` | `projects.*` (legacy) |

**PATCH** is presence-aware: a key left out keeps the column, a key sent as `null` sets NULL (as PostgREST's PATCH does), and only the fields of that `Update…Data` are accepted (`user_id`, `id`, … → 400). An empty object answers the row unchanged.

**Errors** are `{"error": {"code", "message"}, "request_id"}`. When Postgres refuses a write, `code` is its SQLSTATE, as PostgREST passes it on: `23505` (unique) and `23503` (foreign key) → 409; `23502`, `23514`, `22…` and `P0001` (not null, check, bad value, a trigger's raise) → 400; `42501` (RLS, or the same-owner triggers: a deck link to someone else's link, a link in someone else's project) → 403. The message is Postgres' own, never its detail (which can quote values). A create whose id is someone else's is 409 `23505`, and says nothing about their row.

Writes are SQL with `CASE WHEN @set_<col> THEN … ELSE <col> END` for each patchable column (never SQL built at run time). The guard test also covers writes: every `INSERT` into a user-owned table takes `user_id` from `$user_id`, every `UPDATE`/`DELETE` filters on it (or, for a join table, on an owned parent), no `UPDATE` assigns `user_id`, and an `ON CONFLICT DO UPDATE` re-checks the owner.

## memex-api's routes (Phase 2)

memexd also serves what the memex-api Worker (`api/src`) serves, at the same paths with the same bodies, status codes and messages (`internal/memexapi`, stores in `internal/pgstore`, SQL in `db/queries/memexapi.sql` and `agent.sql`):

| Route | Auth | |
| --- | --- | --- |
| `POST /api/share` | `mx_` token | the iOS Shortcut: a link through capture (201 new, 200 “Already in memex”), anything else a Home jot; every answer has a `message` |
| `POST /api/capture` | `mx_` token | one link (201, or 200 `duplicate: true`); the page read behind it goes to the `Enqueuer` |
| `POST /api/capture/batch` | `mx_` token | a resync, at most 25 items, 256 KB, one transaction, no page reads |
| `DELETE /api/links/{id}`, `POST /api/links/{id}/spaces` | `mx_` token | undo a capture (tombstone by trigger); file a saved link |
| `GET /api/lookup?url=`, `/api/spaces`, `/api/tags` | `mx_` token | |
| `POST /mcp` | `mxa_` agent token | `internal/mcp` over Postgres; a read token gets no write store; audit rows and `last_used_at` after the reply |
| `POST /agent-tokens`, `POST /deck-shares` | the app's session | mint a token / share link (shown once, `Cache-Control: no-store`); the session is checked by the same verifier as `/v1` |
| `GET /share/decks/<token>` | none | the public deck (`internal/decks`, store `pgstore.ShareStore`): the token's hash is looked up in `auth.ServiceTx`, the deck read as its owner in `auth.UserTx`; every failure is the same 404 |

Order and answers follow `api/src/index.ts`: a per-IP brake on every non-`OPTIONS` request before any database work (429 in each route's shape), then the route; an unknown or missing `mx_` token is 401, a failed lookup 502 `Auth backend unavailable`, a per-token 429, 413 over 64 KB, a capture error its own status, anything else 502 `memex couldn’t complete that request`. These routes keep the Worker's wide-open CORS (`*`): `CORS_ALLOWED_ORIGINS` applies to `/v1` and health only.

**Two ways into the database.** Everything a user may do runs in `auth.UserTx` under RLS, as `/v1` does. `auth.ServiceTx` (`SET LOCAL ROLE service_role`, `DB_SERVICE_ROLE`) is used only where the Worker used the service key because no policy lets a user act: looking a token up by its hash before the user is known (`LookupAPITokenByHash`, `LookupAgentTokenByHash`), writing `last_used_at` on `api_tokens` and `agent_tokens`, `mcp_audit_log` rows, `agent_write_keys`, and the `inbox_proposals` an agent files. Those queries still carry `user_id = $user_id` and pass the guard test; the two hash lookups are the only exception, listed in it by name. memexd's login role must therefore be a member of both `authenticated` and `service_role`.

**Differences from the Worker:** rate limits are per instance and in memory (Cloudflare's are per location, eventually consistent; both fail open); the session for `/agent-tokens` and `/deck-shares` is verified locally, not by calling `/auth/v1/user` (so an auth outage is a 401, not a 502); the client address also falls back to the last `X-Forwarded-For` entry and the connection's address; paths outside `/api/`, `/mcp`, `/agent-tokens`, `/deck-shares` and `/share/decks` are `/v1`'s 404 instead of a token check; agent reads skip rows without `created_at` and order memberships and tags by `created_at, id`; `/api/spaces` and `/api/tags` break name ties by id.

### Jobs (River)

The page read behind `POST /api/capture`, `/api/share` and MCP `save_link` is a River job (`internal/jobs`, job kind `fetch_link_content`), not the Worker's `ctx.waitUntil`. The job carries only the user's id, the link's id and the URL, and runs `capture.NewEnricher` against a store scoped to that user (`pgstore.DB.Capture(userID)`, `auth.UserTx`), so it reads and writes nothing of anyone else's. One job per user and link while one is pending (unique by args); up to 3 attempts, retrying only a scraper that didn't answer, then `content_status = failed`. `content_meta.fetched_by` says who asked (`api` or `mcp`). Tests run against an `httptest` stub scraper; `JOBS_TEST_RETRY_DELAY` swaps River's backoff (about 1 s, then 16 s) for a fixed wait, in development and test only.

River's tables live in their own schema (`river`, `RIVER_SCHEMA`), created only by `cmd/rivermigrate`: memexd never migrates on start, and nothing outside that schema is touched. Strictly additive; back up first (AGENTS.md §1):

```bash
go run ./cmd/rivermigrate status        # read-only
go run ./cmd/rivermigrate plan          # read-only: what up would run
go run ./cmd/rivermigrate up --yes      # apply (or RIVER_MIGRATE_CONFIRM=1)
go run ./cmd/rivermigrate sql           # the SQL, as kept for review in db/river/0001_river.sql
```

memexd's login role needs `USAGE` and the table rights on that schema (the migrating role owns it). Without `SCRAPER_URL` no River client starts and captures stay `pending`.

### `$user_id` and RLS

Two independent layers keep a user to their own rows:

1. **The query.** Every query in `db/queries` names `<alias>.user_id = sqlc.arg(user_id)` for each user-owned table it reads; join tables without a `user_id` (`link_tags`, `profile_links`, …) are read only through their owner with that predicate. `internal/store/queries_guard_test.go` parses every query and every table in the baseline and fails the build otherwise (and proves it catches the mistakes it exists for).
2. **RLS, as a backstop.** Each read is one `READ ONLY` transaction, each write one read-write transaction, (`auth.UserTx`) that sets, transaction-locally, `app.user_id`, `request.jwt.claim.sub` and `request.jwt.claims` (so both the shim and Supabase's own `auth.uid()` see the user), then `SET LOCAL ROLE authenticated` (`DB_RLS_ROLE`), a role that owns nothing and can't bypass RLS. Everything resets at commit, so a pooled connection carries nothing to the next request. The integration tests prove each layer alone isolates users (a query with the other user's id inside a user's transaction returns nothing; the superuser, which bypasses RLS, still gets only the predicate's rows; an `UPDATE` or `DELETE` with no `user_id` filter at all, run as user B inside `UserTx.Write`, touches none of A's rows; the same-owner triggers refuse B's deck pointing at A's link) and that nothing leaks past commit.

memexd should log in as its own role that is a member of `authenticated` and `service_role` (for `auth.ServiceTx` only), not a superuser.

### Auth

`SUPABASE_URL` gives the JWKS address (`/auth/v1/.well-known/jwks.json`, ES256/RS256) and the issuer; `SUPABASE_JWT_SECRET` adds the legacy HS256 secret. A token must carry `aud` and `role` = `authenticated`, a UUID `sub`, an `exp`, and (when known) the project's `iss`; `alg: none`, symmetric keys from a JWKS, anon and service-role keys are all refused. `AUTH_TEST_TOKENS` (`token=user-uuid,…`, each token ≥16 characters, compared as SHA-256 digests in constant time) is refused when `APP_ENV` is `staging` or `production`.

### Configuration

| Variable | |
| --- | --- |
| `DATABASE_URL` | required; never logged |
| `PORT` | default 8080 |
| `APP_ENV` | `development` (default), `test`, `staging`, `production` |
| `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_SECRET` | token checking (at least one way to sign in is required; production needs the issuer) |
| `AUTH_TEST_TOKENS` | development and test only |
| `DB_RLS_ROLE` | default `authenticated`; `none` turns the role switch off |
| `DB_SERVICE_ROLE` | default `service_role`: what `auth.ServiceTx` switches to; `none` keeps the login role |
| `RATE_LIMIT_IP_PER_MIN`, `RATE_LIMIT_TOKEN_PER_MIN`, `RATE_LIMIT_MCP_PER_MIN`, `RATE_LIMIT_SHARE_PER_MIN` | defaults 600, 120, 60, 30 (the Worker's); `0` turns one off |
| `SCRAPER_URL` | memex-scraper, for the page read behind a capture; empty leaves River off (nothing enqueued) |
| `RIVER_SCHEMA` | default `river` |
| `JOBS_TEST_RETRY_DELAY` | a fixed wait between a job's attempts, such as `100ms` (`worker_parity.sh`); development and test only |
| `DB_MAX_CONNS` | default 10 |
| `CORS_ALLOWED_ORIGINS` | comma-separated; never `*` |
| `LOG_LEVEL` | `debug`, `info` (default), `warn`, `error` |

## The TypeScript adapter

`createHttpRepository({ baseUrl, getAccessToken, auth })` (`@memex/core/http`) implements every Repository read and write over memexd. `auth` is passed through (Supabase's, for now). `getAccessToken` is asked before every request, so a refreshed token is used from the next one on and nothing is sent once signed out. Errors are `HttpRepositoryError` with `status` and `code` (Postgres' SQLSTATE for a refused write), so `isTransientError` treats 408/429/5xx as passing and `isUniqueViolation` sees `23505` as it does from PostgREST; `proposals.decide` throws the Supabase adapter's “This proposal was already decided”. Empty batches (`createMany`, `reorder`, `addLinks`, `deckLinks.add`, …) return without a request, as the Supabase adapter's do.

### The web app on memexd

Two variables, read when the web app is built, point it at memexd instead of Supabase. Unset, nothing changes.

```bash
VITE_API_BACKEND=go VITE_GO_API_URL=http://localhost:8080 npm run dev -- --port 5180
VITE_API_BACKEND=go VITE_GO_API_URL=https://memexd-staging.onrender.com npm run build
```

- **Sign-in stays Supabase's**, so `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are still needed, and must name the project memexd's `SUPABASE_URL` names. `createAccessTokenReader` (`@memex/core/supabase`) gives the session's token for each request; when a refresh can't reach Supabase the request fails as offline (kept and retried), not as signed out.
- **A half-made setting stops the app** with a message naming the variable (`src/config.ts` `readApiBackend`): no URL, an unknown `VITE_API_BACKEND`, a URL with a path, or `http://` anywhere but this machine. It never falls back to Supabase, so a staging build can't quietly write to production.
- **memex-api's routes go to memexd too** (new agent tokens, share links, public decks), unless `VITE_MEMEX_API_URL` says otherwise.
- **Use an origin of its own** (another port, or the preview's own host), and add it to `CORS_ALLOWED_ORIGINS`. The browser keeps the lists and the changes not sent yet per origin, so switching backends on one origin would send one's changes to the other.
- **`npm run deploy` refuses** while `VITE_API_BACKEND` is anything but Supabase (`scripts/check-prod-env.mjs`).

### Parity

`scripts/parity.sh` starts Postgres 17 (migrated with goose, seeded by `cmd/devseed`), PostgREST (Supabase's image, what `createSupabaseRepository` talks to in production) and memexd (a non-superuser login role, RLS on), then runs `packages/core/src/http/parity.test.ts`: every read method of both adapters for both users, deep-equal; then write flows for every write method, the same steps through each adapter with its own new ids on the same database, comparing the rows each returns and what reads give back afterwards (apart from the id and the server's clock), that “on top” lands one place above, and that refusals agree (a unique violation is `isUniqueViolation` for both, another user's row can't be changed, a foreign deck link is refused, a second decision gives the same words). It skips in `npm test` (no servers). The differences it allows, each written down in the test:

- embedded tag lists are compared as sets (PostgREST embeds them in no defined order);
- api tokens: memexd never sends `token_hash` (`apiTokens.create` returns the hash the caller passed in, so the row has the declared shape);
- `getById` of a missing space, tag or project: Supabase's `.single()` throws PGRST116 against the interface's `| null`; memexd returns null (nothing calls these);
- legacy link reads (`getByTag`, `getByProject(s)`, `getBySpace`'s link) return `LINK_COLUMNS` instead of `*` plus a `project` join nothing reads, with ties Supabase leaves to chance broken by id. Full reads also break ties by id where the adapter didn't (tags, saved views, projects, tokens, deck shares, the Inbox).

### Worker parity

`scripts/worker_parity.sh` compares memexd with the memex-api Worker's own code, live. One Postgres 17 holds two databases made the same way (goose, `cmd/devseed`, and the same per-run tokens: two `mx_`, five `mxa_` (read, read_write, revoked, expired, B's), five `mxd_` share tokens, only their hashes stored); PostgREST serves one to the Worker, memexd (with `SUPABASE_JWT_SECRET`, River migrated by `cmd/rivermigrate`) the other, and one stub scraper (Python) answers both. `api/src/goWorkerParity.test.ts` calls the Worker's `fetch` in-process (its `/rest/v1` calls go to PostgREST, `/auth/v1/user` is answered by checking the JWT with the run's secret, `ctx.waitUntil` work is awaited) and memexd over HTTP with the same steps: 135 exchanges over `/api/*` (capture, batch, share, lookup, spaces, tags, links, refusals, 413), `/agent-tokens`, `/deck-shares`, `/share/decks/<token>` and `/mcp` (all 13 tools, scopes, revoked and expired tokens, idempotent replays, batches, protocol errors). After each step it waits until memexd's after-effects (page reads on River, audit rows, token touches, share views, write keys) count the same as the Worker's, then compares status, the headers clients read and the body; at the end it compares the rows of 15 tables. Two things have no order of their own and are put in one first: a JSON-RPC batch's answers go by id (the Worker sends each as its tool finishes) and audit rows by their content (a batch's are written at nearly the same time). memexd runs with `JOBS_TEST_RETRY_DELAY=100ms`, so the page the stub scraper fails is given up on in about two seconds, well inside the 30 s the test waits. Generated ids, tokens and the run's timestamps become placeholders numbered by first appearance (a timestamp keeps its format: `Z` with its digits, or `+00:00`). It skips in `npm test`.

Known differences, each written in the script or the test:

- the fixtures' link with a NULL `created_at` gets a date first: the Worker's agent tools can't page it (core `agent/keyset.ts` throws, so `search` fails) and memexd leaves such rows out;
- a mixed MCP batch: the Worker loses that request's audit rows (PostgREST refuses a bulk insert whose rows have different keys, PGRST102, because `result_ref` is only on some) and memexd writes them; the step's answer is still compared and its extra rows are left out of the row comparison.

Not compared live: how long a scraper failure's retries take (memexd retries on River before writing `failed`; both end `failed`), the rate limits (in-memory in memexd, Cloudflare bindings in the Worker), and the JWT check against Supabase Auth itself (stood in for by the run's secret).

## Run and verify

```bash
cd backend
go build ./... && go vet ./...
go test -race ./...                                     # unit tests; integration tests skip
MEMEX_TEST_DATABASE_URL='postgres://localhost:5432/postgres?sslmode=disable' go test -race ./...   # + integration (a local server; makes and drops databases)
sqlc generate                                           # after editing db/queries or db/migrations
scripts/check_baseline.sh ~/memex-backups/<stamp>/schema.sql
scripts/parity.sh                                       # from anywhere; needs Docker
scripts/worker_parity.sh                                # Worker vs memexd, live; needs Docker and python3
docker build --platform linux/amd64 -t memexd .         # the image Render builds: one static binary, distroless, nonroot
```

Tools: Go 1.25 (the `go` line; older toolchains download it), `go install github.com/sqlc-dev/sqlc/cmd/sqlc@latest`, `go install github.com/pressly/goose/v3/cmd/goose@latest`, Docker for the scripts.

## Staging on Render (Phase 3)

`render.yaml` (repo root) describes `memexd-staging`: a Docker web service built from `backend/`, health check `/readyz`, auto-deploy off, on the branch `feat/go-backend-phase3` (change `branch` to `main` once that is merged). **Nothing has been created on Render.** memexd never migrates on start and the image holds only memexd, so the database is made ready first, from a checkout.

**1. Choose the database.** Three ways, safest first:

- **A Supabase project just for staging** (recommended): its own users and its own data, and the roles memexd needs are already there. Migrate as its `postgres` role.
- **A Postgres on Render** (the commented `databases` block): the role that runs the baseline must be allowed to create roles, one of them (`service_role`) with `BYPASSRLS`; a role without that attribute is refused. Whether Render's default user has it hasn't been checked. Every user who signs in needs a row in `auth.users`, with their Supabase id.
- **Production's Supabase database**: real data. Only with the owner's explicit OK, after a backup, skipping step 2 (production already has this schema: never run the baseline there), and with the smoke test's write left off.

**2. The schema (goose), as the owner of the new, empty database:**

```bash
goose -dir backend/db/migrations postgres "$OWNER_DATABASE_URL" status
goose -dir backend/db/migrations postgres "$OWNER_DATABASE_URL" up
```

**3. memexd's own login role and River's schema, as the same owner** (set the password with `\password memexd_staging` in `psql`, so it stays out of the history):

```sql
CREATE ROLE memexd_staging LOGIN;
GRANT authenticated, service_role TO memexd_staging;
CREATE SCHEMA river;
GRANT USAGE, CREATE ON SCHEMA river TO memexd_staging;
```

**4. River's tables, as `memexd_staging`** (so it owns them), from `backend/`, before `SCRAPER_URL` is set on the service. On a database with real data, back up first (AGENTS.md §1):

```bash
DATABASE_URL="$MEMEXD_DATABASE_URL" go run ./cmd/rivermigrate plan       # read-only
DATABASE_URL="$MEMEXD_DATABASE_URL" go run ./cmd/rivermigrate up --yes   # or RIVER_MIGRATE_CONFIRM=1
```

**5. Create the service** from `render.yaml` (Render asks for the `sync: false` values once, then; later changes are made in its Environment page):

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `memexd_staging`'s URL, with `sslmode=require`. On Supabase use the **session** pooler (port 5432; the user is `memexd_staging.<project-ref>`): River listens for notifications and pgx prepares statements, which the transaction pooler (6543) doesn't keep. Not tried through a pooler yet |
| `SUPABASE_URL` | the project whose sign-ins staging accepts; the preview's `VITE_SUPABASE_URL` |
| `SUPABASE_JWT_SECRET` | empty, unless that project still signs with the legacy secret |
| `CORS_ALLOWED_ORIGINS` | the preview's origins, comma-separated |
| `SCRAPER_URL` | memex-scraper's address, or empty for no page reads |

**6. Deploy by hand, then smoke-test it:**

```bash
STAGING_URL=https://memexd-staging.onrender.com STAGING_TOKEN=… backend/scripts/staging-smoke.sh
```

It checks `/healthz`, `/readyz`, that `/v1/counts` refuses no token and a made-up one, then `/v1/counts` and `/v1/links?limit=5` with the token (a staging user's Supabase access token, read from the environment). It prints which check passed, never a token, a body or a count. `SMOKE_WRITE=1` also saves one `[test]` jot, reads it back and deletes it. It refuses any host but this machine or one with “staging” in its name; it can't tell which database is behind it, so leave the write off when that holds real data.

Steps 2–4 and the smoke test, write included, were rehearsed on this image against throwaway local databases (Postgres 17.12 and Supabase's own Postgres 17 image), not on Render.

## Next

- **Phase 3:** choose staging's database, then create the service (Staging on Render, above) and run a preview web build on it.
- A Go job in CI (`go vet`, `go test -race`, the guard, `sqlc diff`).
- Later: built-in sessions with closed sign-up, replacing the Supabase token; off Supabase Postgres after Phase 5.
