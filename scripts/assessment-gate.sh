#!/usr/bin/env bash
# Parse assessment STATUS / validation report and emit GATE_VERDICT.json.
# Default: NOT_VERIFIED (never fabricates human sign-off).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPORT="${ROOT}/docs/assessment/PSYCHOMETRIC_VALIDATION_REPORT.md"
OUT="${ROOT}/docs/assessment/GATE_VERDICT.json"

mkdir -p "$(dirname "$OUT")"

reason="awaiting human sign-off"
status="NOT_VERIFIED"

if [[ ! -f "$REPORT" ]]; then
  reason="missing PSYCHOMETRIC_VALIDATION_REPORT.md"
fi

# Default remains NOT_VERIFIED. Never invent VERIFIED without explicit force + clean signed report.

# Only emit VERIFIED when explicitly forced AND report has no NOT_MEASURED AND sign-off present
if [[ "${ASSESSMENT_GATE_FORCE_VERIFIED:-}" == "1" ]]; then
  if [[ -f "$REPORT" ]] && ! grep -q "NOT_MEASURED" "$REPORT" && grep -qi "signed-off\|sign-off:.*@" "$REPORT"; then
    status="VERIFIED"
    reason="forced with clean report and sign-off marker"
  else
    reason="ASSESSMENT_GATE_FORCE_VERIFIED set but report incomplete or unsigned"
  fi
fi

cat >"$OUT" <<EOF
{
  "status": "${status}",
  "reason": "${reason}"
}
EOF

echo "Wrote ${OUT} status=${status} reason=${reason}"
