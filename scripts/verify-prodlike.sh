#!/usr/bin/env bash
# Gate V — production-like verification on throwaway Postgres 15 + Redis 8 containers.
#
# Runs the checks that in-memory unit tests cannot prove:
#   (a) npm run test:system                      — real Postgres (DatabaseStorage paths)
#   (b) npm run test:auth-dual-write-integration — public.* + auth.* dual-write
#   (c) npm run verify:blm -- --all              — as configured: real Redis rate limiter, no VITEST=1
#
# Schema is applied exactly as CI does (ci.yml / ci-deep.yml): drizzle push, then every
# migrations/*.sql except *_down.sql. Containers bind random 127.0.0.1 ports and are removed
# on exit; an existing local Redis/Postgres is never touched.
#
# Usage: bash scripts/verify-prodlike.sh [--keep]   (--keep leaves containers up for debugging)
# Exit: 0 all green; 1 any check failed or the harness could not run (never a silent skip).
set -euo pipefail

KEEP=0
[ "${1:-}" = "--keep" ] && KEEP=1

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Gate V: Docker is required and not available. Refusing to skip." >&2
  exit 1
fi

RUN_ID="auxel-verify-$$"
PG="${RUN_ID}-pg"
REDIS="${RUN_ID}-redis"

cleanup() {
  if [ "$KEEP" = "1" ]; then
    echo "Gate V: --keep set; containers left running: $PG $REDIS"
    return
  fi
  docker rm -f "$PG" "$REDIS" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Gate V: starting postgres:15 and redis:8-alpine ($RUN_ID)"
docker run -d --rm --name "$PG" -e POSTGRES_USER=auxel -e POSTGRES_PASSWORD=auxel \
  -e POSTGRES_DB=auxel_system -p 127.0.0.1::5432 postgres:15 >/dev/null
docker run -d --rm --name "$REDIS" -p 127.0.0.1::6379 redis:8-alpine >/dev/null

PG_PORT="$(docker port "$PG" 5432/tcp | head -1 | awk -F: '{print $NF}')"
REDIS_PORT="$(docker port "$REDIS" 6379/tcp | head -1 | awk -F: '{print $NF}')"

for _ in $(seq 1 60); do
  docker exec "$PG" pg_isready -U auxel -d auxel_system >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$PG" pg_isready -U auxel -d auxel_system >/dev/null
docker exec "$PG" psql -U auxel -d auxel_system -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE auxel_dualwrite" >/dev/null
for _ in $(seq 1 30); do
  docker exec "$REDIS" redis-cli ping 2>/dev/null | grep -q PONG && break
  sleep 1
done

run_psql() {
  # Prefer a local psql (as CI does); fall back to the container's psql over stdin.
  local url="$1" file="$2"
  if command -v psql >/dev/null 2>&1; then
    psql "$url" -v ON_ERROR_STOP=1 -q -f "$file" >/dev/null
  else
    local db="${url##*/}"
    docker exec -i "$PG" psql -U auxel -d "$db" -v ON_ERROR_STOP=1 -q >/dev/null <"$file"
  fi
}

apply_schema() {
  local url="$1"
  echo "Gate V: applying schema to ${url##*/}"
  DATABASE_URL="$url" npx drizzle-kit push --force >/dev/null
  for f in migrations/*.sql; do
    case "$f" in *_down.sql) continue ;; esac
    PGPASSWORD=auxel run_psql "$url" "$f"
  done
}

SYSTEM_URL="postgres://auxel:auxel@127.0.0.1:${PG_PORT}/auxel_system"
DUAL_URL="postgres://auxel:auxel@127.0.0.1:${PG_PORT}/auxel_dualwrite"
REDIS_URL_V="redis://127.0.0.1:${REDIS_PORT}"
apply_schema "$SYSTEM_URL"
apply_schema "$DUAL_URL"

declare -a RESULTS=()
FAILED=0
record() {
  local name="$1" status="$2"
  RESULTS+=("$(printf '%-34s %s' "$name" "$status")")
  [ "$status" = "PASS" ] || [ "${status#PASS}" != "$status" ] || FAILED=1
}

echo "Gate V: (a) system tests"
if TZ=America/Los_Angeles PGPASSWORD=auxel DATABASE_URL="$SYSTEM_URL" REDIS_URL="$REDIS_URL_V" REDIS_PREFIX="$RUN_ID" \
  PUBLIC_APP_URL=https://localhost NODE_ENV=test npm run test:system; then
  record "(a) test:system" PASS
else
  record "(a) test:system" FAIL
fi

echo "Gate V: (b) auth dual-write integration"
if PGPASSWORD=auxel DATABASE_URL="$DUAL_URL" AUTH_SCHEMA_DUAL_WRITE=true NODE_ENV=test \
  npm run test:auth-dual-write-integration; then
  record "(b) auth-dual-write-integration" PASS
else
  record "(b) auth-dual-write-integration" FAIL
fi

echo "Gate V: (c) verify:blm --all (as configured, real Redis)"
BLM_LOG="$(mktemp)"
set +e
REDIS_URL="$REDIS_URL_V" REDIS_PREFIX="$RUN_ID" npm run --silent verify:blm -- --all | tee "$BLM_LOG"
BLM_EXIT=${PIPESTATUS[0]}
set -e
# verify:blm exits 2 when only telemetry is "degraded" (live metric deltas are never queried by
# design). Any failed check, or a degraded check other than metrics_telemetry, fails the gate.
UNEXPECTED="$(grep -E '^\s*\[(failed|degraded|inconclusive)\]' "$BLM_LOG" | grep -v 'metrics_telemetry' || true)"
if { [ "$BLM_EXIT" = "0" ] || [ "$BLM_EXIT" = "2" ]; } && [ -z "$UNEXPECTED" ]; then
  record "(c) verify:blm --all" "PASS (exit $BLM_EXIT; metrics_telemetry degraded by design)"
else
  record "(c) verify:blm --all" "FAIL (exit $BLM_EXIT)"
fi
rm -f "$BLM_LOG"

echo
echo "Gate V summary ($RUN_ID)"
for line in "${RESULTS[@]}"; do echo "  $line"; done
if [ "$FAILED" = "1" ]; then
  echo "Gate V: FAIL"
  exit 1
fi
echo "Gate V: PASS"
