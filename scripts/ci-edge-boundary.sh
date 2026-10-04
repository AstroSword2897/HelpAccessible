#!/usr/bin/env bash
# Fail if the edge (Caddy) routes any request to an internal service instead of the monolith.
#
# aac-service, inference-service, assessment-service and auth-service trust the childId / user they
# are given; only the monolith authenticates the session and authorizes the child. An edge route to
# them skips that boundary (AUDIT-2 AUX-AUD-01, AUX-AUD-08). Each Caddyfile is parsed by Caddy itself
# (`caddy adapt`) so the check sees the real routing, not a text pattern.
#
# Usage: scripts/ci-edge-boundary.sh [Caddyfile ...]   (default: deploy/caddy/Caddyfile*)
# Needs `caddy` on PATH (or CADDY=/path/to/caddy) and node.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CADDY="${CADDY:-caddy}"
if ! command -v "$CADDY" >/dev/null 2>&1; then
  echo "ci-edge-boundary: caddy not found (set CADDY or install it)" >&2
  exit 2
fi

files=("$@")
if [[ ${#files[@]} -eq 0 ]]; then
  files=("$ROOT"/deploy/caddy/Caddyfile*)
fi

status=0
for f in "${files[@]}"; do
  if ! json="$("$CADDY" adapt --config "$f" --adapter caddyfile 2>/dev/null)"; then
    echo "ci-edge-boundary: $f does not adapt (invalid Caddyfile)" >&2
    status=1
    continue
  fi
  # Every reverse_proxy upstream, anywhere in the route tree.
  if ! offenders="$(node -e '
    const cfg = JSON.parse(process.argv[1]);
    const dials = [];
    const walk = (v) => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === "object") {
        if (v.handler === "reverse_proxy") for (const u of v.upstreams || []) dials.push(u.dial);
        Object.values(v).forEach(walk);
      }
    };
    walk(cfg);
    const internal = /(^|\.)(aac|inference|assessment|auth-service|auth)(-service)?(:|$)|:(4001|4002|4003|4004)$/;
    const bad = dials.filter((d) => internal.test(String(d)));
    if (bad.length) { console.log(bad.join(", ")); process.exit(1); }
  ' "$json")"; then
    echo "ci-edge-boundary: $f routes to an internal service: $offenders" >&2
    echo "  Route these paths through the monolith (which authenticates and authorizes), not the sidecar." >&2
    status=1
  else
    echo "ci-edge-boundary: OK $(basename "$f")"
  fi
done
exit "$status"
