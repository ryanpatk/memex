#!/usr/bin/env bash
# Parity: the Supabase Repository adapter and createHttpRepository, reading and
# writing the same synthetic database, must answer the same.
#
#   backend/scripts/parity.sh
#
# Starts, all on 127.0.0.1 and all thrown away at the end:
#   1. Postgres 17 (Docker), migrated with goose from 0001_baseline.sql and
#      seeded with the synthetic fixtures (cmd/devseed);
#   2. PostgREST (Supabase's image), what createSupabaseRepository talks to
#      in production, with a random per-run JWT secret;
#   3. memexd, logging in as a non-superuser role and switching to
#      `authenticated` per request (RLS applies), with per-run test tokens;
# then runs packages/core/src/http/parity.test.ts against both.
#
# Needs Docker, Go, goose and the repo's node_modules. Never touches production.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
GOOSE="${GOOSE:-$(command -v goose || echo "$HOME/go/bin/goose")}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
PGRST_IMAGE="${PGRST_IMAGE:-public.ecr.aws/supabase/postgrest:v16.5}"
PG_PORT="${PG_PORT:-55440}"
PGRST_PORT="${PGRST_PORT:-55441}"
API_PORT="${API_PORT:-55442}"
RUN="memex-parity-$$"
rand() { python3 -c 'import secrets; print(secrets.token_hex(24))'; }
PG_PW="$(rand)"
AUTHENTICATOR_PW="$(rand)"
APP_PW="$(rand)"
JWT_SECRET="$(rand)"
TOKEN_A="parity-a-$(rand)"
TOKEN_B="parity-b-$(rand)"
USER_A="a0000000-0000-4000-8000-00000000000a"
USER_B="b0000000-0000-4000-8000-00000000000b"
API_PID=""

cleanup() {
  [[ -n "$API_PID" ]] && kill "$API_PID" 2>/dev/null || true
  docker rm -f "$RUN-pg" "$RUN-rest" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-pg" --network "$RUN" -e POSTGRES_PASSWORD="$PG_PW" -e TZ=UTC \
  -p "127.0.0.1:$PG_PORT:5432" "$PG_IMAGE" >/dev/null
until docker exec "$RUN-pg" pg_isready -U postgres -q 2>/dev/null; do sleep 0.5; done
sleep 1
psql_in() { docker exec -i -e PGPASSWORD="$PG_PW" "$RUN-pg" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
psql_in -c "CREATE DATABASE memex"

ADMIN_URL="postgres://postgres:$PG_PW@127.0.0.1:$PG_PORT/memex?sslmode=disable"
"$GOOSE" -dir "$HERE/db/migrations" postgres "$ADMIN_URL" up >/dev/null
(cd "$HERE" && go run ./cmd/devseed -database-url "$ADMIN_URL")

# PostgREST's login role (Supabase's `authenticator`) and memexd's.
psql_in -d memex <<SQL
CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD '$AUTHENTICATOR_PW';
GRANT anon, authenticated TO authenticator;
CREATE ROLE memexd_parity LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$APP_PW';
GRANT authenticated TO memexd_parity;
GRANT service_role TO memexd_parity;  -- auth.ServiceTx (memex-api's token lookups and bookkeeping)
SQL

docker run -d --name "$RUN-rest" --network "$RUN" -p "127.0.0.1:$PGRST_PORT:3000" \
  -e PGRST_DB_URI="postgres://authenticator:$AUTHENTICATOR_PW@$RUN-pg:5432/memex" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$JWT_SECRET" \
  -e PGRST_DB_MAX_ROWS=1000 \
  "$PGRST_IMAGE" >/dev/null

(cd "$HERE" && go build -o "$HERE/.parity-memexd" ./cmd/memexd)
APP_ENV=test PORT="$API_PORT" LOG_LEVEL=warn \
  DATABASE_URL="postgres://memexd_parity:$APP_PW@127.0.0.1:$PG_PORT/memex?sslmode=disable" \
  AUTH_TEST_TOKENS="$TOKEN_A=$USER_A,$TOKEN_B=$USER_B" \
  "$HERE/.parity-memexd" &
API_PID=$!

for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:$PGRST_PORT/" >/dev/null 2>&1 && curl -fsS "http://127.0.0.1:$API_PORT/readyz" >/dev/null 2>&1 && break
  sleep 0.5
done
rm -f "$HERE/.parity-memexd"

# Supabase-shaped access tokens for PostgREST (HS256 with the run's secret).
jwt() {
  python3 - "$JWT_SECRET" "$1" <<'PY'
import base64, hashlib, hmac, json, sys, time
secret, sub = sys.argv[1], sys.argv[2]
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
now = int(time.time())
body = b64(json.dumps({"sub": sub, "role": "authenticated", "aud": "authenticated", "iat": now, "exp": now + 3600}).encode())
sig = b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
print(f"{head}.{body}.{sig}")
PY
}

cd "$ROOT"
MEMEX_PARITY_POSTGREST_URL="http://127.0.0.1:$PGRST_PORT" \
MEMEX_PARITY_API_URL="http://127.0.0.1:$API_PORT" \
MEMEX_PARITY_JWT_A="$(jwt "$USER_A")" MEMEX_PARITY_JWT_B="$(jwt "$USER_B")" \
MEMEX_PARITY_TOKEN_A="$TOKEN_A" MEMEX_PARITY_TOKEN_B="$TOKEN_B" \
  npx vitest run packages/core/src/http/parity.test.ts
