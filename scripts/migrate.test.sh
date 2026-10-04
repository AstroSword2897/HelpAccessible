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

# 6. --baseline-through NNN adopts a hand-migrated database up to a chosen number without running
#    anything; the runner then applies only what is after it. A bare --baseline no longer exists.
newdb baseline; url2="$NEWDB_URL"
psql "$url2" -qc "CREATE TABLE widgets (id serial PRIMARY KEY, name text NOT NULL)" >/dev/null
MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" --baseline >/dev/null 2>&1 && bad "bare --baseline still accepted" || ok "bare --baseline is gone"
MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" --baseline-through 9x >/dev/null 2>&1 && bad "bad number accepted" || ok "--baseline-through validates NNN"
MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" --baseline-through 099 >/dev/null 2>&1 && bad "unknown number accepted" || ok "--baseline-through refuses a number with no file"
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" --baseline-through 002 2>&1)" && [[ "$out" == *"baselined 2"* ]] && ok "baseline-through 002 records 2" || bad "baseline-through: $out"
psql "$url2" -Atc "select to_regclass('gadgets')" | grep -q gadgets && bad "baseline ran a migration" || ok "baseline ran nothing"
out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" 2>&1)" && [[ "$out" == *"applied 1"* ]] && ok "after baseline: applies only 003" || bad "after baseline: $out"
psql "$url2" -Atc "select to_regclass('gadgets')" | grep -q gadgets && ok "003 really ran" || bad "003 did not run"

# 6a. Two migrations may share a number (069 does). A bare number cannot say which one ran, so it is
#     refused; an exact filename records everything up to and including that file, and the runner then
#     applies the other one.
dup="$(mktemp -d)"
echo "CREATE TABLE IF NOT EXISTS dup_a (id int);" > "$dup/001_first.sql"
echo "CREATE TABLE IF NOT EXISTS dup_b (id int);" > "$dup/002_alpha.sql"
echo "CREATE TABLE IF NOT EXISTS dup_c (id int);" > "$dup/002_beta.sql"
newdb dup; url4="$NEWDB_URL"
out="$(MIGRATIONS_DIR="$dup" DATABASE_URL="$url4" bash "$RUN" --baseline-through 002 2>&1)" && bad "ambiguous number accepted" || { [[ "$out" == *"002_alpha.sql"*"002_beta.sql"* ]] && ok "ambiguous number refused, both files listed" || bad "ambiguous msg: $out"; }
[[ "$(psql "$url4" -Atc "select to_regclass('public.schema_migrations') is not null")" == "f" ]] && ok "refusal recorded nothing" || { n=$(psql "$url4" -Atc "select count(*) from schema_migrations"); [[ "$n" == "0" ]] && ok "refusal recorded nothing" || bad "refusal recorded $n rows"; }
out="$(MIGRATIONS_DIR="$dup" DATABASE_URL="$url4" bash "$RUN" --baseline-through 002_alpha.sql 2>&1)" && [[ "$out" == *"baselined 2"* ]] && ok "exact filename records 001 and 002_alpha" || bad "filename baseline: $out"
out="$(MIGRATIONS_DIR="$dup" DATABASE_URL="$url4" bash "$RUN" 2>&1)" && [[ "$out" == *"applied 1"* ]] && psql "$url4" -Atc "select to_regclass('dup_c')" | grep -q dup_c && ok "the other 002 file is applied, not skipped" || bad "after filename baseline: $out"
MIGRATIONS_DIR="$dup" DATABASE_URL="$url4" bash "$RUN" --baseline-through 002_nope.sql >/dev/null 2>&1 && bad "unknown filename accepted" || ok "unknown filename refused"

# 6b. An invalid or missing migrations directory is an error, never "0 applied".
MIGRATIONS_DIR="$fx/does-not-exist" DATABASE_URL="$url2" bash "$RUN" >/dev/null 2>&1; [[ $? -eq 2 ]] && ok "missing MIGRATIONS_DIR -> exit 2" || bad "missing dir did not exit 2"
empty="$(mktemp -d)"; MIGRATIONS_DIR="$empty" DATABASE_URL="$url2" bash "$RUN" >/dev/null 2>&1 && bad "empty dir accepted" || ok "directory with no migrations -> error"

# 6c. A ledger entry whose file is gone (deleted or renamed) is refused in every mode.
mv "$fx/003_gadgets.sql" "$fx/003_gizmos.sql"
for m in "" --status; do
  out="$(MIGRATIONS_DIR="$fx" DATABASE_URL="$url2" bash "$RUN" $m 2>&1)" && bad "missing applied file accepted (${m:-apply})" || { [[ "$out" == *"no longer exists"*"003_gadgets.sql"* ]] && ok "ledger entry without a file refused (${m:-apply})" || bad "missing file msg: $out"; }
done
mv "$fx/003_gizmos.sql" "$fx/003_gadgets.sql"

# 6d. Two runners at once are serialized: a non-idempotent migration must not run twice or fail.
newdb race; url3="$NEWDB_URL"
race="$(mktemp -d)"
cat > "$race/001_slow.sql" <<'SQL'
SELECT pg_sleep(2);
CREATE TABLE race_marker (id int);
SQL
(MIGRATIONS_DIR="$race" DATABASE_URL="$url3" bash "$RUN" > "$race/a.out" 2>&1; echo $? > "$race/a.rc") &
(MIGRATIONS_DIR="$race" DATABASE_URL="$url3" bash "$RUN" > "$race/b.out" 2>&1; echo $? > "$race/b.rc") &
wait
[[ "$(cat "$race/a.rc")" == "0" && "$(cat "$race/b.rc")" == "0" ]] && ok "concurrent runners both succeed" || { bad "concurrent runners: a=$(cat "$race/a.rc") b=$(cat "$race/b.rc")"; head -3 "$race/a.out" "$race/b.out"; }
total=$(cat "$race/a.out" "$race/b.out" | grep -c 'applying 001_slow.sql'); [[ "$total" == "1" ]] && ok "migration applied exactly once across both runners" || bad "applied $total times"

# 7. No DATABASE_URL: usage error.
MIGRATIONS_DIR="$fx" DATABASE_URL= bash "$RUN" >/dev/null 2>&1 && bad "ran without DATABASE_URL" || ok "requires DATABASE_URL"

rm -rf "$fx"
exit "$fail"
