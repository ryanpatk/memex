#!/usr/bin/env bash
# Staging smoke test for memexd: is it up, is its database there, does it
# check tokens, and do two authenticated reads answer in the right shape?
#
#   STAGING_URL=https://memexd-staging.onrender.com \
#   STAGING_TOKEN=<a staging user's access token> \
#     backend/scripts/staging-smoke.sh
#
# Reads only, unless SMOKE_WRITE=1: then it adds one jot, "[test] staging
# smoke", reads it back, and deletes it (also when a step fails). That writes
# to whatever database staging uses, so leave it off when that is one holding
# real data (backend/README.md → Staging on Render).
#
# It never prints a token, a response body or a count: only which check
# passed, and the status code of one that didn't. The token reaches curl on a
# file descriptor, not its command line, and redirects are not followed.
#
# Never for production: STAGING_URL must be this machine or a host with
# “staging” in its name. Needs curl and python3.
set -euo pipefail
set +x  # a trace would print the token

die() { echo "staging-smoke: $*" >&2; exit 2; }

URL="${STAGING_URL:-}"
TOKEN="${STAGING_TOKEN:-}"
[[ -n "$URL" ]] || die "set STAGING_URL (memexd's address, no path)"
[[ -n "$TOKEN" ]] || die "set STAGING_TOKEN (a staging user's access token)"
[[ "$TOKEN" =~ ^[A-Za-z0-9._~+/=-]+$ ]] || die "STAGING_TOKEN is not a bearer token"
[[ "${SMOKE_WRITE:-0}" =~ ^[01]$ ]] || die "SMOKE_WRITE must be 0 or 1"
URL="${URL%/}"
[[ "$URL" =~ ^(https?)://([A-Za-z0-9.-]+)(:[0-9]+)?$ ]] || die "STAGING_URL must be http(s)://host with no path or sign-in"
SCHEME="${BASH_REMATCH[1]}"
HOST="$(printf '%s' "${BASH_REMATCH[2]}" | tr '[:upper:]' '[:lower:]')"
case "$HOST" in
  localhost | 127.0.0.1) ;;
  *staging*) [[ "$SCHEME" == https ]] || die "STAGING_URL must be https" ;;
  *) die "refusing: STAGING_URL's host has no “staging” in its name" ;;
esac

TMP="$(mktemp -d)"
chmod 700 "$TMP"
JOT_ID=""
FAILED=0

# call <auth: yes|no|bad> <method> <path> [json body]: sets STATUS, leaves the
# body in $TMP/body. 000 when there was no answer.
call() {
  local auth="$1" method="$2" path="$3" body="${4:-}" bearer=""
  local args=(-sS --globoff --proto '=http,https' --max-time 30 -o "$TMP/body" -w '%{http_code}' -X "$method" -K -)
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' --data-binary "$body")
  case "$auth" in
    yes) bearer="$TOKEN" ;;
    bad) bearer="not-a-real-token" ;;
  esac
  : >"$TMP/body"
  STATUS="$({ [[ -z "$bearer" ]] || printf 'header = "Authorization: Bearer %s"\n' "$bearer"; } | curl -q "${args[@]}" "$URL$path" 2>/dev/null)" || STATUS=000
}

pass() { echo "ok    $1"; }
fail() { echo "FAIL  $1 (HTTP $STATUS)"; FAILED=1; }

# body_is <python expression over d, the parsed body, and arg>
body_is() {
  python3 -I - "$TMP/body" "$1" "${2:-}" 2>/dev/null <<'PY'
import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    d = json.load(f)
sys.exit(0 if eval(sys.argv[2], {"d": d, "arg": sys.argv[3]}) else 1)
PY
}

# check <name> <wanted status> [expression] [arg]
check() {
  if [[ "$STATUS" == "$2" ]] && { [[ -z "${3:-}" ]] || body_is "$3" "${4:-}"; }; then pass "$1"; else fail "$1"; fi
}

cleanup() {
  local code=$?
  if [[ -n "$JOT_ID" ]]; then
    call yes DELETE "/v1/jots/$JOT_ID"
    if [[ "$STATUS" == 204 ]]; then
      echo "      removed the test jot after a failure"
    else
      echo "FAIL  the test jot $JOT_ID may still be there (HTTP $STATUS): delete it by hand" >&2
      code=1
    fi
  fi
  rm -rf "$TMP"
  exit "$code"
}
trap cleanup EXIT

# A service that has just been deployed can take a moment.
for _ in $(seq 1 10); do
  call no GET /healthz
  [[ "$STATUS" == 200 ]] && break
  sleep 3
done
check "/healthz answers" 200 'd == {"status": "ok"}'
call no GET /readyz
check "/readyz: the database answers" 200 'd == {"status": "ready"}'

call no GET /v1/counts
check "/v1/counts refuses no token" 401
call bad GET /v1/counts
check "/v1/counts refuses a made-up token" 401

call yes GET /v1/counts
check "/v1/counts: whole numbers for links, notes, tasks, openTasks, jots" 200 \
  'set(d) == {"links", "notes", "tasks", "openTasks", "jots"} and all(type(v) is int and v >= 0 for v in d.values())'
call yes GET '/v1/links?limit=5'
check "/v1/links?limit=5: at most five links and a cursor field" 200 \
  'type(d["items"]) is list and len(d["items"]) <= 5 and "next_cursor" in d and all("id" in l and "url" in l for l in d["items"])'

if [[ "${SMOKE_WRITE:-0}" == 1 && "$FAILED" == 0 ]]; then
  JOT_ID="$(python3 -c 'import uuid; print(uuid.uuid4())')"
  call yes POST /v1/jots "{\"id\":\"$JOT_ID\",\"body\":\"[test] staging smoke\"}"
  check "a test jot is saved" 201 'd["id"] == arg' "$JOT_ID"
  call yes GET /v1/jots
  check "the test jot reads back" 200 'any(j["id"] == arg for j in d["items"])' "$JOT_ID"
  call yes DELETE "/v1/jots/$JOT_ID"
  check "the test jot is deleted" 204
  if [[ "$STATUS" == 204 ]]; then
    GONE="$JOT_ID"
    JOT_ID=""
    call yes GET /v1/jots
    check "the test jot is gone" 200 'all(j["id"] != arg for j in d["items"])' "$GONE"
  fi
elif [[ "${SMOKE_WRITE:-0}" == 1 ]]; then
  echo "skip  the write: a read failed"
else
  echo "skip  the write (SMOKE_WRITE=1 turns it on)"
fi

if [[ "$FAILED" == 0 ]]; then echo "staging smoke: all passed"; else echo "staging smoke: failed"; exit 1; fi
