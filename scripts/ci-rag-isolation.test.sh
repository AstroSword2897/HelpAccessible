#!/usr/bin/env bash
# Self-test for scripts/ci-rag-isolation.sh (EVD-03): each runtime import form fails, type-only imports pass,
# and a ripgrep error fails closed.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
GUARD="$HERE/ci-rag-isolation.sh"
fails=0

check() { # name, expected exit, file content (written to shared/behavior/probe.ts)
  local name="$1" expected="$2" content="$3" dir rc
  dir="$(mktemp -d)"
  mkdir -p "$dir/shared/behavior" "$dir/shared/instructional-safety"
  printf '%s\n' "$content" > "$dir/shared/behavior/probe.ts"
  RAG_ISOLATION_ROOT="$dir" bash "$GUARD" >/dev/null 2>&1
  rc=$?
  rm -rf "$dir"
  if [[ "$rc" -ne "$expected" ]]; then
    echo "FAIL: $name (exit $rc, expected $expected)"
    fails=$((fails + 1))
  else
    echo "ok: $name"
  fi
}

check "clean file passes" 0 'import { x } from "./storage";'
check "'storage' is not mistaken for rag" 0 'import type { IStorage } from "../../server/storage";'
check "static from import fails" 1 'import { annotate } from "@shared/rag/annotate";'
check "relative server/rag import fails" 1 'import { a } from "../../server/rag/sources";'
check "deeper relative ../../rag import fails" 1 'import { a } from "../../rag/annotate";'
check "deeper relative dynamic ../../../rag import fails" 1 'const m = await import("../../../rag/x");'
check "dynamic import fails" 1 'const m = await import("../../server/rag/annotate");'
check "require fails" 1 'const m = require("@shared/rag");'
check "bare side-effect import fails" 1 'import "@shared/rag/register";'
check "type-only import passes" 0 'import type { EvidenceAnnotation } from "@shared/rag/types";'

# ripgrep error → fail closed (exit 2): a target that is a broken symlink makes rg error.
dir="$(mktemp -d)"; mkdir -p "$dir/shared"; ln -s "$dir/does-not-exist" "$dir/shared/behavior"
RAG_ISOLATION_ROOT="$dir" bash "$GUARD" >/dev/null 2>&1; rc=$?; rm -rf "$dir"
if [[ "$rc" -eq 2 ]]; then echo "ok: ripgrep error fails closed"; else echo "FAIL: ripgrep error (exit $rc, expected 2)"; fails=$((fails + 1)); fi

if [[ $fails -gt 0 ]]; then echo "ci-rag-isolation.test: $fails failure(s)" >&2; exit 1; fi
echo "ci-rag-isolation.test: OK"
