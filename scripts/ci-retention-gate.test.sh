#!/usr/bin/env bash
# Regression: ci-retention-gate must pass while gate doc is unsigned and migration 058 seeds pending_review.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if ! bash "$ROOT/scripts/ci-retention-gate.sh"; then
  echo "ci-retention-gate.test: expected exit 0 with unsigned gate doc" >&2
  exit 1
fi

echo "ci-retention-gate.test: OK"
