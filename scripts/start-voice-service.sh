#!/usr/bin/env bash
# Start the Coqui XTTS voice microservice on port 8080.
# On Apple Silicon (M1/M2/M3): uses Metal (MPS) automatically — not CUDA.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PYTHON_BIN="${PYTHON_BIN:-}"
if [[ -z "$PYTHON_BIN" ]]; then
  if command -v python3.11 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3.11)"
  elif [[ -x /opt/homebrew/bin/python3.11 ]]; then
    PYTHON_BIN=/opt/homebrew/bin/python3.11
  else
    echo "Python 3.11 is required for Coqui TTS. Install it or set PYTHON_BIN." >&2
    exit 1
  fi
fi

VENV_DIR="${VOICE_VENV_DIR:-$ROOT/.venv-voice}"
if [[ ! -d "$VENV_DIR" ]]; then
  echo "Creating venv at $VENV_DIR"
  "$PYTHON_BIN" -m venv "$VENV_DIR"
  # shellcheck disable=SC1091
  source "$VENV_DIR/bin/activate"
  pip install -U pip setuptools wheel
else
  # shellcheck disable=SC1091
  source "$VENV_DIR/bin/activate"
fi

# A pre-existing venv may be incomplete after a cancelled install. Keep startup
# self-healing; set VOICE_SKIP_INSTALL=1 only in immutable production images.
if [[ "${VOICE_SKIP_INSTALL:-0}" != "1" ]]; then
  pip install -r "$ROOT/voice-service/requirements.txt"
fi

# Apple Silicon: allow CPU fallback for rare ops without MPS kernels
export PYTORCH_ENABLE_MPS_FALLBACK="${PYTORCH_ENABLE_MPS_FALLBACK:-1}"
# auto | cuda | mps | cpu
export VOICE_DEVICE="${VOICE_DEVICE:-auto}"
# Skip interactive Coqui CPML prompt (required for non-interactive warmup/enroll)
export COQUI_TOS_AGREED="${COQUI_TOS_AGREED:-1}"

export VOICE_TTS_SERVICE_URL="${VOICE_TTS_SERVICE_URL:-http://127.0.0.1:8080}"
VOICE_BIND_HOST="${VOICE_BIND_HOST:-127.0.0.1}"
VOICE_PORT="${VOICE_PORT:-8080}"
# The service-token policy reads LISTEN_HOST; give it the real bind address.
export LISTEN_HOST="$VOICE_BIND_HOST"
echo "Starting voice service on http://$VOICE_BIND_HOST:$VOICE_PORT"
echo "  VOICE_DEVICE=$VOICE_DEVICE  (M3 Pro → expect device=mps)"
echo "  Set VOICE_TTS_SERVICE_URL=$VOICE_TTS_SERVICE_URL on the Node app"
cd "$ROOT/voice-service"
exec uvicorn main:app --host "$VOICE_BIND_HOST" --port "$VOICE_PORT"
