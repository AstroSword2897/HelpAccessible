#!/usr/bin/env bash
# Local CI mirror for open PR branches (see .github/workflows/ci.yml).
set -uo pipefail

BRANCH="$1"
PR_NUM="${2:-?}"
LOG_DIR="${LOG_DIR:-/tmp/auxel-pr-ci}"
mkdir -p "$LOG_DIR"

cd "$(dirname "$0")/.."
git checkout "$BRANCH" 2>/dev/null || { echo "FAIL checkout $BRANCH"; exit 1; }

run_step() {
  local name="$1"
  shift
  local log="$LOG_DIR/pr${PR_NUM}-${name}.log"
  if "$@" >"$log" 2>&1; then
    echo "PASS $name"
    return 0
  else
    echo "FAIL $name (see $log)"
    tail -8 "$log" | sed 's/^/    /'
    return 1
  fi
}

pass=0
fail=0
record() { if "$@"; then ((pass++)); else ((fail++)); fi; }

echo "=== PR #$PR_NUM branch $BRANCH ==="

record run_step check npm run check
record run_step test npm test
record run_step auth-schema-drift npm run check:auth-schema-drift
record run_step contracts npm run contracts:check
record run_step privilege-guard bash scripts/ci-privilege-guard.sh
record run_step privilege-guard-negative bash scripts/ci-privilege-guard-negative.sh
record run_step instructional-all npm run check:instructional-all
record run_step lap-mock-imports bash scripts/ci-no-lap-mock-imports.sh
record run_step play-comm-banned-fields npm run check:play-comm-banned-fields

# PR-specific test plans
case "$PR_NUM" in
  117)
    record run_step aac-service-tests npm test -- shared/aac-service
    record run_step eval-tile-baseline python3 -m pytest mlplatform/tests/test_eval_tile_baseline.py -q
    ;;
  118)
    record run_step feature-pipeline python3 -m pytest mlplatform/tests/test_feature_pipeline.py -q
    ;;
  119)
    if [ -d inference-service/tests ]; then
      record run_step inference-pytest bash -c 'cd inference-service && PYTHONPATH=..:. python3 -m pytest tests -q'
    fi
    if [ -f inference-service/openapi/v1.yaml ]; then
      record run_step inference-openapi npm run inference:openapi:lint
    fi
    ;;
  120)
    if [ -d aac-service/tests ]; then
      record run_step aac-service-vitest npm test -- aac-service
    fi
    if [ -f aac-service/openapi/v1.yaml ]; then
      record run_step aac-openapi npm run aac:openapi:lint
    fi
    ;;
  121)
    record run_step storage-parity npm test -- server/storageParity.test.ts server/storage/db/aacDualWrite.test.ts
    if [ -n "${DATABASE_URL:-}" ]; then
      record run_step aac-dual-write-check npm run check:aac-dual-write-consistency
    else
      echo "SKIP aac-dual-write-check (DATABASE_URL unset)"
    fi
    ;;
  123)
    record run_step aac-shadow-tests npm test -- shared/learn-and-play/play-comm/aac-shadow
    ;;
  124)
    # Validates the file only; Grafana's password has no default (AUX-AUD-04), so supply a placeholder.
    record run_step compose-config env GRAFANA_ADMIN_PASSWORD="${GRAFANA_ADMIN_PASSWORD:-compose-config-check}" docker compose config
    ;;
esac

echo "RESULT PR#$PR_NUM: $pass passed, $fail failed"
echo ""
