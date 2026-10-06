#!/usr/bin/env bash
# Production code must not produce source:"ml" instructional candidates (AUX-90, ADR-004).
#
# Two checks over all production .ts/.tsx under server/, shared/ and client/ (tests excluded):
#  1. No `source: "ml"` construction anywhere, whatever the quoting or spacing.
#  2. No "ml" string literal at all (any quote style) outside the gate files that read it.
#     This also catches indirection such as `const s = "ml"; ({ source: s })`, which check 1
#     alone would miss.
# The gate itself still refuses to apply an ML decision without reviewer approval; this guard is
# the tripwire that flags the first ML producer for review.
#
# ML_GUARD_ROOT overrides the scanned root (used by ci-ml-target-labels.test.sh fixtures).
set -euo pipefail
ROOT="${ML_GUARD_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
DIRS=()
for d in server shared client; do [ -d "$ROOT/$d" ] && DIRS+=("$d"); done
if [ ${#DIRS[@]} -eq 0 ]; then
  echo "ERROR: nothing to scan under $ROOT" >&2
  exit 2
fi
cd "$ROOT"
GLOBS=(--glob '*.ts' --glob '*.tsx' --glob '!**/*.test.ts' --glob '!**/*.test.tsx')
# Files allowed to mention "ml": the source enum, the gate that reads it, and the route that
# rejects ML candidates. None of them constructs one (check 1 still covers them).
ALLOWED=(
  shared/instructional-safety/candidate.ts
  shared/instructional-safety/evaluate.ts
  shared/instructional-safety/gate.ts
  shared/instructional-safety/commit.ts
  server/routes/registerInstructionalSafetyRoutes.ts
)
EXCLUDE=()
for f in "${ALLOWED[@]}"; do EXCLUDE+=(--glob "!$f"); done

status=0
construct=$(rg -n "${GLOBS[@]}" "source[\"']?\\s*[:=]\\s*[\"'\`]ml[\"'\`]" "${DIRS[@]}" || true)
if [ -n "$construct" ]; then
  echo "ERROR: production code constructs source \"ml\" candidates:"
  echo "$construct"
  status=1
fi
literal=$(rg -n "${GLOBS[@]}" "${EXCLUDE[@]}" "[\"'\`]ml[\"'\`]" "${DIRS[@]}" || true)
if [ -n "$literal" ]; then
  echo "ERROR: \"ml\" string literal outside the instructional-safety gate files:"
  echo "$literal"
  echo "  An ML producer must go through review; see docs/INSTRUCTIONAL_SAFETY_LAYER.md."
  status=1
fi
if [ "$status" -eq 0 ]; then
  echo "OK: no production ML instructional candidates"
fi
exit "$status"
