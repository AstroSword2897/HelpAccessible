#!/usr/bin/env bash
# Release migration job (B3; docs/backlog/B3-migrations-release-job.md). Run before the new app version,
# from the image built from the same commit (docker build --target migrate).
#
#   1. refuses a database with app tables but no migration ledger (migrated by hand, never baselined):
#      scripts/migrate.sh would otherwise replay every migration onto live data;
#   2. refuses an empty database: a first deploy is bootstrapped by hand (db:push, then db:migrate);
#   3. applies pending migrations with scripts/migrate.sh (lock, ledger, checksum refusal = drift check);
#   4. fails if anything is still pending.
#
# Every run, whatever its outcome, prints exactly one JSON line on stdout for logs and the
# migrations.pending metric:
#   {"event_type":"migrations_release","applied":N,"pending":N,"version":"...","outcome":"ok|refused|failed|usage",
#    "reason":"...","duration_s":N}
# A value that could not be determined is null, never guessed. Nothing it prints contains DATABASE_URL.
#
# Exit: 0 ok; 1 a migration failed, drift, or a check could not be answered; 2 usage; 3 refused (needs a person).
# Env: DATABASE_URL (required); MIGRATIONS_DIR (default: migrations/).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MIGRATE="$ROOT/scripts/migrate.sh"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "release-migrate: DATABASE_URL is required" >&2
  exit 2
fi

q() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -X -q "$@"; }

ledger="$(q -Atc "SELECT to_regclass('public.schema_migrations') IS NOT NULL")"
if [[ "$ledger" != "t" ]]; then
  app_tables="$(q -Atc "SELECT to_regclass('public.users') IS NOT NULL")"
  if [[ "$app_tables" == "t" ]]; then
    cat >&2 <<'MSG'
release-migrate: REFUSED. This database has app tables but no migration ledger (public.schema_migrations).
  It was migrated by hand and never baselined; applying now would replay every migration onto live data.
  A person must baseline it once, naming the last migration it has really applied:
    DATABASE_URL=... bash scripts/migrate.sh --baseline-through <NNN or full filename>
  See migrations/README.md ("Existing database migrated by hand"). Then rerun this job.
MSG
    finish 3 refused unbaselined_database
  fi
  cat >&2 <<'MSG'
release-migrate: REFUSED. The database is empty. Bootstrap a first deploy by hand, then rerun this job:
    DATABASE_URL=... npm run db:push && DATABASE_URL=... npm run db:migrate
MSG
  exit 3
fi

apply_out="$(bash "$MIGRATE" 2>&1)" || { echo "$apply_out" >&2; exit 1; }
echo "$apply_out"
applied="$(echo "$apply_out" | sed -n 's/^migrate: applied \([0-9][0-9]*\).*/\1/p' | tail -1)"

status="$(bash "$MIGRATE" --status 2>&1)" || { echo "$status" >&2; exit 1; }
pending_line="$(echo "$status" | sed -n 's/^pending: //p')"
version="$(echo "$status" | sed -n 's/^version: //p')"
if [[ "$pending_line" != "none" ]]; then
  echo "release-migrate: still pending after apply: $pending_line" >&2
  exit 1
fi

printf '{"event_type":"migrations_release","applied":%s,"pending":0,"version":"%s"}\n' "${applied:-0}" "$version"
