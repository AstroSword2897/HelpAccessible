#!/usr/bin/env bash
# Runtime edge probe: runs the real caddy on each Caddyfile with every upstream replaced by a marker
# server and asserts each probe request reaches the monolith, path unchanged, no service token added
# by the edge. Complements the static guard with observed routing. See scripts/edge-boundary.mjs.
# Usage: scripts/ci-edge-runtime-probe.sh [Caddyfile ...]   Needs caddy (or CADDY=/path) and node.
set -euo pipefail
exec node "$(cd "$(dirname "$0")" && pwd)/edge-boundary.mjs" probe "$@"
