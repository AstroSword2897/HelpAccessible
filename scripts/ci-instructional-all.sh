#!/usr/bin/env bash
# Run every instructional-safety CI check (same set as GitHub job instructional-safety).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# Prefer PATH rg; fall back to Homebrew / Cursor-bundled binaries for local runs.
if ! command -v rg >/dev/null 2>&1; then
  for candidate in /opt/homebrew/bin/rg /usr/local/bin/rg \
    "/Applications/Cursor.app/Contents/Resources/app/node_modules/@vscode/ripgrep/bin/rg"; do
    if [ -x "$candidate" ]; then
      PATH="$(dirname "$candidate"):$PATH"
      export PATH
      break
    fi
  done
fi

if ! command -v rg >/dev/null 2>&1; then
  echo "ripgrep (rg) is required" >&2
  exit 1
fi

bash "$ROOT/scripts/ci-instructional-decision-boundary.sh"
bash "$ROOT/scripts/ci-no-cognitive-construct-names.sh"
bash "$ROOT/scripts/ci-ml-target-labels.sh"
bash "$ROOT/scripts/ci-ml-target-labels.test.sh"
bash "$ROOT/scripts/ci-no-adaptation-events-name.sh"
bash "$ROOT/scripts/ci-instructional-strategies.sh"
bash "$ROOT/scripts/ci-no-interaction-tolerance-policies.sh"
bash "$ROOT/scripts/ci-no-play-comm-banned-fields.sh"
node "$ROOT/scripts/ci-banned-copy.mjs"
bash "$ROOT/scripts/ci-alertmanager-receiver.sh"
npx tsx "$ROOT/scripts/generate-engine-behavior-inventory.ts"
git diff --exit-code -- docs/engine-behavior-inventory.md

bash "$ROOT/scripts/ci-rag-isolation.sh"
bash "$ROOT/scripts/ci-rag-isolation.test.sh"

echo "OK: all instructional-safety CI checks"
