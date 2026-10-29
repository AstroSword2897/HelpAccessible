#!/usr/bin/env bash
# Start the local Apple-Silicon Qwen3-TTS worker on the existing voice API port.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENV_DIR="${QWEN_VOICE_VENV_DIR:-$ROOT/.venv-qwen-voice}"
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3)}"

if [[ ! -d "$VENV_DIR" ]]; then
  "$PYTHON_BIN" -m venv "$VENV_DIR"
  "$VENV_DIR/bin/pip" install --upgrade pip setuptools wheel
fi
if [[ "${VOICE_SKIP_INSTALL:-0}" != "1" ]]; then
  "$VENV_DIR/bin/pip" install -r "$ROOT/voice-service/requirements-qwen-mlx.txt"
fi

export LISTEN_HOST="${VOICE_BIND_HOST:-127.0.0.1}"
export VOICE_EMBED_CACHE_DIR="${VOICE_EMBED_CACHE_DIR:-$ROOT/voice-service/cache/embeddings}"
VOICE_PORT="${VOICE_PORT:-8080}"

cd "$ROOT/voice-service"
exec "$VENV_DIR/bin/uvicorn" qwen_main:app --host "$LISTEN_HOST" --port "$VOICE_PORT"
