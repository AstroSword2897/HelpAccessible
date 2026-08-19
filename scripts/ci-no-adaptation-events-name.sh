#!/usr/bin/env bash
# The confusing name adaptation_events is banned (collides with adaptive_events).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
hits=$(rg -n --glob '!**/INSTRUCTIONAL_SAFETY_LAYER.md' --glob '!**/ci-no-adaptation-events-name.sh' \
  --glob '!**/004-instructional-safety-decision.md' \
  'adaptation_events' "$ROOT" || true)
if [ -n "$hits" ]; then
  echo "ERROR: identifier adaptation_events is banned:"
  echo "$hits"
  exit 1
fi
echo "OK: no adaptation_events identifier"
