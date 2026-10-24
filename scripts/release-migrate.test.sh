#!/usr/bin/env bash
# Tests for scripts/release-migrate.sh (B3) against a real Postgres. Needs ADMIN_DATABASE_URL (a database
# the test may CREATE/DROP databases from) and psql. Uses throwaway databases; drops them on exit.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/scripts/release-migrate.sh"
MIGRATE="$ROOT/scripts/migrate.sh"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user:pw@host:5432/postgres)}"
base="${ADMIN_DATABASE_URL%/*}"
dbs=()
fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }
newdb() {
  local name="release_migrate_$1_$$"
  psql "$ADMIN_DATABASE_URL" -qc "CREATE DATABASE $name" >/dev/null
  dbs+=("$name")
  NEWDB_URL="$base/$name"
}
ledger() { psql "$1" -Atc "SELECT to_regclass('public.schema_migrations') IS NOT NULL"; }
cleanup() { for d in "${dbs[@]:-}"; do [[ -n "$d" ]] || continue; psql "$ADMIN_DATABASE_URL" -qc "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1; done; }
trap cleanup EXIT

# Fixtures: 001 already deployed, 002 new in this release. `users` stands for the app's tables.
one="$(mktemp -d)"; both="$(mktemp -d)"
cat > "$one/001_widgets.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS users (id serial PRIMARY KEY);
CREATE TABLE IF NOT EXISTS widgets (id serial PRIMARY KEY, name text NOT NULL);
SQL
cp "$one/001_widgets.sql" "$both/"
cat > "$both/002_widgets_color.sql" <<'SQL'
ALTER TABLE widgets ADD COLUMN IF NOT EXISTS color text;
SQL

# 1. Ledger present, one file pending: applies it, nothing left pending, prints the JSON line.
newdb pending; url="$NEWDB_URL"
MIGRATIONS_DIR="$one" DATABASE_URL="$url" bash "$MIGRATE" >/dev/null 2>&1
out="$(MIGRATIONS_DIR="$both" DATABASE_URL="$url" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 0 ]] && ok "pending: exit 0" || bad "pending: exit $code: $out"
echo "$out" | grep -q '"event_type":"migrations_release","applied":1,"pending":0,"version":"002_widgets_color.sql"' \
  && ok "pending: JSON line reports applied 1, pending 0, version" || bad "pending: no JSON line: $out"
[[ "$(psql "$url" -Atc "select count(*) from information_schema.columns where table_name='widgets' and column_name='color'")" == "1" ]] \
  && ok "pending: 002 applied" || bad "pending: 002 not applied"

# 2. Nothing pending: applied 0, exit 0.
out="$(MIGRATIONS_DIR="$both" DATABASE_URL="$url" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 0 ]] && echo "$out" | grep -q '"applied":0,"pending":0' && ok "up to date: applied 0" || bad "up to date: exit $code: $out"

# 3. App tables but no ledger (migrated by hand, never baselined): refused, nothing replayed.
newdb unbaselined; url="$NEWDB_URL"
psql "$url" -qc "CREATE TABLE users (id serial PRIMARY KEY)" >/dev/null
out="$(MIGRATIONS_DIR="$both" DATABASE_URL="$url" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 3 ]] && ok "unbaselined: exit 3" || bad "unbaselined: exit $code: $out"
echo "$out" | grep -q -- "--baseline-through" && ok "unbaselined: says how to baseline" || bad "unbaselined: no instructions: $out"
[[ "$(ledger "$url")" == "f" ]] && ok "unbaselined: no ledger created" || bad "unbaselined: ledger was created"
[[ "$(psql "$url" -Atc "select to_regclass('public.widgets') is null")" == "t" ]] && ok "unbaselined: nothing replayed" || bad "unbaselined: migrations replayed"

# 4. Empty database: refused, bootstrap first.
newdb empty; url="$NEWDB_URL"
out="$(MIGRATIONS_DIR="$both" DATABASE_URL="$url" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 3 ]] && echo "$out" | grep -qi "bootstrap" && ok "empty: exit 3, bootstrap first" || bad "empty: exit $code: $out"
[[ "$(ledger "$url")" == "f" ]] && ok "empty: no ledger created" || bad "empty: ledger was created"

# 5. An applied file was edited (drift): fails, applies nothing new.
newdb drift; url="$NEWDB_URL"
MIGRATIONS_DIR="$one" DATABASE_URL="$url" bash "$MIGRATE" >/dev/null 2>&1
edited="$(mktemp -d)"; cp "$both"/*.sql "$edited/"; echo "-- edited" >> "$edited/001_widgets.sql"
out="$(MIGRATIONS_DIR="$edited" DATABASE_URL="$url" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 1 ]] && echo "$out" | grep -q "checksum changed" && ok "drift: exit 1, checksum changed" || bad "drift: exit $code: $out"
[[ "$(psql "$url" -Atc "select count(*) from information_schema.columns where table_name='widgets' and column_name='color'")" == "0" ]] \
  && ok "drift: 002 not applied" || bad "drift: 002 applied despite drift"

# 6. No DATABASE_URL: usage error.
out="$(env -u DATABASE_URL MIGRATIONS_DIR="$both" bash "$RUN" 2>&1)"; code=$?
[[ $code -eq 2 ]] && ok "no DATABASE_URL: exit 2" || bad "no DATABASE_URL: exit $code: $out"

exit $fail
