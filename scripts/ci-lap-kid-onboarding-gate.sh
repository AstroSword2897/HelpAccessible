#!/usr/bin/env bash
# Fail if kid onboarding / kid_preference ships while the legal gate doc is unsigned.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE_DOC="$ROOT/docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md"

if [[ ! -f "$GATE_DOC" ]]; then
  echo "ci-lap-kid-onboarding-gate: missing $GATE_DOC" >&2
  exit 1
fi

if ! rg -q 'Legal review: _not recorded_' "$GATE_DOC"; then
  echo "ci-lap-kid-onboarding-gate: gate doc appears signed — OK"
  exit 0
fi

FAILED=0

fail() {
  echo "ci-lap-kid-onboarding-gate FAIL: $*" >&2
  FAILED=1
}

# No kid_preference *column* migrations while unsigned (comments about 064 are OK)
if ls "$ROOT"/migrations/*kid_preference* >/dev/null 2>&1; then
  fail "kid_preference migration file present while gate unsigned"
fi
if rg -n --glob '*.sql' \
  -e 'ADD[[:space:]]+COLUMN[[:space:]]+kid_preference' \
  -e '^[[:space:]]*kid_preference[[:space:]]+TEXT' \
  "$ROOT"/migrations >/dev/null 2>&1; then
  fail "kid_preference column definition in migrations while gate unsigned"
fi

# Kid POST must not be registered in production route module
if rg -n 'theme-preference/kid' \
  "$ROOT"/server/routes/registerLearnAndPlayRoutes.ts >/dev/null 2>&1; then
  fail "theme-preference/kid route registered while gate unsigned"
fi

# Picker must not be imported from production play routes
for f in \
  "$ROOT/client/src/pages/learn-and-play/ActivityPlay.tsx" \
  "$ROOT/client/src/pages/learn-and-play/PlayHome.tsx"
do
  if [[ -f "$f" ]] && rg -q 'InterestOnboardingPicker' "$f"; then
    fail "InterestOnboardingPicker imported from $f while gate unsigned"
  fi
done

# Prod-like env fixtures must not enable kid onboarding
if rg -n 'LAP_KID_ONBOARDING\s*=\s*[\"'\'']?(1|true|yes)' \
  "$ROOT"/.env.example "$ROOT"/deploy "$ROOT"/.github/workflows \
  2>/dev/null; then
  fail "LAP_KID_ONBOARDING enabled in committed config while gate unsigned"
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

echo "ci-lap-kid-onboarding-gate: kid onboarding remains blocked (gate unsigned)"
