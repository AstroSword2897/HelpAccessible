#!/usr/bin/env bash
# First-activity Playtime asset budget: <= 1.2 MiB per theme.
# Worst case for one illustrated activity: the 5-layer stack, 4 character poses,
# all trial step images, the CSS fallback background, and the single heaviest
# domain midground (only one domain renders at a time).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

BUDGET_BYTES="${PLAYTIME_ASSET_BUDGET_BYTES:-1258291}"
FAILED=0

file_size() {
  # Prefer GNU -c first. On Linux, `stat -f` means --file-system and can succeed
  # with a "File: ..." dump; under `set -u`, `[[ "$size" -gt ... ]]` then treats
  # File as an unbound variable.
  local out
  out="$(stat -c '%s' "$1" 2>/dev/null)" && { printf '%s\n' "$out"; return; }
  out="$(stat -f '%z' "$1" 2>/dev/null)" && { printf '%s\n' "$out"; return; }
  return 1
}

sum_paths() {
  local total=0 f size
  for f in "$@"; do
    [[ -f "$f" ]] || continue
    size="$(file_size "$f")"
    total=$((total + size))
  done
  echo "$total"
}

for theme in train_station dino_dig; do
  base="client/public/assets/themes/${theme}"

  always=()
  while IFS= read -r f; do
    [[ -n "$f" ]] && always+=("$f")
  done < <(find "$base/layers" "$base/character" "$base/steps" -type f 2>/dev/null)
  [[ -f "$base/background.svg" ]] && always+=("$base/background.svg")

  heaviest_mid=0
  while IFS= read -r f; do
    [[ -n "$f" ]] || continue
    size="$(file_size "$f")"
    if [[ "$size" -gt "$heaviest_mid" ]]; then
      heaviest_mid="$size"
    fi
  done < <(find "$base/scenes" -name 'mid.svg' -type f 2>/dev/null)

  base_bytes="$(sum_paths "${always[@]}")"
  bytes=$((base_bytes + heaviest_mid))
  kib=$((bytes / 1024))
  budget_kib=$((BUDGET_BYTES / 1024))

  if [[ "$bytes" -eq 0 ]]; then
    # An empty theme would otherwise "pass" the budget.
    echo "playtime-asset-budget FAIL: ${theme} has no assets under ${base}" >&2
    FAILED=1
  elif [[ "$bytes" -gt "$BUDGET_BYTES" ]]; then
    echo "playtime-asset-budget FAIL: ${theme} ${kib} KiB > ${budget_kib} KiB" >&2
    FAILED=1
  else
    echo "playtime-asset-budget: ${theme} ${kib} KiB / ${budget_kib} KiB"
  fi
done

# AU-PLAY-04: the interactive environment screen is its own first-load surface (entered from
# the Universe Map, not from ActivityPlay), so its dedicated asset folder gets its own budget
# check against the same ceiling rather than being folded into the activity-load total above.
for theme in train_station dino_dig; do
  base="client/public/assets/themes/${theme}/environment"
  files=()
  while IFS= read -r f; do
    [[ -n "$f" ]] && files+=("$f")
  done < <(find "$base" -type f 2>/dev/null)

  bytes="$(sum_paths "${files[@]}")"
  kib=$((bytes / 1024))
  budget_kib=$((BUDGET_BYTES / 1024))

  if [[ "$bytes" -eq 0 ]]; then
    echo "playtime-asset-budget FAIL: ${theme} environment has no assets under ${base}" >&2
    FAILED=1
  elif [[ "$bytes" -gt "$BUDGET_BYTES" ]]; then
    echo "playtime-asset-budget FAIL: ${theme} environment ${kib} KiB > ${budget_kib} KiB" >&2
    FAILED=1
  else
    echo "playtime-asset-budget: ${theme} environment ${kib} KiB / ${budget_kib} KiB"
  fi
done

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi
