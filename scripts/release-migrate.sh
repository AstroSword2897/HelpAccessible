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

# ── The one metrics line ────────────────────────────────────────────────────────────────────────
APPLIED="null"
PENDING="null"
VERSION="null"
EMITTED=0

json_str() { # json_str <value>: a JSON string, or null for an empty value
  if [[ -z "$1" ]]; then printf 'null'; return; fi
  local v="${1//\\/\\\\}"
  v="${v//\"/\\\"}"
  printf '"%s"' "$v"
}

emit() { # emit <outcome> <reason>
  printf '{"event_type":"migrations_release","applied":%s,"pending":%s,"version":%s,"outcome":"%s","reason":"%s","duration_s":%s}\n' \
    "$APPLIED" "$PENDING" "$VERSION" "$1" "$2" "$SECONDS"
  EMITTED=1
}

finish() { # finish <exit-code> <outcome> <reason>
  emit "$2" "$3"
  exit "$1"
}

# Anything that ends the script without an explicit outcome still reports, as a failure.
on_exit() {
  local code=$?
  if [[ $EMITTED -eq 0 ]]; then
    emit failed "unexpected_exit_$code"
    [[ $code -eq 0 ]] && exit 1
  fi
}
trap on_exit EXIT

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "release-migrate: DATABASE_URL is required" >&2
  finish 2 usage missing_database_url
fi

# ── Database checks, each answered explicitly ───────────────────────────────────────────────────
q() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -X -q "$@"; }

# ask_bool <name> <sql>: sets ANSWER to t or f; anything else (error, empty, null) fails the job. Runs in this
# shell (never inside $(...)), so a failure exits the job and reports its outcome.
ANSWER=""
ask_bool() {
  local out
  if ! out="$(q -Atc "$2" 2>&1)"; then
    echo "release-migrate: could not check $1: $(printf '%s' "$out" | head -1)" >&2
    finish 1 failed "check_failed_$1"
  fi
  if [[ "$out" != "t" && "$out" != "f" ]]; then
    echo "release-migrate: unexpected answer checking $1 (expected t or f)" >&2
    finish 1 failed "check_unanswered_$1"
  fi
  ANSWER="$out"
}

ask_bool ledger "SELECT to_regclass('public.schema_migrations') IS NOT NULL"
if [[ "$ANSWER" == "f" ]]; then
  # Any table in a user schema means the database is in use, not only public.users.
  ask_bool app_tables "SELECT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p')
        AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg\\_%')"
  if [[ "$ANSWER" == "t" ]]; then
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
  finish 3 refused empty_database
fi

# ── Status reading, every field required ────────────────────────────────────────────────────────
read_status() { # sets VERSION and PENDING from `migrate.sh --status`; fails on output it cannot read
  local status pending_line version
  if ! status="$(bash "$MIGRATE" --status 2>&1)"; then
    echo "$status" >&2
    finish 1 failed status_failed
  fi
  version="$(printf '%s\n' "$status" | sed -n 's/^version: //p' | tail -1)"
  pending_line="$(printf '%s\n' "$status" | sed -n 's/^pending: //p' | tail -1)"
  if [[ -z "$pending_line" ]]; then
    echo "release-migrate: migrate.sh --status printed no pending line" >&2
    finish 1 failed status_unreadable
  fi
  if [[ "$pending_line" == "none" ]]; then
    PENDING=0
  else
    PENDING="$(printf '%s\n' "$pending_line" | wc -w | tr -d ' ')"
  fi
  VERSION="$(json_str "$version")"
  STATUS_PENDING_LINE="$pending_line"
}

# ── Apply ───────────────────────────────────────────────────────────────────────────────────────
if ! apply_out="$(bash "$MIGRATE" 2>&1)"; then
  echo "$apply_out" >&2
  # Report what is still pending after the failure when the database can still say.
  if status_after="$(bash "$MIGRATE" --status 2>/dev/null)"; then
    p="$(printf '%s\n' "$status_after" | sed -n 's/^pending: //p' | tail -1)"
    if [[ "$p" == "none" ]]; then PENDING=0; elif [[ -n "$p" ]]; then PENDING="$(printf '%s\n' "$p" | wc -w | tr -d ' ')"; fi
    VERSION="$(json_str "$(printf '%s\n' "$status_after" | sed -n 's/^version: //p' | tail -1)")"
  fi
  if printf '%s\n' "$apply_out" | grep -q "checksum changed\|no longer exists"; then
    finish 1 failed drift
  fi
  finish 1 failed migration_failed
fi
echo "$apply_out"

# migrate.sh prints "migrate: applied N (version: ...)" when it ran files, nothing of the kind when none were
# pending; count "applying" lines as the cross-check, and refuse a report that disagrees with itself.
reported="$(printf '%s\n' "$apply_out" | sed -n 's/^migrate: applied \([0-9][0-9]*\) .*/\1/p' | tail -1)"
ran="$(printf '%s\n' "$apply_out" | grep -c '^migrate: applying ' || true)"
if [[ -n "$reported" && "$reported" != "$ran" ]]; then
  echo "release-migrate: migrate.sh reported $reported applied but ran $ran" >&2
  APPLIED="$ran"
  finish 1 failed applied_count_mismatch
fi
APPLIED="$((10#${reported:-$ran}))"

# ── Nothing may remain pending ──────────────────────────────────────────────────────────────────
read_status
if [[ "$PENDING" != "0" ]]; then
  echo "release-migrate: still pending after apply: $STATUS_PENDING_LINE" >&2
  finish 1 failed still_pending
fi
if [[ "$VERSION" == "null" ]]; then
  echo "release-migrate: migrate.sh --status reported no version after apply" >&2
  finish 1 failed version_unknown
fi

finish 0 ok applied
