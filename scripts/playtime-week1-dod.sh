#!/usr/bin/env bash
# Week-1 Definition of Done gate. Prints the ship/hold verdict for Day 7.
#
#   bash scripts/playtime-week1-dod.sh
#
# Always runs static preflight, then a fresh `playtime-preflight.sh --database`
# in this same process for the 063 box.
#
# Exit 0  = "W1 shipped" (static green + fresh VERIFIED + human boxes).
# Exit 3  = "W1 caregiver-only (illustrated held)" — humans missing or 063 not VERIFIED.
# Exit 1  = engineering walls broken.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CEILING_DOC="docs/PLAYTIME_VISUAL_CEILING.md"
CHECKLIST_DOC="docs/PLAYTIME_DEVICE_CHECKLIST.md"
RUNBOOK_DOC="docs/runbooks/playtime-visual-rollback.md"
STATUS_DOC="docs/PLAYTIME_STATUS.md"
GATE_DOC="docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md"

BROKEN=0
HELD=0

ok()     { printf '  [x] %s\n' "$1"; }
missing(){ printf '  [ ] %s\n' "$1"; HELD=1; }
broken() { printf '  [!] %s\n' "$1" >&2; BROKEN=1; }

echo "== engineering walls (must all hold) =="

if bash scripts/playtime-preflight.sh >/tmp/playtime-dod-preflight.log 2>&1; then
  ok "static preflight green (walls, gates, suites)"
else
  tail -40 /tmp/playtime-dod-preflight.log >&2
  broken "static preflight red"
fi

if rg -q 'Legal review: _not recorded_' "$GATE_DOC"; then
  if rg -q 'theme-preference/kid' server/routes/registerLearnAndPlayRoutes.ts ||
     ls migrations/*kid_preference* >/dev/null 2>&1; then
    broken "kid path shipped while the legal gate is unsigned"
  else
    ok "kid preference still dark; no migration 064 (legal does not block caregiver-only ship)"
  fi
else
  ok "legal gate is signed - P0.5 may be planned for Week 2"
fi

echo
echo "== migration 063 (fresh --database in this run) =="
DB_LOG=/tmp/playtime-dod-database.log
set +e
bash scripts/playtime-preflight.sh --database >"$DB_LOG" 2>&1
DB_EXIT=$?
set -e
# Extract the verdict block (last occurrence of the required format).
DB_STATUS="$(awk '/^STATUS = / { v=$3 } END { print v }' "$DB_LOG")"
DB_REASON="$(awk '/^REASON = / { v=$3 } END { print v }' "$DB_LOG")"
printf 'migration 063:\nSTATUS = %s\nREASON = %s\nREQUIRED_FOR = W1 release verification\n' \
  "${DB_STATUS:-NOT_VERIFIED}" "${DB_REASON:-DATABASE_CHECK_INCOMPLETE}"
if [[ "$DB_STATUS" == "VERIFIED" ]]; then
  ok "fresh VERIFIED from playtime-preflight.sh --database"
elif [[ "$DB_STATUS" == "FAILED" || "$DB_EXIT" -ne 0 ]]; then
  # FAILED is not a broken engineering wall if only the live DB is missing —
  # it blocks exit 0 the same as NOT_VERIFIED (caregiver-only held).
  missing "migration 063 STATUS=${DB_STATUS:-FAILED} REASON=${DB_REASON:-UNKNOWN} (fresh --database)"
else
  missing "migration 063 STATUS=${DB_STATUS:-NOT_VERIFIED} REASON=${DB_REASON:-DATABASE_URL_NOT_SET} (cannot claim database verification)"
fi

echo
echo "== human evidence =="

if rg -q '^Interim visual approval for Week-1 validation:' -P "$CEILING_DOC" &&
   ! rg -q '^Interim visual approval for Week-1 validation:.*_not recorded_' "$CEILING_DOC"; then
  ok "interim visual approval for Week-1 validation dated"
elif rg -q '^Interim approval: (?!_not recorded_)\S' -P "$CEILING_DOC" ||
   { rg -q '^Product: (?!_not recorded_)\S' -P "$CEILING_DOC" &&
     rg -q '^Design: (?!_not recorded_)\S' -P "$CEILING_DOC"; }; then
  ok "visual ceiling or Week-1 interim dated"
else
  missing "interim visual approval for Week-1 validation dated by product + design"
fi

if rg -q '^QA: (?!_not recorded_)\S' -P "$CHECKLIST_DOC" &&
   rg -q '^Date: (?!_not recorded_)\S' -P "$CHECKLIST_DOC"; then
  ok "device checklist dated by QA"
else
  missing "device checklist dated by QA (waiver expired Day 2)"
fi

if rg -q '^Dashboard: (?!`_not recorded_`|_not recorded_)\S' -P "$RUNBOOK_DOC"; then
  ok "RUM dashboard URL recorded"
else
  missing "RUM dashboard URL recorded in the runbook"
fi

HOUSEHOLDS="$(
  awk '
    /^## Household caregiver-path enrollment/ { zone=1; next }
    /^## Household beta enrollment/ { zone=1; next }
    /^## / { zone=0 }
    zone && /^\| *[0-9]+ *\|/ { count++ }
    END { print count+0 }
  ' "$STATUS_DOC"
)"
if [[ "$HOUSEHOLDS" -ge 3 ]]; then
  ok "${HOUSEHOLDS} caregiver-path household sessions enrolled"
else
  missing "3 caregiver-path household sessions enrolled (currently ${HOUSEHOLDS})"
fi

DRILLS="$(
  awk '
    /^## Rollback drill log/ { zone=1; next }
    /^## / { zone=0 }
    zone && /^\| *[0-9]{4}-[0-9]{2}-[0-9]{2} *\|/ { count++ }
    END { print count+0 }
  ' "$STATUS_DOC"
)"
if [[ "$DRILLS" -ge 1 ]]; then
  ok "rollback drill recorded in STATUS (${DRILLS})"
else
  missing "rollback drill executed and recorded in STATUS (dated row required)"
fi

echo
echo "== verdict =="
if [[ "$BROKEN" -ne 0 ]]; then
  cat <<'EOF'
NOT DONE - engineering walls failed. This is not a "hold", it is a bug.
Fix, then re-run. Set PLAYTIME_STATUS.md phase to `W1 blocked` with the reason.
EOF
  exit 1
fi

if [[ "$HELD" -ne 0 ]]; then
  cat <<'EOF'
W1 CAREGIVER-ONLY (illustrated held).

This is a legitimate Week-1 outcome, not a failure: caregivers can set Train or
Dino, children resolve and pin a theme, and the kid path stays dark. Illustrated
percent stays 0 until the unticked evidence above exists. Legal unsigned does
not fail this ship.

Set PLAYTIME_STATUS.md phase to: W1 caregiver-only (illustrated held)
EOF
  exit 3
fi

cat <<'EOF'
W1 SHIPPED - every DoD box is backed by evidence on disk (fresh 063 VERIFIED + humans).

Set PLAYTIME_STATUS.md phase to: W1 shipped
Week-2 candidates: contractor art, golden screenshot matrix, percent above 25,
and P0.5 only if legal has dated the gate.
EOF
