#!/usr/bin/env bash
# Drill: verify behavior pipeline alert routing in staging.
# See docs/runbooks/behavior-pipeline-alerts.md
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "Behavior alert drill (staging manual steps):"
echo "1. Set BEHAVIOR_PIPELINE_INJECT_ERROR=1 on staging API (if supported) or trigger 5xx from recommendations route."
echo "2. Confirm BehaviorPipelineErrorRate (warning) fires after its 10m hold; above 20%, confirm BehaviorPipelineErrorRateCritical fires after 5m."
echo "3. Confirm Alertmanager routes warning to Slack and critical to PagerDuty + Slack (see deploy/observability/alertmanager.prod.yml)."
echo "4. Confirm Grafana auxel-behavior dashboard shows behavior.pipeline.errors spike."
echo "5. Reset inject flag; verify alert clears."
echo ""
echo "Retention gate observability:"
echo "- Run: DATABASE_URL=... npx tsx scripts/retention-dry-run.ts"
echo "- Expect behavior domains: status=pending_review, blocked=true, blockReason=pending_clinical_review"
echo ""
echo "Config files: $ROOT/deploy/observability/prometheus-rules.yml"
