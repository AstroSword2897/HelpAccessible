import importlib.util
from pathlib import Path

import pytest


SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "start_qwen_voice_service.py"
SPEC = importlib.util.spec_from_file_location("qwen_bootstrap", SCRIPT)
assert SPEC and SPEC.loader
bootstrap = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bootstrap)


@pytest.mark.parametrize(
    ("system", "machine", "expected"),
    [
        ("Darwin", "arm64", "mlx"),
        ("Darwin", "x86_64", "torch"),
        ("Linux", "x86_64", "torch"),
        ("Windows", "AMD64", "torch"),
    ],
)
def test_backend_selection(monkeypatch, system, machine, expected):
    monkeypatch.delenv("QWEN_TTS_BACKEND", raising=False)
    monkeypatch.setattr(bootstrap.platform, "system", lambda: system)
    monkeypatch.setattr(bootstrap.platform, "machine", lambda: machine)
    assert bootstrap.selected_backend() == expected


def test_backend_override(monkeypatch):
    monkeypatch.setenv("QWEN_TTS_BACKEND", "torch")
    assert bootstrap.selected_backend() == "torch"


def test_invalid_backend_is_rejected(monkeypatch):
    monkeypatch.setenv("QWEN_TTS_BACKEND", "unknown")
    with pytest.raises(SystemExit, match="auto, mlx, or torch"):
        bootstrap.selected_backend()
