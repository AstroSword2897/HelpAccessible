#!/usr/bin/env bash
# Expect privilege-guard to REJECT each unauthorized grant fixture, one fixture per run:
# - an auth grant with no ADR-002 citation;
# - an aac grant in a migration that cites no ADR and that no ADR names (an ADR naming a different
#   migration, as ADR-008 §8 names 077, must not cover it).
# Exit 0 = guard correctly failed on every fixture. Exit 1 = guard incorrectly allowed one.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

expect_rejected() { # expect_rejected <fixture> <migration file name> <what>
  local dir="$TMP/$2"
  mkdir -p "$dir"
  cp "$ROOT/scripts/fixtures/$1" "$dir/$2"
  set +e
  PRIVILEGE_GUARD_MIG_DIR="$dir" bash "$ROOT/scripts/ci-privilege-guard.sh" >"$dir/out" 2>&1
  local status=$?
  set -e
  if [ "$status" -eq 0 ] || ! rg -q 'privilege-guard FAIL' "$dir/out"; then
    echo "privilege-guard-negative FAIL: guard accepted $3 (expected rejection)" >&2
    cat "$dir/out" >&2 || true
    exit 1
  fi
  echo "privilege-guard-negative OK (correctly rejected $3)"
}

expect_rejected privilege-guard-bad-grant.sql 999_unauthorized_auth_grant.sql "unauthorized auth GRANT"
expect_rejected privilege-guard-bad-aac-grant.sql 998_unauthorized_aac_grant.sql "aac GRANT in a migration no ADR names"
