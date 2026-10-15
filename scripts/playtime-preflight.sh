#!/usr/bin/env bash
# Playtime Week-1 preflight ("prod truth"). Run before every rollout step.
#
#   bash scripts/playtime-preflight.sh                 # static walls only
#   bash scripts/playtime-preflight.sh --database      # static + live migration 063
#
# DATABASE_URL without --database does NOT verify the DB.
# Exit 0 only when every requested wall holds. Prints a decision block at the end.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

WANT_DATABASE=0
for arg in "$@"; do
  case "$arg" in
    --database) WANT_DATABASE=1 ;;
    --help|-h)
      cat <<'USAGE'
Usage:
  bash scripts/playtime-preflight.sh              # static walls
  bash scripts/playtime-preflight.sh --database   # static + live 063 (needs DATABASE_URL + psql)
USAGE
      exit 0
      ;;
  esac
done

FAILED=0
WARNED=0
DB_STATUS="NOT_VERIFIED"
DB_REASON="DATABASE_URL_NOT_SET"

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1" >&2; FAILED=1; }
warn() { printf '  warn  %s\n' "$1"; WARNED=1; }

section() { printf '\n== %s ==\n' "$1"; }

print_db_verdict() {
  printf '\nmigration 063:\n'
  printf 'STATUS = %s\n' "$DB_STATUS"
  printf 'REASON = %s\n' "$DB_REASON"
  printf 'REQUIRED_FOR = W1 release verification\n'
}

section "1. Kid onboarding wall (legal gate)"
if bash scripts/ci-lap-kid-onboarding-gate.sh >/tmp/playtime-kid-gate.log 2>&1; then
  pass "kid onboarding blocked / gate script green"
else
  cat /tmp/playtime-kid-gate.log >&2
  fail "kid onboarding gate script"
fi

if bash scripts/ci-lap-kid-onboarding-gate.test.sh >/tmp/playtime-kid-gate-test.log 2>&1; then
  pass "gate proven to block real violations (regression suite)"
else
  cat /tmp/playtime-kid-gate-test.log >&2
  fail "kid gate regression suite"
fi

if rg -q 'Legal review: _not recorded_' docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md; then
  pass "legal gate still unsigned -> kid picker must stay dark (does not block caregiver-only ship)"
else
  warn "legal gate looks signed - P0.5 (064 + kid POST + picker) is now unblocked"
fi

section "2. BLM walls"
if bash scripts/ci-playtime-blm-untouched.sh; then
  :
else
  fail "BLM wall check"
fi

section "3. Theme asset paths"
if bash scripts/ci-lap-theme-assets.sh; then
  :
else
  fail "theme asset path check"
fi

section "4. Asset weight budget"
if bash scripts/playtime-asset-budget.sh; then
  :
else
  fail "first-activity asset budget"
fi

section "5. Theme label / ID consistency"
if bash scripts/ci-playtime-theme-consistency.sh; then
  :
else
  fail "theme consistency check"
fi

section "5b. Prohibited reward mechanics (AU-PLAY-05)"
if bash scripts/ci-playtime-no-reward-mechanics.sh; then
  :
else
  fail "prohibited reward mechanics check"
fi

section "6. Flags in committed config"
if rg -n 'LAP_KID_ONBOARDING\s*[=:]\s*"?(1|true|yes)' \
  .env.example deploy .github/workflows 2>/dev/null; then
  fail "LAP_KID_ONBOARDING enabled somewhere in committed config"
else
  pass "no committed config enables kid onboarding"
fi

ILLUS_ENABLED="${LAP_ILLUSTRATED_WORLD:-unset}"
ILLUS_PERCENT="${LAP_ILLUSTRATED_WORLD_PERCENT:-0}"
printf '  info  LAP_ILLUSTRATED_WORLD=%s LAP_ILLUSTRATED_WORLD_PERCENT=%s\n' \
  "$ILLUS_ENABLED" "$ILLUS_PERCENT"
if [[ "$ILLUS_PERCENT" != "0" ]]; then
  warn "percent > 0 in this shell - only valid after Day 1+2+household RUM gates"
fi

section "7. Kid route absent from production router"
if rg -q 'theme-preference/kid' server/routes/registerLearnAndPlayRoutes.ts; then
  fail "kid POST route registered"
else
  pass "no kid POST route"
fi

section "8. Unit + route suites"
if npx vitest run \
  shared/learn-and-play/resolveLapTheme.test.ts \
  shared/learn-and-play/themeRegistry.test.ts \
  shared/learn-and-play/scoringIsolation.test.ts \
  shared/learn-and-play/sceneRegistry.test.ts \
  client/src/components/learn-and-play/gameFeel/particles.test.ts \
  client/src/lib/learn-and-play/playtimeRum.test.ts \
  client/src/hooks/learn-and-play/useResolvedLapTheme.test.tsx \
  client/src/components/learn-and-play/StorybookFrame.test.tsx \
  client/src/components/learn-and-play/TrialCanvas.a11y.test.tsx \
  client/src/pages/learn-and-play/ActivityPlay.test.tsx \
  shared/learn-and-play/activityDefinition.test.ts \
  shared/learn-and-play/syntheticUsers.test.ts \
  server/routes/registerLearnAndPlayRoutes.theme.test.ts \
  server/routes/registerLearnAndPlayRoutes.golden.test.ts \
  server/routes/registerLearnAndPlayRoutes.syntheticUsers.test.ts \
  client/src/pages/learn-and-play/ActivityPlay.syntheticUsers.test.tsx \
  >/tmp/playtime-vitest.log 2>&1; then
  pass "playtime suites green"
else
  tail -40 /tmp/playtime-vitest.log >&2
  fail "playtime suites"
fi

section "9. Database (migration 063)"
if [[ "$WANT_DATABASE" -eq 0 ]]; then
  if [[ -n "${DATABASE_URL:-}" ]]; then
    DB_REASON="DATABASE_FLAG_NOT_PASSED"
  else
    DB_REASON="DATABASE_URL_NOT_SET"
  fi
  DB_STATUS="NOT_VERIFIED"
  print_db_verdict
else
  if [[ -z "${DATABASE_URL:-}" ]]; then
    DB_STATUS="FAILED"
    DB_REASON="DATABASE_URL_NOT_SET"
    print_db_verdict
    fail "--database requires DATABASE_URL"
  elif ! command -v psql >/dev/null 2>&1; then
    DB_STATUS="FAILED"
    DB_REASON="PSQL_NOT_INSTALLED"
    print_db_verdict
    fail "--database requires psql"
  else
    DB_OK=1
    for table in lap_theme_preference lap_theme_pref_audit; do
      if psql "$DATABASE_URL" -tAc \
        "SELECT to_regclass('public.${table}') IS NOT NULL" 2>/tmp/playtime-psql.err | grep -q '^t$'; then
        pass "table ${table} present"
      else
        DB_OK=0
        fail "table ${table} missing or unreachable"
      fi
    done
    KID_COL="$(psql "$DATABASE_URL" -tAc \
      "SELECT count(*) FROM information_schema.columns
        WHERE table_name='lap_theme_preference' AND column_name='kid_preference'" 2>/dev/null || echo fail)"
    if [[ "$KID_COL" == "0" ]]; then
      pass "no kid_preference column (caregiver-only schema)"
    else
      DB_OK=0
      fail "kid_preference column exists while legal gate unsigned (or query failed)"
    fi
    if [[ "$DB_OK" -eq 1 ]]; then
      DB_STATUS="VERIFIED"
      DB_REASON="LIVE_SCHEMA_OK"
    else
      DB_STATUS="FAILED"
      DB_REASON="SCHEMA_CHECK_FAILED"
    fi
    print_db_verdict
  fi
fi

printf '\n== decision ==\n'
if [[ "$FAILED" -ne 0 ]]; then
  echo "PREFLIGHT FAILED - do not roll out. LAP_ILLUSTRATED_WORLD_PERCENT stays 0."
  exit 1
fi
if [[ "$WARNED" -ne 0 ]]; then
  echo "PREFLIGHT PASSED WITH WARNINGS - read them before changing any flag."
else
  echo "PREFLIGHT PASSED - Week-1 walls hold."
fi
