#!/usr/bin/env bash
# Every Playtime surface must derive theme names from shared/learn-and-play/themeRegistry.ts.
# A hard-coded label is how MissionCard, the caregiver dashboard and ActivityPlay
# end up disagreeing about which world a child is in.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FAILED=0

# themeRegistry owns the label strings; tests may assert them.
LABEL_HITS="$(
  rg -n --glob '!**/*.test.ts' --glob '!**/*.test.tsx' \
     --glob '!shared/learn-and-play/themeRegistry.ts' \
     -e '"Train Station"' -e '"Dino Dig"' \
     client shared server 2>/dev/null || true
)"
if [[ -n "$LABEL_HITS" ]]; then
  echo "playtime-theme-consistency FAIL: hard-coded theme label outside themeRegistry:" >&2
  echo "$LABEL_HITS" >&2
  echo "Use themeLabel(themeId) instead." >&2
  FAILED=1
fi

# "default" is a resolution source, never a theme ID.
DEFAULT_HITS="$(
  rg -n --glob '!**/*.test.ts' --glob '!**/*.test.tsx' \
     -e 'themeId: *"default"' -e "themeId: *'default'" \
     -e 'theme: *"default"' \
     client shared server 2>/dev/null || true
)"
if [[ -n "$DEFAULT_HITS" ]]; then
  echo 'playtime-theme-consistency FAIL: "default" used as a theme ID:' >&2
  echo "$DEFAULT_HITS" >&2
  FAILED=1
fi

# Client surfaces must read the resolved payload, not re-derive a theme locally.
SURFACES=(
  client/src/pages/learn-and-play/ActivityPlay.tsx
  client/src/pages/dashboard/CaregiverLearnPlay.tsx
  client/src/pages/dashboard/RoutineEditorPage.tsx
)
for f in "${SURFACES[@]}"; do
  [[ -f "$f" ]] || continue
  if ! rg -q 'useResolvedLapTheme' "$f"; then
    echo "playtime-theme-consistency FAIL: $f does not use useResolvedLapTheme" >&2
    FAILED=1
  fi
done

# Train pack images must not reference dino_dig and vice versa.
PACK="shared/learn-and-play/activityDefinition.ts"
if [[ -f "$PACK" ]]; then
  TRAIN_BLOCK="$(awk '/train_station:/{flag=1} flag && /dino_dig:/{exit} flag{print}' "$PACK")"
  DINO_BLOCK="$(awk '/dino_dig:/{flag=1} flag && /^};/{exit} flag{print}' "$PACK")"
  if echo "$TRAIN_BLOCK" | rg -q 'dino_dig/'; then
    echo "playtime-theme-consistency FAIL: train_station pack references dino_dig assets" >&2
    FAILED=1
  fi
  if echo "$DINO_BLOCK" | rg -q 'train_station/'; then
    echo "playtime-theme-consistency FAIL: dino_dig pack references train_station assets" >&2
    FAILED=1
  fi
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

echo "playtime-theme-consistency: OK (single label source, no 'default' theme ID, no cross-theme assets)"
