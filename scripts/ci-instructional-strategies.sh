#!/usr/bin/env bash
# Fail unmapped interventions/policies, approved-without-quorum, or expired approved rows.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
npx tsx "$ROOT/scripts/ci-instructional-strategies.ts"
echo "OK: instructional strategy registry"
