#!/usr/bin/env bash
# Regression tests for ci-lap-kid-onboarding-gate.sh.
#
# A gate that only ever passes is not a gate. These cases prove it opens on a
# clean tree, closes on each real violation, and does not fire on prose that
# merely mentions kid_preference.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE="$ROOT/scripts/ci-lap-kid-onboarding-gate.sh"
FAILED=0

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1" >&2; FAILED=1; }

# Builds a minimal repo skeleton the gate can inspect.
make_fixture() {
  local dir="$1" signed="${2:-unsigned}"
  mkdir -p "$dir"/{scripts,docs,migrations,deploy,.github/workflows} \
    "$dir"/server/routes "$dir"/client/src/pages/learn-and-play
  cp "$GATE" "$dir/scripts/"

  if [[ "$signed" == "signed" ]]; then
    printf 'Legal review: Approved by Counsel — 2026-09-30\n' \
      > "$dir/docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md"
  else
    printf 'Legal review: _not recorded_\n' \
      > "$dir/docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md"
  fi

  printf 'CREATE TABLE IF NOT EXISTS lap_theme_preference (override TEXT);\n' \
    > "$dir/migrations/063_lap_theme_preference.sql"
  printf 'export function registerLearnAndPlayRoutes() {}\n' \
    > "$dir/server/routes/registerLearnAndPlayRoutes.ts"
  printf 'export function ActivityPlay() { return null; }\n' \
    > "$dir/client/src/pages/learn-and-play/ActivityPlay.tsx"
  printf 'ENABLE_LEARN_AND_PLAY=1\n' > "$dir/.env.example"
}

run_gate() {
  bash "$1/scripts/ci-lap-kid-onboarding-gate.sh" >/dev/null 2>&1
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "== real repository =="
if bash "$GATE" >/dev/null 2>&1; then
  pass "gate passes on the current tree"
else
  fail "gate is red on the current tree"
fi

echo "== clean fixture =="
make_fixture "$TMP/clean"
if run_gate "$TMP/clean"; then
  pass "clean fixture passes"
else
  fail "clean fixture should pass"
fi

echo "== violation: kid_preference column in a migration =="
make_fixture "$TMP/col"
cat > "$TMP/col/migrations/064_kid.sql" <<'SQL'
ALTER TABLE lap_theme_preference ADD COLUMN kid_preference TEXT;
SQL
if run_gate "$TMP/col"; then
  fail "gate missed a kid_preference column migration"
else
  pass "gate blocks a kid_preference column migration"
fi

echo "== violation: migration filename =="
make_fixture "$TMP/file"
printf -- '-- placeholder\n' > "$TMP/file/migrations/064_kid_preference.sql"
if run_gate "$TMP/file"; then
  fail "gate missed a kid_preference migration filename"
else
  pass "gate blocks a kid_preference migration filename"
fi

echo "== violation: kid route registered =="
make_fixture "$TMP/route"
cat > "$TMP/route/server/routes/registerLearnAndPlayRoutes.ts" <<'TS'
app.post("/api/learn-and-play/theme-preference/kid", handler);
TS
if run_gate "$TMP/route"; then
  fail "gate missed a registered kid route"
else
  pass "gate blocks a registered kid route"
fi

echo "== violation: picker imported into play route =="
make_fixture "$TMP/picker"
cat > "$TMP/picker/client/src/pages/learn-and-play/ActivityPlay.tsx" <<'TSX'
import { InterestOnboardingPicker } from "@/components/learn-and-play/InterestOnboardingPicker";
TSX
if run_gate "$TMP/picker"; then
  fail "gate missed the picker import"
else
  pass "gate blocks the picker import"
fi

echo "== violation: flag enabled in committed config =="
make_fixture "$TMP/flag"
printf 'LAP_KID_ONBOARDING=1\n' >> "$TMP/flag/.env.example"
if run_gate "$TMP/flag"; then
  fail "gate missed LAP_KID_ONBOARDING=1"
else
  pass "gate blocks LAP_KID_ONBOARDING=1"
fi

echo "== no false positive: prose mentioning kid_preference =="
make_fixture "$TMP/prose"
cat >> "$TMP/prose/migrations/063_lap_theme_preference.sql" <<'SQL'
-- kid_preference is migration 064 after legal sign-off — do not add it here.
SQL
cat >> "$TMP/prose/docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md" <<'MD'
Blocked: kid_preference column, POST theme-preference/kid, InterestOnboardingPicker.
MD
if run_gate "$TMP/prose"; then
  pass "comments and docs do not trip the gate"
else
  fail "gate false-positives on prose"
fi

echo "== signed gate opens the path =="
make_fixture "$TMP/signed" signed
cat > "$TMP/signed/server/routes/registerLearnAndPlayRoutes.ts" <<'TS'
app.post("/api/learn-and-play/theme-preference/kid", handler);
TS
if run_gate "$TMP/signed"; then
  pass "signed gate permits the kid path"
else
  fail "signed gate should permit the kid path"
fi

printf '\n'
if [[ "$FAILED" -ne 0 ]]; then
  echo "ci-lap-kid-onboarding-gate.test: FAILED"
  exit 1
fi
echo "ci-lap-kid-onboarding-gate.test: OK"
