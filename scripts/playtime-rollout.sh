#!/usr/bin/env bash
# Playtime illustrated-world rollout gate.
#
#   bash scripts/playtime-rollout.sh status
#   bash scripts/playtime-rollout.sh check 5      # may I go to 5%?
#   bash scripts/playtime-rollout.sh rollback     # print the rollback procedure
#
# This script never mutates a live environment. It answers one question:
# "is the evidence required for this percent actually on disk?" Week-1 rule is
# that percent only rises when product/design interim is dated, QA has dated the
# device checklist, RUM is proven, and every wall is green.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CEILING_DOC="docs/PLAYTIME_VISUAL_CEILING.md"
ART_DOC="docs/PLAYTIME_ART_DIRECTION.md"
CHECKLIST_DOC="docs/PLAYTIME_DEVICE_CHECKLIST.md"
RUNBOOK_DOC="docs/runbooks/playtime-visual-rollback.md"
STATUS_DOC="docs/PLAYTIME_STATUS.md"

MAX_WEEK1_PERCENT="${PLAYTIME_MAX_WEEK1_PERCENT:-25}"

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1" >&2; }

# A doc section counts as signed only when the placeholder is gone.
signed_interim() {
  rg -q '^Interim visual approval for Week-1 validation: (?!_not recorded_)\S' -P "$CEILING_DOC" && return 0
  rg -q '^Interim approval: (?!_not recorded_)\S' -P "$CEILING_DOC" && return 0
  rg -q '^Product: (?!_not recorded_)\S' -P "$CEILING_DOC" &&
    rg -q '^Design: (?!_not recorded_)\S' -P "$CEILING_DOC" && return 0
  return 1
}

signed_art() {
  rg -q '^Train Station vertical slice: (?!_not recorded_)\S' -P "$ART_DOC" &&
    rg -q '^Dino Dig vertical slice: (?!_not recorded_)\S' -P "$ART_DOC"
}

signed_checklist() {
  rg -q '^QA: (?!_not recorded_)\S' -P "$CHECKLIST_DOC" &&
    rg -q '^Date: (?!_not recorded_)\S' -P "$CHECKLIST_DOC"
}

unchecked_blockers() {
  # Unticked boxes in the A11y/sensory and Perf sections block any rollout.
  awk '
    /^## A11y \/ sensory/ { zone=1; next }
    /^## Perf/ { zone=1; next }
    /^## / { zone=0 }
    zone && /^- \[ \]/ { count++ }
    END { print count+0 }
  ' "$CHECKLIST_DOC"
}

rum_dashboard_recorded() {
  rg -q '^Dashboard: (?!`_not recorded_`|_not recorded_)\S' -P "$RUNBOOK_DOC"
}

enrolled_households() {
  # Count "- household" bullets in the STATUS enrollment section.
  awk '
    /^## Household caregiver-path enrollment/ { zone=1; next }
    /^## Household beta enrollment/ { zone=1; next }
    /^## / { zone=0 }
    zone && /^\| *[0-9]+ *\|/ { count++ }
    END { print count+0 }
  ' "$STATUS_DOC"
}

cmd_status() {
  echo "== current shell flags =="
  printf '  LAP_ILLUSTRATED_WORLD=%s\n' "${LAP_ILLUSTRATED_WORLD:-unset}"
  printf '  LAP_ILLUSTRATED_WORLD_PERCENT=%s\n' "${LAP_ILLUSTRATED_WORLD_PERCENT:-0}"
  printf '  LAP_KID_ONBOARDING=%s (must be unset/false)\n' "${LAP_KID_ONBOARDING:-unset}"
  echo
  echo "Note: these are THIS shell's values, not the deployed environment."
  echo "Verify the live value with: npm run playtime:smoke (illustratedWorld field)."
  echo
  echo "== evidence on disk =="
  signed_interim && pass "product/design interim or full sign-off dated" || fail "no dated product/design sign-off ($CEILING_DOC)"
  signed_art && pass "design dated both theme slices" || fail "theme slices undated ($ART_DOC) - interim line may cover this"
  signed_checklist && pass "QA dated the device checklist" || fail "device checklist undated ($CHECKLIST_DOC)"
  rum_dashboard_recorded && pass "RUM dashboard URL recorded" || fail "RUM dashboard URL missing ($RUNBOOK_DOC)"
  printf '  info  unticked a11y/perf boxes: %s\n' "$(unchecked_blockers)"
  printf '  info  enrolled households in STATUS: %s\n' "$(enrolled_households)"
}

cmd_check() {
  local target="${1:-}"
  if [[ -z "$target" ]]; then
    echo "usage: playtime-rollout.sh check <percent>" >&2
    exit 2
  fi
  if ! [[ "$target" =~ ^[0-9]+$ ]]; then
    echo "percent must be an integer" >&2
    exit 2
  fi

  local blocked=0

  echo "== requested percent: ${target} =="

  if [[ "$target" -eq 0 ]]; then
    echo "  ok    0 is always allowed (this is the rollback state)"
    exit 0
  fi

  if [[ "$target" -gt "$MAX_WEEK1_PERCENT" ]]; then
    fail "Week-1 ceiling is ${MAX_WEEK1_PERCENT}% - do not go higher this week"
    blocked=1
  fi

  echo "== hard gates =="
  if bash scripts/playtime-preflight.sh >/tmp/playtime-rollout-preflight.log 2>&1; then
    pass "preflight green"
  else
    tail -30 /tmp/playtime-rollout-preflight.log >&2
    fail "preflight red"
    blocked=1
  fi

  if signed_interim; then
    pass "product/design sign-off (or Week-1 interim) dated"
  else
    fail "Day 1 gate: no dated product/design interim in $CEILING_DOC"
    blocked=1
  fi

  if signed_checklist; then
    pass "QA dated the device checklist"
  else
    fail "Day 2 gate: $CHECKLIST_DOC has no QA name + date"
    blocked=1
  fi

  local unticked
  unticked="$(unchecked_blockers)"
  if [[ "$unticked" -eq 0 ]]; then
    pass "no unticked a11y/sensory/perf boxes"
  else
    fail "Day 2 gate: ${unticked} unticked a11y/sensory/perf boxes"
    blocked=1
  fi

  if rum_dashboard_recorded; then
    pass "RUM dashboard URL recorded"
  else
    fail "Day 1/3 gate: record the real dashboard URL in $RUNBOOK_DOC (RUM unproven = percent 0)"
    blocked=1
  fi

  local households
  households="$(enrolled_households)"
  if [[ "$households" -ge 3 ]]; then
    pass "${households} households enrolled"
  else
    fail "Day 3 gate: only ${households} households listed in $STATUS_DOC (need 3)"
    blocked=1
  fi

  printf '\n== decision ==\n'
  if [[ "$blocked" -ne 0 ]]; then
    echo "BLOCKED - keep LAP_ILLUSTRATED_WORLD_PERCENT=0. Do not 'unblock' by editing docs you do not own."
    exit 1
  fi
  cat <<EOF
APPROVED for ${target}%. Apply in the beta environment:

  LAP_ILLUSTRATED_WORLD=1
  LAP_ILLUSTRATED_WORLD_PERCENT=${target}

Children are selected by childId % 100 < ${target} (see server/lapThemeFlags.ts),
so the cohort is stable across restarts. Then:

  1. npm run playtime:smoke        (confirm the live illustratedWorld value)
  2. Watch the rollback triggers in ${RUNBOOK_DOC} for 1h
  3. Record the change + timestamp in ${STATUS_DOC}
EOF
}

cmd_rollback() {
  cat <<EOF
== rollback (target: under 5 minutes) ==

  1. Set LAP_ILLUSTRATED_WORLD_PERCENT=0 in the beta environment and reload/roll the API.
  2. Verify: npm run playtime:smoke  -> illustratedWorld must be false.
  3. Announce in the war-room channel with the trigger and the query output.
  4. Record trigger + timestamp + residual percent in ${STATUS_DOC}.

Rollback is a flag flip, not a deploy. Caregiver preferences are never reverted,
theme resolution keeps working, and StorybookFrame falls back to ThemeEngine.

Full triage: ${RUNBOOK_DOC}
EOF
}

case "${1:-status}" in
  status) cmd_status ;;
  check) shift; cmd_check "${1:-}" ;;
  rollback) cmd_rollback ;;
  *)
    echo "usage: playtime-rollout.sh [status|check <percent>|rollback]" >&2
    exit 2
    ;;
esac
