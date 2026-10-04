#!/usr/bin/env bash
#
# Deploy/rollback drill self-test.
#
# Three mandatory controls:
#   1. GOOD CONTROL:
#      deploy N -> upgrade N+1 -> rollback N must succeed.
#
#   2. NEGATIVE CONTROL:
#      DRILL_SELFTEST_BREAK_ROLLBACK=1 ships a contract (non-expand-only) migration with N+1.
#      The drill must pass the upgrade and then fail AT THE ROLLBACK, because N can no longer
#      serve the data. A drill that cannot fail on a broken rollback proves nothing.
#
#   3. READINESS CONTROL:
#      DRILL_READY_TIMEOUT_SEC=1 gives each release one second to become ready, which it cannot. The drill
#      must fail with "did not become ready", never carry on to its smoke tests.
#
# Each control sets its own variables explicitly, so values exported by the caller cannot leak between them.
#
# Requirements: same environment as drill-deploy-rollback.sh.
#

set -uo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
DRILL="$ROOT/scripts/drill-deploy-rollback.sh"

if [[ ! -f "$DRILL" ]]; then
    echo "FAIL drill script not found: $DRILL" >&2
    exit 1
fi
if [[ ! -x "$DRILL" ]]; then
    echo "FAIL drill script is not executable: $DRILL" >&2
    exit 1
fi

SELFTEST_DIR="$(mktemp -d "${TMPDIR:-/tmp}/deploy-drill-selftest.XXXXXX")"
trap 'rm -rf -- "$SELFTEST_DIR"' EXIT
GOOD_LOG="$SELFTEST_DIR/good.log"
BROKEN_LOG="$SELFTEST_DIR/broken.log"
fail=0

run_drill() {
    local log="$1"
    "$DRILL" >"$log" 2>&1
}

echo "=== DEPLOY/ROLLBACK DRILL SELF-TEST ==="
echo "root: $ROOT"
echo

echo "[1/3] Testing deploy -> upgrade -> rollback..."
if DRILL_SELFTEST_BREAK_ROLLBACK=0 DRILL_READY_TIMEOUT_SEC=120 run_drill "$GOOD_LOG"; then
    echo "PASS good cycle succeeded"
    grep '^deploy-drill: PASS' "$GOOD_LOG" || true
else
    echo "FAIL good cycle did not succeed"
    echo "--- last 40 lines ---"; tail -40 "$GOOD_LOG" || true; echo "--- end ---"
    fail=1
fi
echo

echo "[2/3] Testing that a broken rollback is detected..."
if DRILL_SELFTEST_BREAK_ROLLBACK=1 DRILL_READY_TIMEOUT_SEC=120 run_drill "$BROKEN_LOG"; then
    echo "FAIL broken rollback was accepted"
    fail=1
elif grep -q "step 2 ok" "$BROKEN_LOG" && ! grep -q "step 3 ok" "$BROKEN_LOG" && grep -q "deploy-drill: FAIL" "$BROKEN_LOG"; then
    echo "PASS broken rollback was detected at the rollback step"
    grep "deploy-drill: FAIL" "$BROKEN_LOG" | head -1
else
    echo "FAIL broken rollback failed at the wrong step or for an unexpected reason"
    echo "--- last 40 lines ---"; tail -40 "$BROKEN_LOG" || true; echo "--- end ---"
    fail=1
fi
echo

echo "[3/3] Testing that a release which never becomes ready fails the drill..."
READY_LOG="$SELFTEST_DIR/ready.log"
if DRILL_SELFTEST_BREAK_ROLLBACK=0 DRILL_READY_TIMEOUT_SEC=1 run_drill "$READY_LOG"; then
    echo "FAIL a release that never became ready was accepted"
    fail=1
elif grep -q "did not become ready" "$READY_LOG"; then
    echo "PASS readiness timeout fails the drill"
else
    echo "FAIL readiness control failed for an unexpected reason"
    tail -40 "$READY_LOG" || true
    fail=1
fi
echo

if (( fail == 0 )); then
    echo "PASS deploy/rollback drill self-test"
    echo "The positive control and both negative controls behaved correctly."
else
    echo "FAIL deploy/rollback drill self-test"
    echo "The drill cannot currently be considered proven."
fi
exit "$fail"
