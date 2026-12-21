#!/usr/bin/env bash
# Regression tests for ci-migration-numbers.sh. A gate that only ever passes is not a gate:
# each case below proves it opens on a clean tree and closes on one specific violation.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE="$ROOT/scripts/ci-migration-numbers.sh"
FAILED=0

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1" >&2; FAILED=1; }

make_fixture() {
  local dir="$1"
  mkdir -p "$dir/scripts" "$dir/migrations"
  cp "$GATE" "$dir/scripts/"
  printf '# migrations\n' > "$dir/migrations/README.md"
  printf 'SELECT 1;\n' > "$dir/migrations/067_child_mode_locks.sql"
  printf 'SELECT 1;\n' > "$dir/migrations/068_playtime_settings.sql"
  printf 'SELECT 1;\n' > "$dir/migrations/068_playtime_settings_down.sql"
}

run_gate() { bash "$1/scripts/ci-migration-numbers.sh" >/dev/null 2>&1; }

expect_pass() { if run_gate "$1"; then pass "$2"; else fail "$2 (gate failed)"; fi; }
expect_fail() { if run_gate "$1"; then fail "$2 (gate passed)"; else pass "$2"; fi; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "== real repository =="
if bash "$GATE" >/dev/null 2>&1; then pass "gate passes on the current tree"; else fail "gate is red on the current tree"; fi

echo "== fixtures =="
make_fixture "$TMP/clean"
expect_pass "$TMP/clean" "clean fixture with an up/down pair passes"

make_fixture "$TMP/dup"
printf 'SELECT 1;\n' > "$TMP/dup/migrations/067_another_change.sql"
expect_fail "$TMP/dup" "two up-migrations sharing 067 fail"

make_fixture "$TMP/allow"
printf 'SELECT 1;\n' > "$TMP/allow/migrations/069_playtime_world_activity_ledger.sql"
printf 'SELECT 1;\n' > "$TMP/allow/migrations/069_screen_time_override.sql"
expect_pass "$TMP/allow" "the historical 069 pair (allowlisted) passes"

make_fixture "$TMP/third"
printf 'SELECT 1;\n' > "$TMP/third/migrations/069_playtime_world_activity_ledger.sql"
printf 'SELECT 1;\n' > "$TMP/third/migrations/069_screen_time_override.sql"
printf 'SELECT 1;\n' > "$TMP/third/migrations/069_something_new.sql"
expect_fail "$TMP/third" "a third 069 file fails (allowlist cannot grow silently)"

make_fixture "$TMP/name"
printf 'SELECT 1;\n' > "$TMP/name/migrations/70_missing_padding.sql"
expect_fail "$TMP/name" "a misnamed migration fails"

make_fixture "$TMP/orphan"
printf 'SELECT 1;\n' > "$TMP/orphan/migrations/067_no_such_up_down.sql"
expect_fail "$TMP/orphan" "a _down file without its up migration fails"

# F-1 (docs/backlog/F-1-down-migrations-required.md): from 075 on, an up migration needs its _down.
make_fixture "$TMP/nodown"
printf 'SELECT 1;\n' > "$TMP/nodown/migrations/075_needs_rollback.sql"
expect_fail "$TMP/nodown" "an up migration at the cut-off (075) without a _down fails"

make_fixture "$TMP/withdown"
printf 'SELECT 1;\n' > "$TMP/withdown/migrations/075_needs_rollback.sql"
printf 'SELECT 1;\n' > "$TMP/withdown/migrations/075_needs_rollback_down.sql"
expect_pass "$TMP/withdown" "an up migration at the cut-off with its _down passes"

make_fixture "$TMP/grandfathered"
printf 'SELECT 1;\n' > "$TMP/grandfathered/migrations/074_old_change.sql"
expect_pass "$TMP/grandfathered" "an up migration below the cut-off (074) without a _down passes"

make_fixture "$TMP/later"
printf 'SELECT 1;\n' > "$TMP/later/migrations/120_future_change.sql"
expect_fail "$TMP/later" "a later up migration (120) without a _down fails"

if [[ "$FAILED" -ne 0 ]]; then
  echo "ci-migration-numbers.test.sh: FAILED" >&2
  exit 1
fi
echo "ci-migration-numbers.test.sh: all cases passed"
