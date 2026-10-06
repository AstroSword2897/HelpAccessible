#!/usr/bin/env bash
# Production commit paths must not apply source:"ml" candidates.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
hits=$(rg -n --glob '*.ts' --glob '*.tsx' --glob '!**/*.test.ts' --glob '!**/*.test.tsx' \
  --glob '!**/mlTargetLabels.ts' \
  'source:\s*"ml"' \
  "$ROOT/server" "$ROOT/shared/adaptive" "$ROOT/shared/behavior" \
  "$ROOT/shared/instructional-safety" "$ROOT/client" || true)
if [ -n "$hits" ]; then
  echo "ERROR: production code emits source ml candidates:"
  echo "$hits"
  exit 1
fi
echo "OK: no production ML instructional candidates"
