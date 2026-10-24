#!/usr/bin/env bash
# Assessment modules must not import BLM / Learn-and-Play internals.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FAILED=0

check_imports() {
  local dir="$1"
  if [[ ! -d "$dir" ]]; then
    return 0
  fi
  if rg -n 'from ["'\'']@?\.?\.?/?shared/behavior|from ["'\'']@shared/behavior|from ["'\'']\.\./behavior|server/behavior|shared/learn-and-play|@shared/learn-and-play' "$dir" 2>/dev/null; then
    echo "ci-assessment-blm-untouched FAIL: forbidden import under $dir" >&2
    FAILED=1
  fi
}

check_imports shared/assessment
check_imports server/assessment

# Diff wall vs base (like playtime)
BASE_REF="${ASSESSMENT_BASE_REF:-}"
if [[ -z "$BASE_REF" ]]; then
  for candidate in origin/main main; do
    if git rev-parse --verify --quiet "$candidate" >/dev/null; then
      BASE_REF="$candidate"
      break
    fi
  done
fi
if [[ -n "$BASE_REF" ]]; then
  MERGE_BASE="$(git merge-base "$BASE_REF" HEAD 2>/dev/null || echo "$BASE_REF")"
  CHANGED="$(git diff --name-only "$MERGE_BASE"...HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard)"
  # Plan 0.1: paths an owner-approved exception allows for the current rule-set version.
  ALLOWED="$(node scripts/blm-wall-exceptions.mjs)" || ALLOWED=""
  while IFS= read -r file; do
    [[ -z "$file" ]] && continue
    case "$file" in
      shared/behavior/engine/*|shared/behavior/interventionRules.ts|server/journeyEngine.ts|server/adaptiveEngine.ts|server/crisisEngine.ts)
        if [[ -n "$ALLOWED" ]] && grep -qxF -- "$file" <<< "$ALLOWED"; then
          echo "ci-assessment-blm-untouched: $file allowed by release/blm-wall-exceptions.json"
          continue
        fi
        echo "ci-assessment-blm-untouched FAIL: $file touches BLM wall" >&2
        FAILED=1
        ;;
    esac
  done <<< "$CHANGED"
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi
echo "ci-assessment-blm-untouched: OK"
