# memexd — the plain Go backend

HyperGarden's own backend, replacing Supabase's REST API one phase at a time: Go (stdlib `net/http` with 1.22+ routing), `pgx/v5`, `sqlc`, `goose`, hosted on Render, on Supabase's Postgres through Phase 5. Built-in Go sessions (closed sign-up) come later; until then it accepts the Supabase access token the apps already hold.

**Phase 0 (schema baseline) and Phase 1 (scaffold, read-side API, parity) are done; nothing is deployed and no app uses it.** `createSupabaseRepository` is still the default everywhere.

| Path | What |
| --- | --- |
| `cmd/memexd` | The server: env config, a pgx pool (UTC, 15 s statement timeout), `/healthz`, `/readyz`, graceful shutdown |
| `cmd/devseed` | Writes the synthetic fixtures into a database on this machine (refuses any other host) |
| `internal/http` | Router, middleware (request id, one JSON log line per request, recover, CORS, bearer auth), the `/v1` handlers. Package `httpapi` |
| `internal/auth` | Token verification (Supabase JWT by HS256 secret and/or JWKS; test tokens outside production), the request's user, `UserTx` (`SET LOCAL` user + role per transaction) |
| `internal/store` | sqlc-generated queries (`sqlc generate`; don't edit) and the `$user_id` guard test |
| `internal/pgjson` | Timestamps written exactly as PostgREST writes them |
| `internal/fixtures`, `internal/testdb` | Synthetic data for two users; a throwaway database per integration test |
| `db/migrations` | goose migrations; `0001_baseline.sql` is production's schema |
| `db/queries` | The SQL sqlc compiles |
| `scripts/` | `baseline_from_dump.py`, `check_baseline.sh`, `parity.sh` |

## Schema baseline (Phase 0)

`db/migrations/0001_baseline.sql` is the **true production schema**, generated from a read-only `supabase db dump` (`scripts/backup-supabase.sh`) by `scripts/baseline_from_dump.py`, which reads only `schema.sql`. It includes what the repo's `supabase/migrations` never recorded (tags, `links.tag_id`, their policies and indexes): 23 tables, 88 B-tree indexes (61 named, 27 from primary keys and unique constraints), 27 triggers, 10 functions, 82 policies, RLS on every table, and the grants.

Dropped as Supabase-only: `pg_stat_statements`, `supabase_vault`, the `supabase_realtime` publication, `COMMENT ON SCHEMA public`, every `OWNER TO "postgres"` and the grants to the `postgres` role (the role running the migration owns what it makes). Added, each a no-op where the real thing exists:

- roles `anon`, `authenticated`, `service_role` (NOLOGIN), created if absent;
- schema `auth` with a minimal `auth.users (id, email, created_at)`: every `user_id` references it and `record_link_deletion` reads it;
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

### `$user_id` and RLS

Two independent layers keep a user to their own rows:

1. **The query.** Every query in `db/queries` names `<alias>.user_id = sqlc.arg(user_id)` for each user-owned table it reads; join tables without a `user_id` (`link_tags`, `profile_links`, …) are read only through their owner with that predicate. `internal/store/queries_guard_test.go` parses every query and every table in the baseline and fails the build otherwise (and proves it catches the mistakes it exists for).
2. **RLS, as a backstop.** Each request is one `READ ONLY` transaction (`auth.UserTx`) that sets, transaction-locally, `app.user_id`, `request.jwt.claim.sub` and `request.jwt.claims` (so both the shim and Supabase's own `auth.uid()` see the user), then `SET LOCAL ROLE authenticated` (`DB_RLS_ROLE`), a role that owns nothing and can't bypass RLS. Everything resets at commit, so a pooled connection carries nothing to the next request. The integration tests prove each layer alone isolates users (a query with the other user's id inside a user's transaction returns nothing; the superuser, which bypasses RLS, still gets only the predicate's rows) and that nothing leaks past commit.

memexd should log in as its own role that is a member of `authenticated` (not the service role, not a superuser).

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
| `DB_MAX_CONNS` | default 10 |
| `CORS_ALLOWED_ORIGINS` | comma-separated; never `*` |
| `LOG_LEVEL` | `debug`, `info` (default), `warn`, `error` |

## The TypeScript adapter

`createHttpRepository({ baseUrl, getAccessToken, auth })` (`@memex/core/http`) implements every Repository read over memexd; every write rejects with `HttpRepositoryNotImplementedError` (“not implemented until Phase 2”) without calling the server. `auth` is passed through (Supabase's, for now). Errors are `HttpRepositoryError` with `status`, so `isTransientError` treats 408/429/5xx as passing.

### Parity

`scripts/parity.sh` starts Postgres 17 (migrated with goose, seeded by `cmd/devseed`), PostgREST (Supabase's image, what `createSupabaseRepository` talks to in production) and memexd (a non-superuser login role, RLS on), then runs `packages/core/src/http/parity.test.ts`: every read method of both adapters for both users, deep-equal. It skips in `npm test` (no servers). The differences it allows, each written down in the test:

- embedded tag lists are compared as sets (PostgREST embeds them in no defined order);
- api tokens: memexd never sends `token_hash`;
- `getById` of a missing space, tag or project: Supabase's `.single()` throws PGRST116 against the interface's `| null`; memexd returns null (nothing calls these);
- legacy link reads (`getByTag`, `getByProject(s)`, `getBySpace`'s link) return `LINK_COLUMNS` instead of `*` plus a `project` join nothing reads, with ties Supabase leaves to chance broken by id. Full reads also break ties by id where the adapter didn't (tags, saved views, projects, tokens, deck shares, the Inbox).

## Run and verify

```bash
cd backend
go build ./... && go vet ./...
go test -race ./...                                     # unit tests; integration tests skip
MEMEX_TEST_DATABASE_URL='postgres://localhost:5432/postgres?sslmode=disable' go test -race ./...   # + integration (a local server; makes and drops databases)
sqlc generate                                           # after editing db/queries or db/migrations
scripts/check_baseline.sh ~/memex-backups/<stamp>/schema.sql
scripts/parity.sh                                       # from anywhere; needs Docker
```

Tools: Go 1.25 (the `go` line; older toolchains download it), `go install github.com/sqlc-dev/sqlc/cmd/sqlc@latest`, `go install github.com/pressly/goose/v3/cmd/goose@latest`, Docker for the two scripts.

Deploy: `render.yaml` (repo root) describes a `memexd-staging` Docker web service for Phase 3, with auto-deploy off and every secret set in Render's dashboard. Nothing has been created on Render.

## Next

- **Phase 2:** writes, through the same `UserTx` (read-write) and the change log's semantics (client-chosen ids, retried creates answer the row already made).
- **Phase 3:** staging on Render against Supabase Postgres, behind a flag in the web app.
- Later: built-in sessions with closed sign-up, replacing the Supabase token; off Supabase Postgres after Phase 5.
