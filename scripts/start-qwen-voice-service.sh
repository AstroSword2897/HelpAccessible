#!/usr/bin/env bash
# Compatibility wrapper; the Python bootstrap selects MLX or PyTorch for this host.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3)}"
exec "$PYTHON_BIN" "$ROOT/scripts/start_qwen_voice_service.py"
