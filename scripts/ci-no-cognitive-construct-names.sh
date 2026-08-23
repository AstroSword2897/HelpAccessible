#!/usr/bin/env bash
# Fail if legacy cognitive construct names appear outside the allowlist.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Allow play-comm ban-list definitions (they must mention the identifier to forbid it).
hits=$(rg -n --glob '!**/compat/v1State.ts' --glob '!**/bannedExplanation.ts' \
  --glob '!**/INSTRUCTIONAL_SAFETY_LAYER.md' --glob '!**/evaluate.test.ts' \
  --glob '!**/ci-no-cognitive-construct-names.sh' \
  --glob '!**/ci-no-play-comm-banned-fields.sh' \
  --glob '!**/play-comm/bannedFields.ts' \
  --glob '!**/play-comm/bannedFields.test.ts' \
  --glob '!**/LEARN_AND_PLAY_PLAY_COMM.md' \
  'cognitiveProcessingSpeed|cognitiveLoadScore' \
  "$ROOT" || true)
if [ -n "$hits" ]; then
  echo "ERROR: legacy cognitive construct names found:"
  echo "$hits"
  exit 1
fi
echo "OK: no cognitive construct names outside allowlist"
