#!/usr/bin/env bash
# Playtime must never edit behavioral-learning-module internals.
# Compares the current branch against a base ref and fails on any forbidden path.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BASE_REF="${PLAYTIME_BASE_REF:-}"
if [[ -z "$BASE_REF" ]]; then
  for candidate in origin/main main; do
    if git rev-parse --verify --quiet "$candidate" >/dev/null; then
      BASE_REF="$candidate"
      break
    fi
  done
fi

if [[ -z "$BASE_REF" ]]; then
  echo "playtime-blm-untouched: no base ref found (set PLAYTIME_BASE_REF)" >&2
  exit 1
fi

if ! git rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null; then
  echo "playtime-blm-untouched: base ref '$BASE_REF' does not exist" >&2
  exit 1
fi

if ! MERGE_BASE="$(git merge-base "$BASE_REF" HEAD)"; then
  echo "playtime-blm-untouched: cannot find a merge base for '$BASE_REF' and HEAD" >&2
  exit 1
fi

FORBIDDEN=(
  'shared/behavior/engine/'
  'shared/behavior/interventionRules.ts'
  'server/journeyEngine.ts'
  'server/adaptiveEngine.ts'
  'server/crisisEngine.ts'
)

# Include committed diff plus working tree so a dirty checkout cannot sneak through.
if ! CHANGED="$({
  git diff --name-only "$MERGE_BASE"...HEAD &&
    git diff --name-only HEAD &&
    git ls-files --others --exclude-standard
} | sort -u)"; then
  echo "playtime-blm-untouched: failed to calculate changed files" >&2
  exit 1
fi

# Plan 0.1: paths an owner-approved exception allows for the current rule-set version. A malformed exceptions
# file allows nothing.
ALLOWED="$(node scripts/blm-wall-exceptions.mjs)" || ALLOWED=""

FAILED=0
for path in "${FORBIDDEN[@]}"; do
  while IFS= read -r file; do
    [[ -z "$file" ]] && continue
    case "$file" in
      "$path"*)
        if [[ -n "$ALLOWED" ]] && grep -qxF -- "$file" <<< "$ALLOWED"; then
          echo "playtime-blm-untouched: $file allowed by release/blm-wall-exceptions.json"
          continue
        fi
        echo "playtime-blm-untouched FAIL: $file touches BLM wall ($path)" >&2
        FAILED=1
        ;;
    esac
  done <<< "$CHANGED"
done

# calculateStars signature must stay stable (theme must never reach scoring).
if rg -n 'export function calculateStars' shared/ server/ >/dev/null 2>&1; then
  if rg -n 'calculateStars\([^)]*theme' shared/ server/ client/ >/dev/null 2>&1; then
    echo "playtime-blm-untouched FAIL: calculateStars call site passes a theme argument" >&2
    FAILED=1
  fi
fi

# The wall is only enforceable if CODEOWNERS still claims these paths.
CODEOWNERS=".github/CODEOWNERS"
if [[ ! -f "$CODEOWNERS" ]]; then
  echo "playtime-blm-untouched FAIL: missing $CODEOWNERS" >&2
  FAILED=1
else
  for path in "${FORBIDDEN[@]}"; do
    if ! rg -qF "$path" "$CODEOWNERS"; then
      echo "playtime-blm-untouched FAIL: $path is not covered by CODEOWNERS" >&2
      FAILED=1
    fi
  done
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

echo "playtime-blm-untouched: OK (base ${BASE_REF}, BLM paths clean, CODEOWNERS intact)"
