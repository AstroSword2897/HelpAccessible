#!/usr/bin/env bash
# Fail if play-comm sources introduce banned scoring/inference field identifiers
# as *new* property usage outside the allowlisted definition/test files.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PATTERN='engagementScore|complianceFlag|behaviorSeverity|avoidanceDetected|cognitiveProcessingSpeed|emotionEstimate|engagement_score|compliance_flag|behavior_severity|avoidance_detected|cognitive_processing_speed|emotion_estimate'

ALLOWLIST=(
  "shared/learn-and-play/play-comm/bannedFields.ts"
  "shared/learn-and-play/play-comm/bannedFields.test.ts"
  "server/routes/registerPlayCommRoutes.test.ts"
)

# Collect matches under play-comm + server play-comm storage when present.
SEARCH_PATHS=(
  "$ROOT/shared/learn-and-play/play-comm"
  "$ROOT/server/play-comm"
  "$ROOT/server/storage/db/playComm.ts"
  "$ROOT/server/storage/memory/playComm.ts"
  "$ROOT/server/routes/registerPlayCommRoutes.ts"
  "$ROOT/client/src/components/learn-and-play/play-comm"
  "$ROOT/client/src/lib/learn-and-play/play-comm"
  "$ROOT/client/src/hooks/learn-and-play"
  "$ROOT/shared/learn-and-play/worldState.ts"
  "$ROOT/shared/learn-and-play/environmentActivity.ts"
  "$ROOT/shared/learn-and-play/worldProgression.ts"
  "$ROOT/shared/learn-and-play/worldCustomization.ts"
  "$ROOT/server/storage/db/playtimeWorldProgress.ts"
  "$ROOT/server/storage/memory/playtimeWorldProgress.ts"
  "$ROOT/server/playtime"
  "$ROOT/server/routes/registerPlaytimeWorldStateRoutes.ts"
  "$ROOT/server/storage/db/playtimeWorldActivityLedger.ts"
  "$ROOT/server/storage/memory/playtimeWorldActivityLedger.ts"
  "$ROOT/client/src/components/learn-and-play/environmentAssetRegistry.ts"
  "$ROOT/client/src/components/learn-and-play/PlaytimeEnvironmentScene.tsx"
  "$ROOT/client/src/components/learn-and-play/EmbeddedActivityCard.tsx"
  "$ROOT/client/src/pages/child/tablet/environments"
)

existing=()
for p in "${SEARCH_PATHS[@]}"; do
  if [[ -e "$p" ]]; then
    existing+=("$p")
  fi
done

if [[ ${#existing[@]} -eq 0 ]]; then
  echo "ci-no-play-comm-banned-fields: no play-comm paths yet — ok"
  exit 0
fi

hits="$(rg -n -e "$PATTERN" "${existing[@]}" || true)"
if [[ -z "$hits" ]]; then
  echo "ci-no-play-comm-banned-fields: clean"
  exit 0
fi

# Filter allowlisted files (definitions + tests that intentionally mention names).
filtered=""
while IFS= read -r line; do
  [[ -z "$line" ]] && continue
  file="${line%%:*}"
  skip=0
  for allowed in "${ALLOWLIST[@]}"; do
    if [[ "$file" == *"$allowed" ]]; then
      skip=1
      break
    fi
  done
  if [[ $skip -eq 0 ]]; then
    filtered+="$line"$'\n'
  fi
done <<< "$hits"

if [[ -n "$filtered" ]]; then
  echo "Banned play-comm field identifier found outside allowlist:"
  echo "$filtered"
  exit 1
fi

echo "ci-no-play-comm-banned-fields: clean (allowlisted mentions only)"
