#!/usr/bin/env bash
# Ensure Playtime theme asset paths exist and theme count stays at 2.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

THEME_COUNT="$(rg -N 'export const LAP_THEME_IDS' -A2 shared/learn-and-play/themeRegistry.ts | rg -o 'train_station|dino_dig' | wc -l | tr -d ' ')"
if [[ "$THEME_COUNT" != "2" ]]; then
  echo "ci-lap-theme-assets FAIL: LAP_THEME_IDS length expected 2, got ${THEME_COUNT}" >&2
  exit 1
fi

FAILED=0
# Paths are web paths under /assets/... → client/public/assets/...
while IFS= read -r web_path; do
  [[ -z "$web_path" ]] && continue
  rel="${web_path#/}"
  file="client/public/${rel}"
  if [[ ! -f "$file" ]]; then
    echo "ci-lap-theme-assets FAIL: missing $file (from $web_path)" >&2
    FAILED=1
  fi
done < <(npx --yes tsx -e '
import { allRequiredAssetPaths } from "./shared/learn-and-play/assetRegistry.ts";
for (const p of allRequiredAssetPaths()) console.log(p);
')

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

echo "ci-lap-theme-assets: OK (${THEME_COUNT} themes, assets present)"
