#!/usr/bin/env bash
# Self-test for scripts/ci-dashboard-queries.mjs: each must-fail fixture is a dashboard mistake that
# would otherwise leave a panel empty or misleading; each must-pass fixture is valid PromQL the
# validator must not reject. Finally the repository's own dashboards must pass.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
failures=0

dashboard() { # dashboard <dir> <expr> [legend]
  mkdir -p "$1"
  node -e 'const [dir, expr, legend] = process.argv.slice(1);
    require("fs").writeFileSync(dir + "/fixture.json", JSON.stringify({ panels: [{ title: "fixture",
      targets: [{ expr, legendFormat: legend || "", refId: "A" }] }] }));' "$1" "$2" "${3:-}"
}

expect_fail() { # expect_fail <name> <expr> [legend]
  dashboard "$TMP/$1" "$2" "${3:-}"
  if DASHBOARD_DIR="$TMP/$1" node "$ROOT/scripts/ci-dashboard-queries.mjs" >/dev/null 2>&1; then
    echo "FAIL (not caught): $1"; failures=$((failures + 1))
  fi
}

expect_pass() { # expect_pass <name> <expr> [legend]
  dashboard "$TMP/$1" "$2" "${3:-}"
  if ! DASHBOARD_DIR="$TMP/$1" node "$ROOT/scripts/ci-dashboard-queries.mjs" >"$TMP/$1.out" 2>&1; then
    echo "FAIL (rejected): $1"; sed 's/^/    /' "$TMP/$1.out"; failures=$((failures + 1))
  fi
}

expect_fail typo-metric           'sum(rate(auxel_outbox_batchez_total[5m]))'
expect_fail unknown-group-label   'sum by (flavor) (rate(auxel_crisis_outcomes_total[5m]))'
expect_fail legend-aggregated     'sum(rate(auxel_crisis_outcomes_total[5m]))' '{{trigger_type}}'
expect_fail unknown-selector      'sum(rate(auxel_crisis_outcomes_total{flavor="x"}[5m]))'
expect_fail syntax-error          'sum(rate(auxel_crisis_evaluations_total[5m])'
expect_fail doubled-total         'sum(rate(auxel_behavior_apply_total_total[5m]))'
expect_fail name-regex-no-match   'sum(rate({__name__=~"auxel_nope_.*"}[5m]))'

expect_pass grouped-legend        'sum by (trigger_type, outcome) (rate(auxel_crisis_outcomes_total[5m]))' '{{trigger_type}} {{outcome}}'
expect_pass keyword-case          'sum(auxel_synthetic_fail_total) OR on() vector(0)'
expect_pass histogram-quantile    'histogram_quantile(0.95, sum by (le) (rate(auxel_http_server_request_duration_seconds_bucket[$__rate_interval])))'
expect_pass per-instance          'min by (exported_instance) (auxel_redis_publisher_up)' '{{exported_instance}}'

if ! node "$ROOT/scripts/ci-dashboard-queries.mjs" >"$TMP/repo.out" 2>&1; then
  echo "FAIL: repository dashboards"; sed 's/^/    /' "$TMP/repo.out"; failures=$((failures + 1))
fi

if [ "$failures" -ne 0 ]; then
  echo "ci-dashboard-queries.test: $failures failure(s)"
  exit 1
fi
echo "ci-dashboard-queries.test: OK (7 must-fail, 4 must-pass, repository dashboards clean)"
