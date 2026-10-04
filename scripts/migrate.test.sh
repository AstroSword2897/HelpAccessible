#!/usr/bin/env bash
# Tests for scripts/migrate.sh against a real Postgres. Needs ADMIN_DATABASE_URL (a database the
# test may CREATE/DROP databases from) and psql. Uses throwaway databases; drops them on exit.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RUN="$ROOT/scripts/migrate.sh"
: "${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required (e.g. postgres://user:pw@host:5432/postgres)}"
base="${ADMIN_DATABASE_URL%/*}"
dbs=()
fail=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }
newdb() { # sets NEWDB_URL (no subshell, so cleanup sees the database)
  local name="migrate_test_$1_$$"
  psql "$ADMIN_DATABASE_URL" -qc "CREATE DATABASE $name" >/dev/null
  dbs+=("$name")
  NEWDB_URL="$base/$name"
}
cleanup() { for d in "${dbs[@]:-}"; do [[ -n "$d" ]] || continue; psql "$ADMIN_DATABASE_URL" -qc "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1; done; }
trap cleanup EXIT

# Fixture migrations: one ordinary, one CONCURRENTLY (cannot run in a transaction), one down file.
fx="$(mktemp -d)"
cat > "$fx/001_widgets.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS widgets (id serial PRIMARY KEY, name text NOT NULL);
SQL
cat > "$fx/002_widgets_index.sql" <<'SQL'
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_widgets_name ON widgets (name);
SQL
cat > "$fx/002_widgets_index_down.sql" <<'SQL'
DROP INDEX IF EXISTS idx_widgets_name;
SQL

# 1. Fresh database: applies both up files in order, skips the down file, records the ledger.
newdb fresh; url="$NEWDB_URL"
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url" bash "$RUN" 2>&1)" && [[ "$out" == *"applied 2"* ]] && ok "fresh: applies 2" || bad "fresh: $out"
n="$(psql "$url" -Atc "select count(*) from public.schema_migrations")"
[[ "$n" == "2" ]] && ok "ledger has 2 rows" || bad "ledger rows=$n"
psql "$url" -Atc "select 1 from schema_migrations where filename like '%_down.sql'" | grep -q 1 && bad "down file recorded" || ok "down file not applied"

# 2. Second run: nothing to apply.
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url" bash "$RUN" 2>&1)" && [[ "$out" == *"applied 0"* ]] && ok "re-run: applies 0" || bad "re-run: $out"

# 3. --status names the deployed version and pending files.
cat > "$fx/003_gadgets.sql" <<'SQL'
CREATE TABLE IF NOT EXISTS gadgets (id serial PRIMARY KEY);
SQL
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url" bash "$RUN" --status 2>&1)"
[[ "$out" == *"version: 002_widgets_index.sql"* && "$out" == *"pending: 003_gadgets.sql"* ]] && ok "status: version + pending" || bad "status: $out"
psql "$url" -Atc "select to_regclass('gadgets')" | grep -q gadgets && bad "status applied something" || ok "status is read-only"

# 4. A failing migration stops the run and is not recorded.
cat > "$fx/004_broken.sql" <<'SQL'
SELECT * FROM does_not_exist;
SQL
MIGRATIONS_DIR="$fx" DATABASE_URL="$url" bash "$RUN" >/dev/null 2>&1 && bad "broken migration exited 0" || ok "broken migration fails the run"
psql "$url" -Atc "select count(*) from schema_migrations where filename = '004_broken.sql'" | grep -qx 0 && ok "failed file not recorded" || bad "failed file recorded"
psql "$url" -Atc "select count(*) from schema_migrations where filename = '003_gadgets.sql'" | grep -qx 1 && ok "files before the failure recorded" || bad "003 not recorded"
rm "$fx/004_broken.sql"

# 5. Editing an applied migration is refused.
echo "-- edited" >> "$fx/001_widgets.sql"
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url" bash "$RUN" 2>&1)" && bad "checksum change accepted" || { [[ "$out" == *"checksum changed"*"001_widgets.sql"* ]] && ok "checksum change refused" || bad "checksum: $out"; }

# 6. --baseline adopts a hand-migrated database without running anything.
newdb baseline; url2="$NEWDB_URL"
psql "$url2" -qc "CREATE TABLE widgets (id serial PRIMARY KEY, name text NOT NULL)" >/dev/null
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" --baseline 2>&1)" && [[ "$out" == *"baselined 3"* ]] && ok "baseline records 3" || bad "baseline: $out"
psql "$url2" -Atc "select to_regclass('gadgets')" | grep -q gadgets && bad "baseline ran a migration" || ok "baseline ran nothing"
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" 2>&1)" && [[ "$out" == *"applied 0"* ]] && ok "after baseline: applies 0" || bad "after baseline: $out"

# 7. No DATABASE_URL: usage error.
MIGRATIONS_DIR="$fx" DATABASE_URL= bash "$RUN" >/dev/null 2>&1 && bad "ran without DATABASE_URL" || ok "requires DATABASE_URL"

rm -rf "$fx"
exit "$fail"
