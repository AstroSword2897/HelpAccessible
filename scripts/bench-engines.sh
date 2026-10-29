#!/usr/bin/env bash
# READY-1 §4.2: load evidence for the BLM and the adaptive engine on a fresh, fully migrated Postgres database,
# created here and dropped afterwards (the same provisioning as scripts/drill-backup-restore.sh).
#
# Env:
#   ADMIN_DATABASE_URL  database this script may CREATE/DROP databases from (required; local or CI, never production)
#   REDIS_URL           Redis for the recommendation cache (default redis://127.0.0.1:6379/13); keys use a per-run
#                       prefix and expire on their own (nothing is flushed)
#   BENCH_REPORT        where to write the Markdown table (default: none)
set -euo pipefail

: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user@localhost:5432/postgres)}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE="${ADMIN_DATABASE_URL%/*}"
DB="auxel_bench_$$"
URL="$BASE/$DB"
admin() { psql "$ADMIN_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
cleanup() { admin -c "DROP DATABASE IF EXISTS $DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "bench: provision $DB" >&2
admin -c "CREATE DATABASE $DB"
(cd "$ROOT" && DATABASE_URL="$URL" npx drizzle-kit push --force >/dev/null 2>&1) || { echo "bench: drizzle push failed" >&2; exit 1; }
for f in "$ROOT"/migrations/*.sql; do
  case "$f" in *_down.sql) continue ;; esac
  PGOPTIONS='-c client_min_messages=warning' psql "$URL" -X -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done

echo "bench: run" >&2
cd "$ROOT"
DATABASE_URL="$URL" \
  REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379/13}" \
  REDIS_PREFIX="auxel-bench-$$" \
  NODE_ENV=development \
  npx tsx scripts/bench-engines.ts
