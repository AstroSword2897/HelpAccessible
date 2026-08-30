#!/usr/bin/env bash
# Run inference-service pytest with repo-root PYTHONPATH (see inference-service/tests/conftest.py).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${INFERENCE_PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -x "${ROOT}/.venv-voice/bin/python" ]; then
    PY="${ROOT}/.venv-voice/bin/python"
  else
    PY="python3"
  fi
fi
if ! "$PY" -c "import fastapi" 2>/dev/null; then
  echo "inference pytest: fastapi missing — run: pip install -r inference-service/requirements.txt" >&2
  exit 1
fi
cd "${ROOT}/inference-service"
exec env PYTHONPATH=..:. "$PY" -m pytest tests "$@"
