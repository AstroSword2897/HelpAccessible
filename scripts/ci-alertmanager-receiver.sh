#!/usr/bin/env bash
# Fail if the production Alertmanager config has no real destination.
#
# A placeholder receiver means crisis, instructional-safety, and outbox alerts
# fire into a loopback sink and no human is paged. That is indistinguishable from
# having no alerting at all, so it must not merge.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROD="$ROOT/deploy/observability/alertmanager.prod.yml"
LOCAL="$ROOT/deploy/observability/alertmanager.yml"

if [[ ! -f "$PROD" ]]; then
  echo "ci-alertmanager-receiver: missing $PROD" >&2
  echo "Production alerting config is required; see docs/OBSERVABILITY.md." >&2
  exit 1
fi

# Loopback / example / unset destinations in the production config.
BAD_DEST='127\.0\.0\.1|localhost|alert-sink|example\.com|REPLACE|CHANGEME|TODO|XXX'
if hits="$(rg -n -e "$BAD_DEST" "$PROD" 2>/dev/null)"; then
  echo "Placeholder destination in production Alertmanager config:" >&2
  echo "$hits" >&2
  exit 1
fi

# Routing the default receiver to the mute target disables all alerting.
if rg -q 'receiver:\s*"?null"?' "$PROD" 2>/dev/null; then
  echo "Production Alertmanager config routes to the null receiver." >&2
  exit 1
fi

# Secrets must come from files so the committed config carries no credentials.
if ! rg -q '_file:' "$PROD" 2>/dev/null; then
  echo "Production Alertmanager config inlines credentials or defines no receiver secret." >&2
  echo "Use routing_key_file / api_url_file so secrets stay out of git." >&2
  exit 1
fi

# Critical alerts must have a route that is not the catch-all default.
if ! rg -q 'severity = "critical"' "$PROD" 2>/dev/null; then
  echo "Production Alertmanager config has no severity=critical route." >&2
  exit 1
fi

if ! rg -q 'severity = "warning"' "$PROD" 2>/dev/null; then
  echo "Production Alertmanager config has no severity=warning route." >&2
  exit 1
fi

# Recovery is part of the contract: both paging and chat destinations must notify when an incident clears.
receiver_count="$(rg -c '^  - name:' "$PROD" 2>/dev/null || true)"
resolved_count="$(rg -c 'send_resolved:\s*true' "$PROD" 2>/dev/null || true)"
if [[ "$receiver_count" -eq 0 || "$resolved_count" -lt "$receiver_count" ]]; then
  echo "Every production receiver must set send_resolved: true." >&2
  exit 1
fi

# The local config is allowed to use a loopback sink, but must say so, so nobody
# mounts it in a real environment by accident.
if [[ -f "$LOCAL" ]] && ! rg -qi 'local development config only' "$LOCAL" 2>/dev/null; then
  echo "$LOCAL must be labeled LOCAL DEVELOPMENT CONFIG ONLY." >&2
  exit 1
fi

echo "ci-alertmanager-receiver: production receivers configured (warning + critical routing, recovery notifications, file-based secrets)"
