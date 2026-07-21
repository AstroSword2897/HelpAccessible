#!/usr/bin/env bash
# Probe Node app /health (and voice service /health when configured).
# Exits non-zero if any required probe fails — safe for container/LB health checks.
set -euo pipefail

APP_URL="${HEALTHCHECK_APP_URL:-http://127.0.0.1:3000}"
VOICE_URL="${VOICE_TTS_SERVICE_URL:-}"
REQUIRE_VOICE="${HEALTHCHECK_REQUIRE_VOICE:-0}"

fail() {
  echo "healthcheck: $*" >&2
  exit 1
}

probe_json() {
  local url="$1"
  local body
  if ! body="$(curl -fsS --max-time 5 "$url" 2>/dev/null)"; then
    fail "GET $url failed"
  fi
  printf '%s\n' "$body"
}

app_body="$(probe_json "${APP_URL%/}/health")"
if ! printf '%s' "$app_body" | grep -q '"status"[[:space:]]*:[[:space:]]*"ok"'; then
  fail "Node /health missing status=ok: $app_body"
fi
echo "ok: Node ${APP_URL%/}/health"

if [[ -n "$VOICE_URL" || "$REQUIRE_VOICE" == "1" ]]; then
  voice_base="${VOICE_URL:-http://127.0.0.1:8080}"
  voice_body="$(probe_json "${voice_base%/}/health")"
  if ! printf '%s' "$voice_body" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'; then
    fail "voice /health missing ok=true: $voice_body"
  fi
  echo "ok: voice ${voice_base%/}/health"
fi
