#!/usr/bin/env bash
#
# Backup/restore drill self-test.
#
# This test has two mandatory controls:
#   1. GOOD CONTROL:
#      A normal restore must succeed.
#
#   2. NEGATIVE CONTROL:
#      DRILL_SELFTEST_CORRUPT=1 must cause the restore drill to detect
#      the intentional data corruption and fail specifically because
#      critical restored data differs.
#
#   3. SHADOW CONTROL:
#      DRILL_SELFTEST_CORRUPT=shadow deletes only the aac.tablet_events shadow row; the drill must
#      fail for the same reason, so losing the AAC dual-write copy cannot pass unnoticed.
#
# A green result is valid only if ALL controls behave as expected. Each control sets
# DRILL_SELFTEST_CORRUPT itself, so a value exported by the caller cannot leak into the good run.
#
# Requirements:
#   - Must run in the same environment as drill-backup-restore.sh
#   - drill-backup-restore.sh must support DRILL_SELFTEST_CORRUPT=1
#

set -uo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

DRILL="$ROOT/scripts/drill-backup-restore.sh"

if [[ ! -f "$DRILL" ]]; then
    echo "FAIL drill script not found: $DRILL" >&2
    exit 1
fi

if [[ ! -x "$DRILL" ]]; then
    echo "FAIL drill script is not executable: $DRILL" >&2
    exit 1
fi

# Not named TMPDIR: that would replace the temp directory every child process (and the drill's
# own mktemp) inherits.
SELFTEST_DIR="$(mktemp -d "${TMPDIR:-/tmp}/backup-drill-selftest.XXXXXX")"
trap 'rm -rf -- "$SELFTEST_DIR"' EXIT

GOOD_LOG="$SELFTEST_DIR/good.log"
CORRUPT_LOG="$SELFTEST_DIR/corrupt.log"

fail=0

# Runs the drill with the caller's environment; a prefix assignment such as
# `DRILL_SELFTEST_CORRUPT=1 run_drill ...` is exported to the drill for that call.
run_drill() {
    local log="$1"
    "$DRILL" >"$log" 2>&1
}

echo "=== BACKUP/RESTORE DRILL SELF-TEST ==="
echo "root: $ROOT"
echo

# ---------------------------------------------------------------------------
# CONTROL 1: GOOD RESTORE
# ---------------------------------------------------------------------------

echo "[1/3] Testing known-good restore..."

if DRILL_SELFTEST_CORRUPT=0 run_drill "$GOOD_LOG"; then
    echo "PASS good restore succeeded"
else
    echo "FAIL good restore did not succeed"
    echo
    echo "--- last 40 lines of good restore ---"
    tail -40 "$GOOD_LOG" || true
    echo "--- end good restore ---"
    fail=1
fi

echo

# ---------------------------------------------------------------------------
# CONTROL 2: INTENTIONAL CORRUPTION
# ---------------------------------------------------------------------------

echo "[2/3] Testing corruption detection..."

if DRILL_SELFTEST_CORRUPT=1 run_drill "$CORRUPT_LOG"; then
    echo "FAIL corrupted restore was accepted"
    echo "The drill's integrity check did not detect the intentional corruption."
    fail=1
else
    # A failure is expected, but only the correct failure proves the
    # negative control worked.
    if grep -Fq "critical data differs after restore" "$CORRUPT_LOG"; then
        echo "PASS intentional corruption was detected"
    else
        echo "FAIL corrupted restore failed for an unexpected reason"
        echo
        echo "--- last 40 lines of corrupted restore ---"
        tail -40 "$CORRUPT_LOG" || true
        echo "--- end corrupted restore ---"
        fail=1
    fi
fi

echo

# ---------------------------------------------------------------------------
# CONTROL 3: SHADOW-ONLY CORRUPTION
# ---------------------------------------------------------------------------

echo "[3/3] Testing AAC shadow corruption detection..."

SHADOW_LOG="$SELFTEST_DIR/shadow.log"
if DRILL_SELFTEST_CORRUPT=shadow run_drill "$SHADOW_LOG"; then
    echo "FAIL a lost aac.tablet_events shadow row was accepted"
    fail=1
elif grep -Fq "critical data differs after restore" "$SHADOW_LOG" && grep -Fq "aac.tablet_events" "$SHADOW_LOG"; then
    echo "PASS lost shadow row was detected in aac.tablet_events"
else
    echo "FAIL shadow corruption failed for an unexpected reason"
    tail -40 "$SHADOW_LOG" || true
    fail=1
fi

echo

# ---------------------------------------------------------------------------
# FINAL VERDICT
# ---------------------------------------------------------------------------

if (( fail == 0 )); then
    echo "PASS backup/restore drill self-test"
    echo "The positive control and both negative controls behaved correctly."
else
    echo "FAIL backup/restore drill self-test"
    echo "The drill cannot currently be considered proven."
fi

exit "$fail"
