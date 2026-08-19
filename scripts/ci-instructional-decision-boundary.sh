#!/usr/bin/env bash
# Only commit.ts may import/call insertInstructionalDecision in production shared/server engines.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
hits=$(rg -n --glob '*.ts' --glob '!**/commit.ts' --glob '!**/storage/**' --glob '!**/*.test.ts' \
  'insertInstructionalDecision' \
  "$ROOT/shared" "$ROOT/server" || true)
# Allow the storage method name on IStorage types.ts
filtered=$(echo "$hits" | grep -v 'server/storage/types.ts' || true)
if [ -n "${filtered}" ]; then
  echo "ERROR: insertInstructionalDecision used outside commit.ts / storage:"
  echo "$filtered"
  exit 1
fi
echo "OK: instructional decision write boundary"
