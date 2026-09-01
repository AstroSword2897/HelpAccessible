#!/usr/bin/env bash
# Example cron: weekly retention purge (after legal gate signed).
# 0 3 * * 0 cd /app && node --import tsx scripts/retention-purge-worker.ts --execute --domains=voice_usage_events
set -euo pipefail
cd "$(dirname "$0")/.."
echo "Pre-purge dry-run:"
npx tsx scripts/retention-dry-run.ts
echo "Execute purge (requires purge_authorized policies):"
npx tsx scripts/retention-purge-worker.ts --execute
echo "Post-purge dry-run:"
npx tsx scripts/retention-dry-run.ts
