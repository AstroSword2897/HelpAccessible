#!/usr/bin/env bash
# Static edge guard: every reverse_proxy upstream in deploy/caddy/Caddyfile* must be an approved
# monolith endpoint (deploy/caddy/edge-upstreams.json) or a host-scoped exception on its own host.
# Allowlist, not denylist: an internal service added later fails by default. See scripts/edge-boundary.mjs.
# Usage: scripts/ci-edge-boundary.sh [Caddyfile ...]   Needs caddy (or CADDY=/path) and node.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/edge-boundary.mjs" check "$@"
