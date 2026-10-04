#!/usr/bin/env bash
# The drill must pass on a good restore and fail on a corrupted one — otherwise a green drill
# proves nothing. Needs the same environment as drill-backup-restore.sh.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0

if bash "$ROOT/scripts/drill-backup-restore.sh" > /tmp/drill-good.log 2>&1; then
  echo "ok   good restore passes"
else
  echo "FAIL good restore did not pass:"; tail -20 /tmp/drill-good.log; fail=1
fi

if DRILL_SELFTEST_CORRUPT=1 bash "$ROOT/scripts/drill-backup-restore.sh" > /tmp/drill-corrupt.log 2>&1; then
  echo "FAIL corrupted restore passed — the drill cannot detect data loss"; fail=1
elif grep -q "critical data differs after restore" /tmp/drill-corrupt.log; then
  echo "ok   corrupted restore is caught by the critical-data check"
else
  echo "FAIL corrupted restore failed for another reason:"; tail -20 /tmp/drill-corrupt.log; fail=1
fi

exit "$fail"
