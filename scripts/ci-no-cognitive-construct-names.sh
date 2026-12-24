#!/usr/bin/env bash
# Fail if legacy cognitive construct names appear outside the allowlist.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Allow play-comm ban-list definitions (they must mention the identifier to forbid it).
# AV-01 (CI-1, 2026-12-23): the v1-state migration test and its doc row name the old field on purpose, like compat/v1State.ts.
hits=$(rg -n --glob '!**/compat/v1State.ts' --glob '!**/bannedExplanation.ts' \
  --glob '!**/INSTRUCTIONAL_SAFETY_LAYER.md' --glob '!**/evaluate.test.ts' \
  --glob '!**/ci-no-cognitive-construct-names.sh' \
  --glob '!**/ci-no-play-comm-banned-fields.sh' \
  --glob '!**/play-comm/bannedFields.ts' \
  --glob '!**/play-comm/bannedFields.test.ts' \
  --glob '!**/LEARN_AND_PLAY_PLAY_COMM.md' \
  --glob '!test/verification/adaptive/cases.ts' \
  --glob '!test/verification/adaptive/av01.transitions.test.ts' \
  --glob '!docs/verification/AV-01-adaptive-state.md' \
  'cognitiveProcessingSpeed|cognitiveLoadScore' \
  "$ROOT" || true)
if [ -n "$hits" ]; then
  echo "ERROR: legacy cognitive construct names found:"
  echo "$hits"
  exit 1
fi
echo "OK: no cognitive construct names outside allowlist"
