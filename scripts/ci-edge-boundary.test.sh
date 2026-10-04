#!/usr/bin/env bash
# Fixture tests for the edge allowlist (scripts/edge-boundary.mjs). Static check: every way of
# routing the edge somewhere other than the monolith must fail — including services that are not
# known yet — and the committed Caddyfiles must pass. Runtime probe: a fixture that sends /api/aac
# to a sidecar must fail; the committed Caddyfiles must pass.
set -uo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
CHECK="$ROOT/scripts/ci-edge-boundary.sh"
PROBE="$ROOT/scripts/ci-edge-runtime-probe.sh"
FIXTURES="$(mktemp -d "${TMPDIR:-/tmp}/edge-fixtures.XXXXXX")"
trap 'rm -rf -- "$FIXTURES"' EXIT
fail=0

expect() { # expect <check|probe> <want-exit> <name> <caddyfile-body>
  local tool="$1" want="$2" name="$3" body="$4" got script
  [[ "$tool" == "check" ]] && script="$CHECK" || script="$PROBE"
  printf '%s\n' "$body" > "$FIXTURES/$name.Caddyfile"
  bash "$script" "$FIXTURES/$name.Caddyfile" > "$FIXTURES/$name.out" 2>&1
  got=$?
  if [[ "$got" -ne "$want" ]]; then
    echo "FAIL $tool $name: exit $got, want $want"; sed 's/^/     /' "$FIXTURES/$name.out" | tail -5; fail=1
  else
    echo "ok   $tool $name (exit $got)"
  fi
}

MONOLITH='reverse_proxy 127.0.0.1:3000'

# --- static allowlist ---------------------------------------------------------------------------
expect check 0 monolith-only "http://:8080 {
  $MONOLITH
}"
expect check 0 monolith-docker "http://:8080 {
  reverse_proxy host.docker.internal:3000
}"
expect check 1 aac-handle "http://:8080 {
  handle /api/aac/* {
    reverse_proxy host.docker.internal:4002
  }
  $MONOLITH
}"
expect check 1 inference-handle-path "http://:8080 {
  handle_path /api/inference/* {
    reverse_proxy 127.0.0.1:4003
  }
  $MONOLITH
}"
expect check 1 assessment-by-name "http://:8080 {
  handle /api/assessment/* {
    reverse_proxy assessment:4004
  }
  $MONOLITH
}"
expect check 1 auth-service-by-port "http://:8080 {
  reverse_proxy /auth/* 127.0.0.1:4001
  $MONOLITH
}"
expect check 1 nested-route "http://:8080 {
  route {
    handle /x/* {
      reverse_proxy inference:4003
    }
  }
  $MONOLITH
}"
# Unknown upstreams: a denylist of known names/ports would let these through.
expect check 1 new-internal-service "http://:8080 {
  handle /api/new/* {
    reverse_proxy some-new-internal-service:4010
  }
  $MONOLITH
}"
expect check 1 internal-hostname "http://:8080 {
  handle /api/internal/* {
    reverse_proxy internal-api.example.com
  }
  $MONOLITH
}"
expect check 1 monolith-wrong-port "http://:8080 {
  reverse_proxy 127.0.0.1:3001
}"
expect check 1 load-balanced-with-sidecar "http://:8080 {
  reverse_proxy 127.0.0.1:3000 127.0.0.1:4002
}"
# Host-scoped exception: Grafana only on grafana.localhost.
expect check 0 grafana-on-its-host "grafana.localhost {
  reverse_proxy grafana:3000
}"
expect check 1 grafana-on-app-host "localhost {
  handle /grafana/* {
    reverse_proxy grafana:3000
  }
  $MONOLITH
}"
expect check 1 grafana-any-host "http://:8080 {
  reverse_proxy grafana:3000
}"

# --- runtime probe ------------------------------------------------------------------------------
expect probe 0 probe-monolith-only "http://:8080 {
  $MONOLITH
}"
expect probe 1 probe-aac-sidecar "http://:8080 {
  handle /api/aac/* {
    reverse_proxy 127.0.0.1:4002
  }
  $MONOLITH
}"
expect probe 1 probe-path-rewrite "http://:8080 {
  handle_path /api/inference/* {
    reverse_proxy 127.0.0.1:3000
  }
  $MONOLITH
}"

# --- committed configs ----------------------------------------------------------------------------
if bash "$CHECK" > "$FIXTURES/repo-check.out" 2>&1; then echo "ok   check repo Caddyfiles"; else echo "FAIL check repo Caddyfiles"; cat "$FIXTURES/repo-check.out"; fail=1; fi
if bash "$PROBE" > "$FIXTURES/repo-probe.out" 2>&1; then echo "ok   probe repo Caddyfiles ($(grep -c 'edge-probe: ok' "$FIXTURES/repo-probe.out") routed requests)"; else echo "FAIL probe repo Caddyfiles"; grep FAIL "$FIXTURES/repo-probe.out"; fail=1; fi

exit "$fail"
