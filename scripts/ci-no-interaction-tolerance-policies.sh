#!/usr/bin/env bash
# Fail new adaptive policies that read interactionTolerance.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
hits=$(rg -n 'path:\s*"interactionTolerance"' "$ROOT/shared/adaptive/policies.ts" || true)
if [ -n "$hits" ]; then
  echo "ERROR: adaptive policies must not read interactionTolerance yet:"
  echo "$hits"
  exit 1
fi
echo "OK: no interactionTolerance policy conditions"
