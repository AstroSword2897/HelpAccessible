#!/usr/bin/env bash
# Expect privilege-guard to reject unauthorized auth and voice grants.
# Exit 0 = guard correctly failed. Exit 1 = guard incorrectly allowed the grant.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

cp "$ROOT/scripts/fixtures/privilege-guard-bad-grant.sql" "$TMP/999_unauthorized_auth_grant.sql"
cp "$ROOT/scripts/fixtures/privilege-guard-bad-voice-grant.sql" "$TMP/998_unauthorized_voice_grant.sql"

set +e
PRIVILEGE_GUARD_MIG_DIR="$TMP" bash "$ROOT/scripts/ci-privilege-guard.sh" >/tmp/privilege-guard-negative.out 2>&1
status=$?
set -e

if [ "$status" -eq 0 ]; then
  echo "privilege-guard-negative FAIL: guard accepted an unauthorized reserved-schema GRANT" >&2
  cat /tmp/privilege-guard-negative.out >&2 || true
  exit 1
fi

if ! rg -q 'privilege-guard FAIL' /tmp/privilege-guard-negative.out; then
  echo "privilege-guard-negative FAIL: expected FAIL message in output" >&2
  cat /tmp/privilege-guard-negative.out >&2 || true
  exit 1
fi

echo "privilege-guard-negative OK (correctly rejected unauthorized auth and voice GRANTs)"
