#!/usr/bin/env bash
# Fail if behavior retention policies are authorized while the gate doc is unsigned.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GATE_DOC="$ROOT/docs/BEHAVIOR_DATA_RETENTION_GATE.md"
MIGRATIONS="$ROOT/migrations"

if [[ ! -f "$GATE_DOC" ]]; then
  echo "ci-retention-gate: missing $GATE_DOC" >&2
  exit 1
fi

if ! rg -q 'Clinical review: _not recorded_' "$GATE_DOC" && ! rg -q 'Legal review: _not recorded_' "$GATE_DOC"; then
  echo "ci-retention-gate: gate doc appears signed — OK"
  exit 0
fi

if rg -q "purge_authorized = TRUE" "$MIGRATIONS"/*behavior* 2>/dev/null; then
  echo "ci-retention-gate: behavior migration sets purge_authorized=TRUE while gate unsigned" >&2
  exit 1
fi

echo "ci-retention-gate: behavior domains remain pending review (gate doc unsigned)"
