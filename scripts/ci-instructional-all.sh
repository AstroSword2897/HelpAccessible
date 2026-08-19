#!/usr/bin/env bash
# Run every instructional-safety CI check (same set as GitHub job instructional-safety).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v rg >/dev/null 2>&1; then
  echo "ripgrep (rg) is required" >&2
  exit 1
fi

bash "$ROOT/scripts/ci-instructional-decision-boundary.sh"
bash "$ROOT/scripts/ci-no-cognitive-construct-names.sh"
bash "$ROOT/scripts/ci-ml-target-labels.sh"
bash "$ROOT/scripts/ci-no-adaptation-events-name.sh"
bash "$ROOT/scripts/ci-instructional-strategies.sh"
bash "$ROOT/scripts/ci-no-interaction-tolerance-policies.sh"
npx tsx "$ROOT/scripts/generate-engine-behavior-inventory.ts"
git diff --exit-code -- docs/engine-behavior-inventory.md

echo "OK: all instructional-safety CI checks"
