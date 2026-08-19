#!/usr/bin/env bash
# Fail if legacy cognitive construct names appear outside the allowlist.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
hits=$(rg -n --glob '!**/compat/v1State.ts' --glob '!**/bannedExplanation.ts' \
  --glob '!**/INSTRUCTIONAL_SAFETY_LAYER.md' --glob '!**/evaluate.test.ts' \
  --glob '!**/ci-no-cognitive-construct-names.sh' \
  'cognitiveProcessingSpeed|cognitiveLoadScore' \
  "$ROOT" || true)
if [ -n "$hits" ]; then
  echo "ERROR: legacy cognitive construct names found:"
  echo "$hits"
  exit 1
fi
echo "OK: no cognitive construct names outside allowlist"
