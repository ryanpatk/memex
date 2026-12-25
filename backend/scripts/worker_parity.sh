#!/usr/bin/env bash
# Worker parity: the real memex-api Worker code and memexd answer the same
# request scripts against two identically seeded synthetic databases, and
# their answers (and the rows they leave) must match once generated values
# (ids, tokens, the run's timestamps) are normalised.
#
#   backend/scripts/worker_parity.sh
#
# Starts, all on 127.0.0.1 and all thrown away at the end:
#   1. Postgres 17 (Docker) with two databases, memex_w and memex_g, both
#      migrated with goose from the baseline, seeded with the synthetic
#      fixtures (cmd/devseed) and the same per-run test tokens (only their
#      SHA-256 is stored; the plaintexts go to the test in the environment);
#   2. PostgREST on memex_w, which the Worker's code talks to with a
#      service_role JWT signed with a random per-run secret;
#   3. a stub memex-scraper (Python, answers made-up page text);
#   4. memexd on memex_g, with SUPABASE_JWT_SECRET (the same per-run secret),
#      SCRAPER_URL at the stub and River migrated by cmd/rivermigrate;
# then runs api/src/goWorkerParity.test.ts, which calls the Worker's fetch
# in-process (its /rest/v1 calls go to PostgREST, /auth/v1/user is checked
# locally with the run's secret, the scraper is the stub) and memexd over
# HTTP, step by step.
#
# Needs Docker, Go, goose, python3 and the repo's node_modules. Never touches
# production.
set -euo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
GOOSE="${GOOSE:-$(command -v goose || echo "$HOME/go/bin/goose")}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
PGRST_IMAGE="${PGRST_IMAGE:-public.ecr.aws/supabase/postgrest:v16.5}"
PG_PORT="${PG_PORT:-55450}"
PGRST_PORT="${PGRST_PORT:-55451}"
API_PORT="${API_PORT:-55452}"
SCRAPER_PORT="${SCRAPER_PORT:-55453}"
RUN="memex-wparity-$$"
rand() { python3 -c 'import secrets; print(secrets.token_hex(24))'; }
tok() { python3 -c "import secrets; print('$1' + secrets.token_urlsafe(32))"; }  # prefix + 43 base64url chars
sha() { printf '%s' "$1" | shasum -a 256 | cut -d' ' -f1; }
PG_PW="$(rand)"
AUTHENTICATOR_PW="$(rand)"
APP_PW="$(rand)"
JWT_SECRET="$(rand)"
USER_A="a0000000-0000-4000-8000-00000000000a"
USER_B="b0000000-0000-4000-8000-00000000000b"
API_PID=""
SCRAPER_PID=""
BIN="$(mktemp -d)"

cleanup() {
  [[ -n "$API_PID" ]] && kill "$API_PID" 2>/dev/null || true
  [[ -n "$SCRAPER_PID" ]] && kill "$SCRAPER_PID" 2>/dev/null || true
  docker rm -f "$RUN-pg" "$RUN-rest" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
  rm -rf "$BIN"
}
trap cleanup EXIT

# Per-run tokens: memex-api access tokens (mx_), agent tokens (mxa_), deck
# share tokens (mxd_). Same rows in both databases.
MX_A="$(tok mx_)"; MX_B="$(tok mx_)"
MXA_READ="$(tok mxa_)"; MXA_RW="$(tok mxa_)"; MXA_REVOKED="$(tok mxa_)"; MXA_EXPIRED="$(tok mxa_)"; MXA_B="$(tok mxa_)"
MXD_HAND="$(tok mxd_)"; MXD_SMART="$(tok mxd_)"; MXD_REVOKED="$(tok mxd_)"; MXD_EXPIRED="$(tok mxd_)"; MXD_B="$(tok mxd_)"

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-pg" --network "$RUN" -e POSTGRES_PASSWORD="$PG_PW" -e TZ=UTC \
  -p "127.0.0.1:$PG_PORT:5432" "$PG_IMAGE" >/dev/null
until docker exec "$RUN-pg" pg_isready -U postgres -q 2>/dev/null; do sleep 0.5; done
sleep 1
psql_in() { docker exec -i "$RUN-pg" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
psql_in -c "CREATE DATABASE memex_w" -c "CREATE DATABASE memex_g"
psql_in <<SQL
CREATE ROLE authenticator LOGIN NOINHERIT PASSWORD '$AUTHENTICATOR_PW';
CREATE ROLE memexd_wparity LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '$APP_PW';
SQL

for DB in memex_w memex_g; do
  ADMIN_URL="postgres://postgres:$PG_PW@127.0.0.1:$PG_PORT/$DB?sslmode=disable"
  "$GOOSE" -dir "$HERE/db/migrations" postgres "$ADMIN_URL" up >/dev/null
  (cd "$HERE" && go run ./cmd/devseed -database-url "$ADMIN_URL" >/dev/null)
  # The fixtures' one link with a NULL created_at gets a date here: the
  # Worker's agent tools can't page such a row (core agent/keyset.ts throws,
  # so search fails) and memexd leaves it out (db/queries/agent.sql), a known
  # difference listed in the test's header; everything else compares.
  psql_in -d "$DB" <<SQL
UPDATE public.links SET created_at = '2026-01-31T00:00:00Z' WHERE created_at IS NULL;
GRANT anon, authenticated, service_role TO authenticator;
GRANT authenticated, service_role TO memexd_wparity;
INSERT INTO public.api_tokens (id, user_id, name, token_hash, created_at) VALUES
  ('a0300000-0000-4000-8000-0000000000f1', '$USER_A', '[test] parity A', '$(sha "$MX_A")', '2026-02-01T00:00:00Z'),
  ('b0300000-0000-4000-8000-0000000000f1', '$USER_B', '[test] parity B', '$(sha "$MX_B")', '2026-02-01T00:00:00Z');
INSERT INTO public.agent_tokens (id, user_id, client_name, scope, token_hash, created_at, expires_at, revoked_at) VALUES
  ('a0400000-0000-4000-8000-0000000000f1', '$USER_A', '[test] parity reader', 'read', '$(sha "$MXA_READ")', '2026-02-01T00:00:00Z', NULL, NULL),
  ('a0400000-0000-4000-8000-0000000000f2', '$USER_A', '[test] parity writer', 'read_write', '$(sha "$MXA_RW")', '2026-02-01T00:00:00Z', '2099-01-01T00:00:00Z', NULL),
  ('a0400000-0000-4000-8000-0000000000f3', '$USER_A', '[test] parity revoked', 'read_write', '$(sha "$MXA_REVOKED")', '2026-02-01T00:00:00Z', NULL, '2026-02-02T00:00:00Z'),
  ('a0400000-0000-4000-8000-0000000000f4', '$USER_A', '[test] parity expired', 'read', '$(sha "$MXA_EXPIRED")', '2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z', NULL),
  ('b0400000-0000-4000-8000-0000000000f1', '$USER_B', '[test] parity B writer', 'read_write', '$(sha "$MXA_B")', '2026-02-01T00:00:00Z', NULL, NULL);
INSERT INTO public.deck_shares (id, user_id, deck_id, token_hash, label, created_at, expires_at, revoked_at) VALUES
  ('a0100000-0000-4000-8000-0000000000f1', '$USER_A', 'ae000000-0000-4000-8000-000000000001', '$(sha "$MXD_HAND")', '[test] hand', '2026-02-01T00:00:00Z', NULL, NULL),
  ('a0100000-0000-4000-8000-0000000000f2', '$USER_A', 'ae000000-0000-4000-8000-000000000002', '$(sha "$MXD_SMART")', '[test] smart', '2026-02-01T00:00:00Z', '2099-01-01T00:00:00Z', NULL),
  ('a0100000-0000-4000-8000-0000000000f3', '$USER_A', 'ae000000-0000-4000-8000-000000000001', '$(sha "$MXD_REVOKED")', NULL, '2026-02-01T00:00:00Z', NULL, '2026-02-02T00:00:00Z'),
  ('a0100000-0000-4000-8000-0000000000f4', '$USER_A', 'ae000000-0000-4000-8000-000000000001', '$(sha "$MXD_EXPIRED")', NULL, '2026-02-01T00:00:00Z', '2026-02-02T00:00:00Z', NULL),
  ('b0100000-0000-4000-8000-0000000000f1', '$USER_B', 'be000000-0000-4000-8000-000000000001', '$(sha "$MXD_B")', NULL, '2026-02-01T00:00:00Z', NULL, NULL);
SQL
done

# River for memexd, in its own schema, made by cmd/rivermigrate as memexd's role.
psql_in -d memex_g -c "CREATE SCHEMA river; GRANT USAGE, CREATE ON SCHEMA river TO memexd_wparity"
APP_URL="postgres://memexd_wparity:$APP_PW@127.0.0.1:$PG_PORT/memex_g?sslmode=disable"
(cd "$HERE" && DATABASE_URL="$APP_URL" RIVER_SCHEMA=river go run ./cmd/rivermigrate up --yes >/dev/null)

# The stub scraper: made-up text for any example.test URL; 500 for a path with /broken.
cat >"$BIN/scraper.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
        url = body.get('url', '')
        if '/broken' in url:
            self.send_response(500); self.end_headers(); return
        known = body.get('known') or {}
        data = {'url': url, 'title': '[test] Fetched ' + url.rsplit('/', 1)[-1], 'description': '[test] stub description',
                'image': 'https://example.test/pic.png', 'logo': 'https://example.test/icon.png',
                'excerpt': known.get('text') or '[test] What ' + url + ' says.', 'kind': 'page', 'source': 'page', 'lang': 'en'}
        if '/post/' in url:
            data.update(kind='post', source='x', author={'name': '[test] Poster', 'handle': 'synthetic_poster'})
        out = json.dumps({'success': True, 'data': data}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(out))); self.end_headers(); self.wfile.write(out)
ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
PY
python3 "$BIN/scraper.py" "$SCRAPER_PORT" &
SCRAPER_PID=$!

docker run -d --name "$RUN-rest" --network "$RUN" -p "127.0.0.1:$PGRST_PORT:3000" \
  -e PGRST_DB_URI="postgres://authenticator:$AUTHENTICATOR_PW@$RUN-pg:5432/memex_w" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$JWT_SECRET" \
  -e PGRST_DB_MAX_ROWS=1000 \
  "$PGRST_IMAGE" >/dev/null

# JOBS_TEST_RETRY_DELAY: the page the stub scraper fails is tried three times;
# River's own backoff (about 1 s, then 16 s) would outlast the test's wait.
(cd "$HERE" && go build -o "$BIN/memexd" ./cmd/memexd)
APP_ENV=test PORT="$API_PORT" LOG_LEVEL=warn DATABASE_URL="$APP_URL" RIVER_SCHEMA=river \
  SUPABASE_JWT_SECRET="$JWT_SECRET" SCRAPER_URL="http://127.0.0.1:$SCRAPER_PORT" JOBS_TEST_RETRY_DELAY=100ms \
  RATE_LIMIT_IP_PER_MIN=100000 RATE_LIMIT_TOKEN_PER_MIN=100000 RATE_LIMIT_MCP_PER_MIN=100000 RATE_LIMIT_SHARE_PER_MIN=100000 \
  "$BIN/memexd" &
API_PID=$!

for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:$PGRST_PORT/" >/dev/null 2>&1 && curl -fsS "http://127.0.0.1:$API_PORT/readyz" >/dev/null 2>&1 && break
  sleep 0.5
done

# Supabase-shaped HS256 tokens with the run's secret.
jwt() {
  python3 - "$JWT_SECRET" "$1" "$2" <<'PY'
import base64, hashlib, hmac, json, sys, time
secret, sub, role = sys.argv[1], sys.argv[2], sys.argv[3]
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()
head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
now = int(time.time())
claims = {"role": role, "iat": now, "exp": now + 3600}
if sub != "-":
    claims.update(sub=sub, aud="authenticated")
body = b64(json.dumps(claims).encode())
sig = b64(hmac.new(secret.encode(), f"{head}.{body}".encode(), hashlib.sha256).digest())
print(f"{head}.{body}.{sig}")
PY
}

cd "$ROOT"
WP_POSTGREST_URL="http://127.0.0.1:$PGRST_PORT" WP_API_URL="http://127.0.0.1:$API_PORT" \
WP_SCRAPER_URL="http://127.0.0.1:$SCRAPER_PORT" WP_PG_CONTAINER="$RUN-pg" WP_JWT_SECRET="$JWT_SECRET" \
WP_SERVICE_KEY="$(jwt - service_role)" WP_JWT_A="$(jwt "$USER_A" authenticated)" WP_JWT_B="$(jwt "$USER_B" authenticated)" \
WP_MX_A="$MX_A" WP_MX_B="$MX_B" WP_MXA_READ="$MXA_READ" WP_MXA_RW="$MXA_RW" WP_MXA_REVOKED="$MXA_REVOKED" \
WP_MXA_EXPIRED="$MXA_EXPIRED" WP_MXA_B="$MXA_B" WP_MXD_HAND="$MXD_HAND" WP_MXD_SMART="$MXD_SMART" \
WP_MXD_REVOKED="$MXD_REVOKED" WP_MXD_EXPIRED="$MXD_EXPIRED" WP_MXD_B="$MXD_B" \
  npx vitest run api/src/goWorkerParity.test.ts
