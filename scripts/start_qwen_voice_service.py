#!/usr/bin/env python3
"""Cross-platform bootstrap for the local Qwen voice worker.

`--prepare` (npm run voice:install): create the environment, install it, download the pretrained model, and exit.
"""

from __future__ import annotations

import os
import platform
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
_active_process: subprocess.Popen[bytes] | None = None


def _stop_active_process(_signal_number: int, _frame: object) -> None:
    global _active_process
    if _active_process is not None and _active_process.poll() is None:
        _active_process.terminate()
        try:
            _active_process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            _active_process.kill()
    raise SystemExit(0)


def _run_checked(command: list[str], env: dict[str, str] | None = None) -> None:
    global _active_process
    _active_process = subprocess.Popen(command, env=env)
    return_code = _active_process.wait()
    _active_process = None
    if return_code:
        raise subprocess.CalledProcessError(return_code, command)


def _watch_parent() -> None:
    raw_parent_pid = os.environ.get("VOICE_PARENT_PID", "").strip()
    if not raw_parent_pid:
        return
    try:
        parent_pid = int(raw_parent_pid)
    except ValueError:
        return
    while True:
        time.sleep(2)
        try:
            os.kill(parent_pid, 0)
        except OSError:
            os.kill(os.getpid(), signal.SIGTERM)
            return


def selected_backend() -> str:
    configured = os.environ.get("QWEN_TTS_BACKEND", "auto").strip().lower()
    if configured in {"mlx", "torch"}:
        return configured
    if configured != "auto":
        raise SystemExit("QWEN_TTS_BACKEND must be auto, mlx, or torch")
    apple_silicon = platform.system() == "Darwin" and platform.machine().lower() in {"arm64", "aarch64"}
    return "mlx" if apple_silicon else "torch"


def venv_python(directory: Path) -> Path:
    return directory / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def main(argv: list[str] | None = None) -> None:
    """Start the worker; with --prepare, set up its environment and download the pretrained model, then exit."""
    prepare_only = "--prepare" in (sys.argv[1:] if argv is None else argv)
    signal.signal(signal.SIGTERM, _stop_active_process)
    signal.signal(signal.SIGINT, _stop_active_process)
    if os.environ.get("VOICE_PARENT_PID", "").strip():
        threading.Thread(target=_watch_parent, name="voice-bootstrap-parent-watch", daemon=True).start()
    backend = selected_backend()
    default_venv = ".venv-qwen-voice" if backend == "mlx" else ".venv-qwen-voice-torch"
    venv_dir = Path(os.environ.get("QWEN_VOICE_VENV_DIR", ROOT / default_venv)).resolve()
    python = venv_python(venv_dir)
    requirements = ROOT / "voice-service" / f"requirements-qwen-{backend}.txt"

    if not python.exists():
        _run_checked([sys.executable, "-m", "venv", str(venv_dir)])
        _run_checked([str(python), "-m", "pip", "install", "--upgrade", "pip", "setuptools", "wheel"])
    if os.environ.get("VOICE_SKIP_INSTALL", "0") != "1":
        _run_checked([str(python), "-m", "pip", "install", "-r", str(requirements)])

    env = dict(os.environ)
    env["QWEN_TTS_BACKEND"] = backend
    env.setdefault("LISTEN_HOST", env.get("VOICE_BIND_HOST", "127.0.0.1"))
    env.setdefault("VOICE_EMBED_CACHE_DIR", str(ROOT / "voice-service" / "cache" / "embeddings"))
    if prepare_only:
        # Owner request 2026-12-08: the install downloads the model the worker will load; nothing is trained.
        _run_checked([str(python), str(ROOT / "voice-service" / "prefetch_model.py")], env=env)
        return
    port = env.get("VOICE_PORT", "8080")
    os.chdir(ROOT / "voice-service")
    os.execve(
        str(python),
        [str(python), "-m", "uvicorn", "qwen_main:app", "--host", env["LISTEN_HOST"], "--port", port],
        env,
    )


if __name__ == "__main__":
    main()
# Task (PR #316): npm run voice:install downloads the pretrained voice model at install; nothing is trained.
