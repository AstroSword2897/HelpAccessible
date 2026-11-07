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
if [[ -z "$BASE_REF" ]]; then
  echo "ci-assessment-blm-untouched: no base ref found (set ASSESSMENT_BASE_REF)" >&2
  exit 1
fi
if ! git rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null; then
  echo "ci-assessment-blm-untouched: base ref '$BASE_REF' does not exist" >&2
  exit 1
fi
if ! MERGE_BASE="$(git merge-base "$BASE_REF" HEAD)"; then
  echo "ci-assessment-blm-untouched: cannot find a merge base for '$BASE_REF' and HEAD" >&2
  exit 1
fi
if ! CHANGED="$({
  git diff --name-only "$MERGE_BASE"...HEAD &&
    git diff --name-only HEAD &&
    git ls-files --others --exclude-standard
} | sort -u)"; then
  echo "ci-assessment-blm-untouched: failed to calculate changed files" >&2
  exit 1
fi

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

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi
echo "ci-assessment-blm-untouched: OK"
