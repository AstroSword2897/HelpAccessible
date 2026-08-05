#!/usr/bin/env bash
# Fails if auth-service *code/contracts* reference Learn & Play imports or modules.
# Markdown may mention isolation rules; those are excluded.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${ROOT}/auth-service"

if [[ ! -d "$TARGET" ]]; then
  echo "auth-service/ missing — skip"
  exit 0
fi

if ! command -v rg >/dev/null 2>&1; then
  echo "ripgrep (rg) is required" >&2
  exit 1
fi

# Match concrete imports / module paths, not prose isolation docs.
PATTERN='@shared/learn-and-play|from ["'\''].*learn-and-play|require\(["'\''].*learn-and-play|registerLearnAndPlay'

if rg -n --hidden \
  --glob '!**/.git/**' \
  --glob '!**/*.md' \
  -e "$PATTERN" "$TARGET"; then
  echo "FAIL: auth-service must not import Learn & Play modules" >&2
  exit 1
fi

echo "OK: auth-service has no Learn & Play imports"
