#!/usr/bin/env bash
# ADR-015 / RAG-1 §5 test 8: RAG annotates, it never decides. The BLM (shared/behavior), the safety gate
# (shared/instructional-safety, server/behaviorGate.ts) and the server BLM modules must not have a runtime import
# of shared/rag or server/rag.
#
# EVD-03 hardening:
#   - matches `from "…rag…"`, dynamic `import("…rag…")`, `require("…rag…")` and bare `import "…rag…"`;
#   - allows `import type … from "…rag…"` (erased at build time: no runtime edge);
#   - covers the server BLM modules, not only shared/;
#   - fails closed when ripgrep itself errors (exit ≥ 2) instead of printing OK.
# RAG_ISOLATION_ROOT overrides the repository root (used by scripts/ci-rag-isolation.test.sh).
set -uo pipefail
ROOT="${RAG_ISOLATION_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
cd "$ROOT" || { echo "ci-rag-isolation FAIL: cannot enter $ROOT" >&2; exit 2; }

# A RAG module path: @shared/rag, shared/rag, server/rag, or a relative ./rag, ../rag, ../../rag (any depth),
# followed by "/" or the closing quote.
RAG_PATH='(@shared/rag|[./]*shared/rag|[./]*server/rag|(\.\./)+rag|\./rag)(/[^"'\'']*)?["'\'']'
PATTERN="(from[[:space:]]+[\"']${RAG_PATH}|import[[:space:]]*\\([[:space:]]*[\"']${RAG_PATH}|require[[:space:]]*\\([[:space:]]*[\"']${RAG_PATH}|^[[:space:]]*import[[:space:]]+[\"']${RAG_PATH})"

TARGETS=()
for t in shared/behavior shared/instructional-safety server/behaviorGate.ts server/behaviorPhase3.ts \
  server/behaviorPipelineCache.ts server/journeyEngine.ts server/crisisEngine.ts server/crisisBehaviorInput.ts; do
  [[ -e "$t" ]] && TARGETS+=("$t")
done
if [[ ${#TARGETS[@]} -eq 0 ]]; then
  echo "ci-rag-isolation FAIL: no target paths found under $ROOT" >&2
  exit 2
fi

matches="$(rg -n --no-heading --glob '!*.test.ts' --glob '!*.test.tsx' -e "$PATTERN" "${TARGETS[@]}")"
rc=$?
if [[ $rc -ge 2 ]]; then
  echo "ci-rag-isolation FAIL: ripgrep error (exit $rc); refusing to report OK" >&2
  exit 2
fi
# Type-only imports have no runtime edge.
runtime="$(printf '%s\n' "$matches" | grep -Ev '^[^:]+:[0-9]+:[[:space:]]*import[[:space:]]+type[[:space:]]' | grep -v '^$' || true)"
if [[ -n "$runtime" ]]; then
  printf '%s\n' "$runtime"
  echo "ci-rag-isolation FAIL: BLM, safety-gate or server BLM code imports RAG at runtime (ADR-015: RAG never decides)" >&2
  exit 1
fi
echo "ci-rag-isolation: OK"
