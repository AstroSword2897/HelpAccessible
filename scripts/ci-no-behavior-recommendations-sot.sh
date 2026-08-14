#!/usr/bin/env bash
# CI guard (Epic C2): ban a Postgres SoT table for behavior recommendations.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if rg -n --glob 'migrations/**' --glob 'shared/schema.ts' -i \
  'create\s+table\s+(if\s+not\s+exists\s+)?(public\.)?behavior_recommendations\b' \
  "$ROOT"; then
  echo "ERROR: behavior_recommendations must not be a Postgres SoT table."
  echo "See docs/adr/003-behavior-recommendations-derived.md"
  exit 1
fi
echo "OK: no behavior_recommendations SoT table"
