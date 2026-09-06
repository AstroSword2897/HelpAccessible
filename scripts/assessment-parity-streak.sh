#!/usr/bin/env bash
# Consume dated PARITY_*.json reports; STREAK of consecutive zero-defect days.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${1:-$ROOT/docs/assessment/reports}"
NEED="${ASSESSMENT_PARITY_STREAK_DAYS:-3}"

FILES=()
while IFS= read -r f; do
  FILES+=("$f")
done < <(ls -1 "$DIR"/PARITY_*.json 2>/dev/null | sort)

if [[ ${#FILES[@]} -eq 0 ]]; then
  echo "STREAK=0 NOT_VERIFIED"
  exit 0
fi

streak=0
for ((i=${#FILES[@]}-1; i>=0; i--)); do
  f="${FILES[$i]}"
  defects="$(python3 -c "import json; d=json.load(open('$f')); print(len(d.get('defects') or []))" 2>/dev/null || echo 99)"
  if [[ "$defects" -eq 0 ]]; then
    streak=$((streak + 1))
  else
    break
  fi
done

if [[ "$streak" -ge "$NEED" ]]; then
  echo "STREAK=${streak} VERIFIED"
else
  echo "STREAK=${streak} NOT_VERIFIED"
fi
