#!/usr/bin/env bash
# ADR-015 / RAG-1 §5 test 8: RAG annotates, it never decides. The BLM (shared/behavior) and the safety gate
# (shared/instructional-safety, server/behaviorGate.ts) must not import from shared/rag or server/rag.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PATTERN='from ["'\''](@shared/rag|[./]*shared/rag|[./]*server/rag|\.\./rag|\./rag)'
TARGETS=(shared/behavior shared/instructional-safety)
[[ -f server/behaviorGate.ts ]] && TARGETS+=(server/behaviorGate.ts)

if rg -n --glob '!*.test.ts' -e "$PATTERN" "${TARGETS[@]}"; then
  echo "ci-rag-isolation FAIL: the BLM or the safety gate imports RAG (ADR-015: RAG never decides)" >&2
  exit 1
fi
echo "ci-rag-isolation: OK"
