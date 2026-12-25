#!/usr/bin/env bash
# Prove backend/db/migrations/0001_baseline.sql is the production schema:
# replay it from scratch with goose in a throwaway Postgres container, load
# the backup's schema.sql into a second database of the same container, and
# diff `pg_dump -s -n public` of the two. Also replays on the local Postgres
# when LOCAL_PG_URL is set. Reads only schema.sql; nothing touches production.
#
#   backend/scripts/check_baseline.sh ~/memex-backups/<stamp>/schema.sql
#   LOCAL_PG_URL='postgres://localhost:5432/postgres?sslmode=disable' backend/scripts/check_baseline.sh <schema.sql>
#
# Needs Docker and goose (go install github.com/pressly/goose/v3/cmd/goose@latest).
set -euo pipefail

SCHEMA="${1:?usage: check_baseline.sh <backup schema.sql>}"
IMAGE="${PG_IMAGE:-postgres:17-alpine}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATIONS="$HERE/db/migrations"
GOOSE="${GOOSE:-$(command -v goose || echo "$HOME/go/bin/goose")}"
NAME="memex-baseline-check-$$"
PORT="${PG_PORT:-55439}"
PW="baseline-check-only"
OUT="$(mktemp -d)"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$NAME" -e POSTGRES_PASSWORD="$PW" -p "127.0.0.1:$PORT:5432" "$IMAGE" >/dev/null
until docker exec "$NAME" pg_isready -U postgres -q; do sleep 0.5; done
sleep 1

psql_in() { docker exec -i -e PGPASSWORD="$PW" "$NAME" psql -U postgres -q -v ON_ERROR_STOP=1 "$@"; }
dump() { docker exec -e PGPASSWORD="$PW" "$NAME" pg_dump -U postgres -s -n public --quote-all-identifiers -T public.goose_db_version "$1"; }

# 1. The baseline, from nothing, with goose.
psql_in -c "CREATE DATABASE baseline"
"$GOOSE" -dir "$MIGRATIONS" postgres "postgres://postgres:$PW@127.0.0.1:$PORT/baseline?sslmode=disable" up

# 2. The backup's schema.sql, on just enough Supabase scaffolding to load
#    (auth.users, auth.uid(), the roles, the realtime publication). Only the
#    two Supabase-only extensions are filtered out.
psql_in -c "CREATE DATABASE reference"
psql_in -d reference <<'SQL'
CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE SCHEMA vault;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE PUBLICATION supabase_realtime;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
END $$;
SQL
grep -vE 'CREATE EXTENSION IF NOT EXISTS "(pg_stat_statements|supabase_vault)"' "$SCHEMA" | psql_in -d reference

# Normalise: pg_dump's per-run \restrict key, and the grants to the "postgres"
# role, which the baseline drops on purpose (plain Postgres has no such role;
# the migration's runner owns everything it makes, so it has those rights).
INTENTIONAL='^GRANT USAGE ON SCHEMA "public" TO "postgres";$|^ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON (SEQUENCES|FUNCTIONS|TABLES) TO "postgres";$'
dump reference | grep -vE '^\\(un)?restrict ' >"$OUT/reference.raw.sql"
dump baseline | grep -vE '^\\(un)?restrict ' >"$OUT/baseline.sql"
echo "Intentional differences (in the dump, not in the baseline):"
grep -E "$INTENTIONAL" "$OUT/reference.raw.sql" | sed 's/^/  - /'
grep -vE "$INTENTIONAL" "$OUT/reference.raw.sql" >"$OUT/reference.sql"

count() {
  docker exec -e PGPASSWORD="$PW" "$NAME" psql -U postgres -d "$1" -tA -c "
    SELECT 'tables=' || (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'goose_db_version')
      || ' btree_indexes=' || (SELECT count(*) FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname
                                 JOIN pg_am a ON a.oid = c.relam WHERE i.schemaname = 'public' AND a.amname = 'btree'
                                 AND i.tablename <> 'goose_db_version')
      || ' triggers=' || (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                            JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal)
      || ' functions=' || (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public')
      || ' policies=' || (SELECT count(*) FROM pg_policies WHERE schemaname = 'public')
      || ' rls_tables=' || (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                              WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity)"
}
echo "reference: $(count reference)"
echo "baseline:  $(count baseline)"

if diff -u "$OUT/reference.sql" "$OUT/baseline.sql"; then
  echo "OK: public schema identical ($(wc -l <"$OUT/baseline.sql" | tr -d ' ') lines of pg_dump, $IMAGE)"
else
  echo "DIFFERENT: see the diff above" >&2
  exit 1
fi

if [[ -n "${LOCAL_PG_URL:-}" ]]; then
  DB="memex_baseline_check_$$"
  psql "$LOCAL_PG_URL" -q -c "CREATE DATABASE $DB"
  LOCAL_DB_URL="$(python3 -c 'import sys,urllib.parse as u; p=u.urlparse(sys.argv[1]); print(p._replace(path="/"+sys.argv[2]).geturl())' "$LOCAL_PG_URL" "$DB")"
  "$GOOSE" -dir "$MIGRATIONS" postgres "$LOCAL_DB_URL" up
  echo "local:     $(psql "$LOCAL_DB_URL" -tA -c 'SHOW server_version') replayed OK"
  psql "$LOCAL_PG_URL" -q -c "DROP DATABASE $DB"
fi
rm -rf "$OUT"
