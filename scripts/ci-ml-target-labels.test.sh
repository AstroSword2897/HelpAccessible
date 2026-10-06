#!/usr/bin/env bash
# Regression: ci-ml-target-labels.sh must catch every way production code could produce an ML
# instructional candidate, and must not flag the gate's own reads or test files (AUX-90).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GUARD="$ROOT/scripts/ci-ml-target-labels.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
fails=0

# fixture <name> <relative path> <content>: a tree with server/, shared/, client/ plus one file.
fixture() {
  local dir="$WORK/$1"
  mkdir -p "$dir/server" "$dir/shared" "$dir/client"
  mkdir -p "$(dirname "$dir/$2")"
  printf '%s\n' "$3" > "$dir/$2"
  echo "$dir"
}

expect_fail() {
  local dir
  dir="$(fixture "$1" "$2" "$3")"
  if ML_GUARD_ROOT="$dir" bash "$GUARD" >/dev/null 2>&1; then
    echo "ci-ml-target-labels.test: expected failure for $1 ($2)" >&2
    fails=$((fails + 1))
  fi
}

expect_pass() {
  local dir
  dir="$(fixture "$1" "$2" "$3")"
  if ! ML_GUARD_ROOT="$dir" bash "$GUARD" >/dev/null 2>&1; then
    echo "ci-ml-target-labels.test: expected pass for $1 ($2)" >&2
    fails=$((fails + 1))
  fi
}

expect_fail construct-double  server/producer.ts            'export const c = { source: "ml", actionId: "x" };'
expect_fail construct-nospace shared/producer.ts            'export const c = {source:"ml"};'
expect_fail construct-quoted  shared/producer.ts            'export const c = { "source": "ml" };'
expect_fail via-variable      client/src/producer.tsx       "const s = 'ml'; export const c = { source: s };"
expect_fail via-template      server/producer.ts            'const s = `ml`; export const c = { source: s };'
expect_fail allowlisted-build shared/instructional-safety/evaluate.ts 'export const c = { source: "ml" };'

expect_pass gate-reads-ml     shared/instructional-safety/evaluate.ts 'export const isMl = (s: string) => s === "ml";'
expect_pass test-files-ignored server/producer.test.ts      'export const c = { source: "ml" };'
expect_pass similar-words     server/ok.ts                  'export const a = "html"; export const b = "mlTargetLabel";'

if ! bash "$GUARD" >/dev/null; then
  echo "ci-ml-target-labels.test: the repository itself must pass" >&2
  fails=$((fails + 1))
fi

if [ "$fails" -ne 0 ]; then
  echo "ci-ml-target-labels.test: $fails case(s) failed" >&2
  exit 1
fi
echo "ci-ml-target-labels.test: OK (6 must-fail, 3 must-pass, repository clean)"
