"""Owner request 2026-12-08: install downloads the pretrained voice model; nothing is trained.

`--prepare` sets up the worker's environment and downloads the model, then exits without starting a server.
The model chosen for download is the one the worker loads, so a prepared install never downloads again at runtime.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

SERVICE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE))

import model_selection  # noqa: E402
import prefetch_model  # noqa: E402

SCRIPT = SERVICE.parent / "scripts" / "start_qwen_voice_service.py"
SPEC = importlib.util.spec_from_file_location("qwen_bootstrap_prepare", SCRIPT)
assert SPEC and SPEC.loader
bootstrap = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bootstrap)


@pytest.mark.parametrize(
    ("backend", "cuda", "expected"),
    [
        ("mlx", False, "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit"),
        ("torch", True, "Qwen/Qwen3-TTS-12Hz-1.7B-Base"),
        ("torch", False, "Qwen/Qwen3-TTS-12Hz-0.6B-Base"),
    ],
)
def test_default_model_matches_what_the_worker_loads(backend, cuda, expected):
    assert model_selection.resolve_model_id(backend, cuda_available=cuda, env={}) == expected


def test_configured_model_wins_and_blank_means_default():
    assert model_selection.resolve_model_id("torch", cuda_available=False, env={"QWEN_TTS_MODEL": " my/model "}) == "my/model"
    assert model_selection.resolve_model_id("torch", cuda_available=False, env={"QWEN_TTS_MODEL": "  "}) == (
        "Qwen/Qwen3-TTS-12Hz-0.6B-Base"
    )


def test_unknown_backend_is_rejected():
    with pytest.raises(ValueError, match="mlx or torch"):
        model_selection.resolve_model_id("cuda", cuda_available=True, env={})


def test_image_prefetch_auto_covers_both_torch_checkpoints():
    assert prefetch_model.image_prefetch_ids("auto") == [
        "Qwen/Qwen3-TTS-12Hz-1.7B-Base",
        "Qwen/Qwen3-TTS-12Hz-0.6B-Base",
    ]
    assert prefetch_model.image_prefetch_ids(" one/model  two/model ") == ["one/model", "two/model"]


def test_prefetch_downloads_each_model_once_and_reports_where():
    calls = []

    def fake_download(repo_id):
        calls.append(repo_id)
        return f"/cache/{repo_id}"

    paths = prefetch_model.prefetch(["a/one", "b/two", "a/one"], download=fake_download)
    assert calls == ["a/one", "b/two"]
    assert paths == {"a/one": "/cache/a/one", "b/two": "/cache/b/two"}


def test_prefetch_fails_loudly_when_a_download_fails():
    def broken(repo_id):
        raise OSError("network down")

    with pytest.raises(SystemExit, match="could not download the voice model a/one: network down"):
        prefetch_model.prefetch(["a/one"], download=broken)


def _launcher_doubles(monkeypatch, tmp_path):
    venv = tmp_path / "venv"
    (venv / "bin").mkdir(parents=True)
    (venv / "bin" / "python").write_text("")
    ran, execs = [], []
    monkeypatch.setenv("QWEN_VOICE_VENV_DIR", str(venv))
    monkeypatch.setenv("QWEN_TTS_BACKEND", "mlx")
    monkeypatch.setenv("VOICE_SKIP_INSTALL", "1")
    monkeypatch.setattr(bootstrap, "_run_checked", lambda command, env=None: ran.append((command, env)))
    monkeypatch.setattr(bootstrap.os, "execve", lambda *args: execs.append(args))
    monkeypatch.setattr(bootstrap.os, "chdir", lambda path: None)
    return venv, ran, execs


def test_prepare_downloads_the_model_and_starts_no_server(monkeypatch, tmp_path):
    venv, ran, execs = _launcher_doubles(monkeypatch, tmp_path)
    bootstrap.main(["--prepare"])
    assert execs == []
    command, env = ran[-1]
    assert command == [str(venv / "bin" / "python"), str(bootstrap.ROOT / "voice-service" / "prefetch_model.py")]
    assert env["QWEN_TTS_BACKEND"] == "mlx"


def test_without_prepare_the_launcher_still_starts_the_server(monkeypatch, tmp_path):
    _venv, ran, execs = _launcher_doubles(monkeypatch, tmp_path)
    bootstrap.main([])
    assert len(execs) == 1
    assert "uvicorn" in execs[0][1]
    assert not any("prefetch_model.py" in " ".join(command) for command, _ in ran)
