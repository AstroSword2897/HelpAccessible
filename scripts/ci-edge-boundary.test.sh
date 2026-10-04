#!/usr/bin/env bash
# Fixture tests for ci-edge-boundary.sh: the guard must fail on every way of routing the edge to an
# internal service, and pass on the repository's real Caddyfiles.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHECK="$ROOT/scripts/ci-edge-boundary.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fail=0

expect() { # expect <want-exit> <name> <caddyfile-body>
  local want="$1" name="$2" body="$3" got
  printf '%s\n' "$body" > "$tmp/$name.Caddyfile"
  bash "$CHECK" "$tmp/$name.Caddyfile" >/dev/null 2>&1
  got=$?
  if [[ "$got" -ne "$want" ]]; then
    echo "FAIL $name: exit $got, want $want"
    fail=1
  else
    echo "ok   $name (exit $got)"
  fi
}

MONOLITH='reverse_proxy 127.0.0.1:3000'

expect 0 monolith-only "http://:8080 {
  $MONOLITH
}"
expect 1 aac-handle "http://:8080 {
  handle /api/aac/* {
    reverse_proxy host.docker.internal:4002
  }
  $MONOLITH
}"
expect 1 inference-handle-path "http://:8080 {
  handle_path /api/inference/* {
    reverse_proxy 127.0.0.1:4003
  }
  $MONOLITH
}"
expect 1 assessment-by-name "http://:8080 {
  handle /api/assessment/* {
    reverse_proxy assessment:4004
  }
  $MONOLITH
}"
expect 1 auth-service-by-port "http://:8080 {
  reverse_proxy /auth/* 127.0.0.1:4001
  $MONOLITH
}"
expect 1 nested-route "http://:8080 {
  route {
    handle /x/* {
      reverse_proxy inference:4003
    }
  }
  $MONOLITH
}"

# The committed edge configs must pass.
for f in "$ROOT"/deploy/caddy/Caddyfile*; do
  if bash "$CHECK" "$f" >/dev/null 2>&1; then
    echo "ok   repo $(basename "$f")"
  else
    echo "FAIL repo $(basename "$f") routes to an internal service"
    fail=1
  fi
done

exit "$fail"
