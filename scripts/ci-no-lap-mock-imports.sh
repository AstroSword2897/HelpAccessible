#!/usr/bin/env bash
# Fails if mockSnapshotsForChild is imported outside tests and outside the allowlist.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ALLOWLIST="${ROOT}/scripts/mock-import-allowlist.json"

if ! command -v rg >/dev/null 2>&1; then
  echo "ripgrep (rg) is required" >&2
  exit 1
fi

if [[ ! -f "$ALLOWLIST" ]]; then
  echo "Missing allowlist: $ALLOWLIST" >&2
  exit 1
fi

MATCH_FILES="$(
  rg -l --glob '**/*.{ts,tsx}' --glob '!**/*.test.*' --glob '!**/*.spec.*' --glob '!**/node_modules/**' \
    -e 'mockSnapshotsForChild' "$ROOT" \
    | sed "s|^${ROOT}/||" \
    | grep -v '^shared/learn-and-play/fixtures/' \
    | grep -v '^shared/learn-and-play/index.ts$' \
    | sort -u || true
)"

ALLOWED="$(python3 -c 'import json,sys; print("\n".join(sorted(json.load(open(sys.argv[1])).get("paths",[]))))' "$ALLOWLIST")"

fail=0
while IFS= read -r f; do
  [[ -z "$f" ]] && continue
  if ! grep -Fxq "$f" <<<"$ALLOWED"; then
    echo "FAIL: mockSnapshotsForChild imported outside allowlist: $f" >&2
    fail=1
  fi
done <<<"$MATCH_FILES"

if [[ "$fail" -ne 0 ]]; then
  echo "Update real data wiring or add a time-boxed entry to scripts/mock-import-allowlist.json" >&2
  exit 1
fi

count="$(grep -c . <<<"$ALLOWED" || true)"
echo "OK: mockSnapshotsForChild imports are allowlisted only (${count} paths)"
