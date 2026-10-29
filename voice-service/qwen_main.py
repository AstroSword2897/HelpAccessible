"""Cross-platform Qwen3-TTS worker implementing the AuXel voice API.

Apple Silicon uses MLX; other hosts use the official PyTorch Qwen runtime.
The Node proxy sees the same HTTP contract on every backend.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import platform
import secrets
import tempfile
import threading
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import numpy as np
import soundfile as sf
from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

from metrics import metrics
from service_auth import assert_service_token_policy, configured_token, listen_host, require_service_token

def _selected_backend() -> str:
    configured = os.environ.get("QWEN_TTS_BACKEND", "auto").strip().lower()
    if configured in {"mlx", "torch"}:
        return configured
    if configured != "auto":
        raise RuntimeError("QWEN_TTS_BACKEND must be auto, mlx, or torch")
    apple_silicon = platform.system() == "Darwin" and platform.machine().lower() in {"arm64", "aarch64"}
    return "mlx" if apple_silicon else "torch"


BACKEND = _selected_backend()
SERVICE_VERSION = f"0.5.0-qwen-{BACKEND}"
CONDITIONING_VERSION = "qwen3-icl-reference-v2"
MAX_REFERENCE_SECONDS = 10.0
TARGET_SAMPLE_RATE = 24_000

_model = None
_model_id = ""
_device = "mps" if BACKEND == "mlx" else "auto"
_model_lock = threading.Lock()
_operation_lock = threading.Lock()
_handles: dict[str, tuple[str, float]] = {}
_handles_lock = threading.Lock()


def _watch_parent_process() -> None:
    """Exit an auto-started worker if its owning Node development process disappears."""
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
            os._exit(0)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    assert_service_token_policy(configured_token(), listen_host(), os.environ)
    if os.environ.get("VOICE_PARENT_PID", "").strip():
        threading.Thread(target=_watch_parent_process, name="voice-parent-watch", daemon=True).start()
    yield


app = FastAPI(title=f"AuXel Voice TTS (Qwen {BACKEND})", version=SERVICE_VERSION, lifespan=_lifespan)


def _cache_root() -> Path:
    root = Path(os.environ.get("VOICE_EMBED_CACHE_DIR", "cache/embeddings")).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def _enrollment_dir(enrollment_id: str) -> Path:
    if len(enrollment_id) != 64 or any(ch not in "0123456789abcdef" for ch in enrollment_id):
        raise ValueError("invalid enrollment id")
    root = (_cache_root() / "qwen-enrollments").resolve()
    path = (root / enrollment_id[:2] / enrollment_id).resolve()
    if not path.is_relative_to(root):
        raise ValueError("enrollment path escapes cache")
    return path


def _get_model():
    global _model, _model_id, _device
    if _model is not None:
        return _model
    with _model_lock:
        if _model is None:
            started = time.perf_counter()
            outcome = "success"
            try:
                if BACKEND == "mlx":
                    from mlx_audio.tts.utils import load_model

                    _model_id = os.environ.get("QWEN_TTS_MODEL", "").strip() or (
                        "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit"
                    )
                    _device = "mps"
                    _model = load_model(_model_id)
                else:
                    import torch
                    from qwen_tts import Qwen3TTSModel

                    _device = "cuda:0" if torch.cuda.is_available() else "cpu"
                    default_model = (
                        "Qwen/Qwen3-TTS-12Hz-1.7B-Base"
                        if _device.startswith("cuda")
                        else "Qwen/Qwen3-TTS-12Hz-0.6B-Base"
                    )
                    _model_id = os.environ.get("QWEN_TTS_MODEL", "").strip() or default_model
                    dtype = torch.bfloat16 if _device.startswith("cuda") else torch.float32
                    _model = Qwen3TTSModel.from_pretrained(
                        _model_id,
                        device_map=_device,
                        dtype=dtype,
                    )
                metrics.set_model_loaded(
                    model=_model_id,
                    device=_device,
                    loaded=True,
                    engine_version=SERVICE_VERSION,
                    parameter_count=600_000_000 if "0.6B" in _model_id else 1_700_000_000,
                )
            except Exception:
                outcome = "error"
                raise
            finally:
                metrics.model_loads_total.labels(outcome=outcome).inc()
                metrics.model_load_duration_seconds.labels(outcome=outcome).observe(
                    time.perf_counter() - started
                )
    return _model


def _decode_clip(data: bytes) -> tuple[np.ndarray, int]:
    try:
        audio, sample_rate = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Could not decode an enrollment recording.") from exc
    mono = audio.mean(axis=1)
    if sample_rate != TARGET_SAMPLE_RATE:
        from scipy.signal import resample_poly

        divisor = int(np.gcd(sample_rate, TARGET_SAMPLE_RATE))
        mono = resample_poly(mono, TARGET_SAMPLE_RATE // divisor, sample_rate // divisor).astype(np.float32)
        sample_rate = TARGET_SAMPLE_RATE
    return mono, sample_rate


def _trim_and_validate(audio: np.ndarray, sample_rate: int) -> np.ndarray:
    if not np.all(np.isfinite(audio)):
        raise HTTPException(status_code=400, detail="An enrollment recording contains invalid audio.")
    threshold = max(float(np.max(np.abs(audio))) * 0.008, 0.004)
    audible = np.flatnonzero(np.abs(audio) >= threshold)
    if not audible.size:
        raise HTTPException(status_code=400, detail="An enrollment phrase is silent.")
    padding = int(0.12 * sample_rate)
    audio = audio[max(0, int(audible[0]) - padding) : min(audio.size, int(audible[-1]) + padding + 1)]
    duration = audio.size / sample_rate
    rms = float(np.sqrt(np.mean(np.square(audio), dtype=np.float64)))
    if duration < 1.5:
        raise HTTPException(status_code=400, detail="An enrollment phrase is too short.")
    if duration > 16:
        raise HTTPException(status_code=400, detail="Keep each enrollment phrase under 15 seconds.")
    if rms < 0.008:
        raise HTTPException(status_code=400, detail="An enrollment phrase is too quiet.")
    return audio


def _build_reference(clips: list[np.ndarray], transcripts: list[str]) -> tuple[np.ndarray, str]:
    """Join complete prompted clips into one bounded in-context reference.

    Qwen's ICL cloning relies on exact alignment between the reference audio and
    its transcript. Never truncate a phrase to fill the remaining time: doing so
    would leave text in the prompt that was not actually spoken.
    """
    silence = np.zeros(int(0.12 * TARGET_SAMPLE_RATE), dtype=np.float32)
    selected_audio: list[np.ndarray] = []
    selected_text: list[str] = []
    used = 0
    limit = int(MAX_REFERENCE_SECONDS * TARGET_SAMPLE_RATE)
    for clip, transcript in zip(clips, transcripts, strict=True):
        separator_size = silence.size if selected_audio else 0
        if used + separator_size + clip.size > limit:
            continue
        if selected_audio:
            selected_audio.append(silence)
            used += silence.size
        selected_audio.append(clip)
        selected_text.append(transcript.strip())
        used += clip.size
    if not selected_audio:
        raise HTTPException(status_code=400, detail="Record at least one phrase under ten seconds.")
    reference = np.concatenate(selected_audio)
    if reference.size / TARGET_SAMPLE_RATE < 3:
        raise HTTPException(status_code=400, detail="Record at least three seconds of clear speech.")
    return reference, " ".join(selected_text)


def _issue_handle(enrollment_id: str) -> str:
    handle = secrets.token_urlsafe(32)
    now = time.monotonic()
    with _handles_lock:
        for key in [key for key, (_, expiry) in _handles.items() if expiry <= now]:
            del _handles[key]
        _handles[handle] = (enrollment_id, now + 60)
    return handle


def _consume_handle(handle: str | None) -> str:
    if not handle:
        raise HTTPException(status_code=400, detail="enrollment_handle is required")
    with _handles_lock:
        entry = _handles.pop(handle, None)
    if entry is None or entry[1] <= time.monotonic():
        raise HTTPException(status_code=404, detail="Enrollment not found — re-enroll the voice.")
    return entry[0]


def _load_enrollment(enrollment_id: str) -> tuple[Path, str]:
    try:
        directory = _enrollment_dir(enrollment_id)
        metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
    except (ValueError, OSError, json.JSONDecodeError, KeyError) as exc:
        raise HTTPException(status_code=404, detail="Enrollment not found — re-enroll the voice.") from exc
    reference = directory / "reference.wav"
    if not reference.is_file() or metadata.get("conditioning_version") != CONDITIONING_VERSION:
        raise HTTPException(status_code=404, detail="Enrollment not found — re-enroll the voice.")
    return reference, str(metadata["reference_text"])


def _synthesize_bytes(text: str, reference: Path, reference_text: str, *, mode: str) -> bytes:
    model = _get_model()
    queued_at = time.perf_counter()
    with _operation_lock:
        started = time.perf_counter()
        outcome = "success"
        try:
            if BACKEND == "mlx":
                results = list(model.generate(
                    text=text,
                    lang_code="English",
                    ref_audio=str(reference),
                    ref_text=reference_text,
                    temperature=0.35,
                    top_p=0.75,
                    top_k=15,
                    repetition_penalty=1.1,
                    verbose=False,
                ))
                chunks = [np.asarray(result.audio, dtype=np.float32) for result in results if result.audio.size]
                sample_rate = int(results[0].sample_rate) if results else TARGET_SAMPLE_RATE
            else:
                wavs, sample_rate = model.generate_voice_clone(
                    text=text,
                    language="English",
                    ref_audio=str(reference),
                    ref_text=reference_text,
                    x_vector_only_mode=False,
                    non_streaming_mode=True,
                    temperature=0.35,
                    top_p=0.75,
                    top_k=15,
                    repetition_penalty=1.1,
                    max_new_tokens=2048,
                )
                chunks = [np.asarray(wav, dtype=np.float32) for wav in wavs if np.asarray(wav).size]
        except Exception:
            outcome = "error"
            raise
        finally:
            finished = time.perf_counter()
            metrics.record_model_operation(
                operation="synthesis",
                mode=mode,
                outcome=outcome,
                duration_seconds=finished - started,
                queue_wait_seconds=started - queued_at,
            )
    if not chunks:
        raise RuntimeError("Qwen produced no audio")
    output = io.BytesIO()
    waveform = np.concatenate(chunks)
    sample_rate = int(sample_rate)
    sf.write(output, waveform, sample_rate, format="WAV", subtype="PCM_16")
    metrics.record_generated_audio(
        mode=mode,
        input_characters=len(text.strip()),
        audio_seconds=waveform.size / sample_rate,
        inference_seconds=finished - started,
    )
    return output.getvalue()


@app.get("/metrics")
def metrics_endpoint():
    metrics.update_process_metrics()
    return Response(metrics.render(), media_type=metrics.content_type())


@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "auxel-voice",
        "version": SERVICE_VERSION,
        "engine": f"qwen3-tts-{BACKEND}",
        "device": _device,
        "model_loaded": _model is not None,
    }


@app.get("/auth-check", dependencies=[Depends(require_service_token)])
def auth_check():
    """Verify worker identity and credentials without loading the model."""
    return {"ok": True, "service": "auxel-voice", "engine": f"qwen3-tts-{BACKEND}"}


@app.post("/warmup", dependencies=[Depends(require_service_token)])
def warmup():
    try:
        _get_model()
        return {"ok": True, "model_loaded": True, "device": _device, "backend": BACKEND}
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Warmup failed: {exc}") from exc


@app.post("/enroll", dependencies=[Depends(require_service_token)])
async def enroll_voice(
    speaker_wav: list[UploadFile] = File(...),
    reference_text: list[str] = Form(...),
):
    if not speaker_wav or len(speaker_wav) > 12:
        raise HTTPException(status_code=400, detail="Provide between 1 and 12 reference clips.")
    if len(speaker_wav) != len(reference_text):
        raise HTTPException(status_code=400, detail="Each reference clip needs its exact transcript.")
    clips: list[np.ndarray] = []
    digest = hashlib.sha256(CONDITIONING_VERSION.encode())
    for upload, transcript in zip(speaker_wav, reference_text, strict=True):
        clean_text = transcript.strip()
        if not clean_text or len(clean_text) > 300:
            raise HTTPException(status_code=400, detail="Invalid reference transcript.")
        data = await upload.read()
        if len(data) < 800 or len(data) > 6 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="Invalid enrollment clip size.")
        decoded, sample_rate = _decode_clip(data)
        clips.append(_trim_and_validate(decoded, sample_rate))
        digest.update(hashlib.sha256(data).digest())
        digest.update(clean_text.encode("utf-8"))
    reference, joined_text = _build_reference(clips, reference_text)
    enrollment_id = digest.hexdigest()
    directory = _enrollment_dir(enrollment_id)
    directory.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(suffix=".wav", dir=directory)
    os.close(fd)
    try:
        sf.write(temp_name, reference, TARGET_SAMPLE_RATE, subtype="PCM_16")
        os.replace(temp_name, directory / "reference.wav")
        metadata = {
            "conditioning_version": CONDITIONING_VERSION,
            "engine": "qwen3-tts",
            "clip_count": len(clips),
            "reference_text": joined_text,
            "reference_seconds": round(reference.size / TARGET_SAMPLE_RATE, 3),
        }
        (directory / "metadata.json").write_text(json.dumps(metadata), encoding="utf-8")
    finally:
        with suppress(FileNotFoundError):
            os.unlink(temp_name)
    return JSONResponse({"enrollment_id": enrollment_id})


@app.post("/enrollments/handle", dependencies=[Depends(require_service_token)])
def enrollment_handle(enrollment_id: str = Body(..., embed=True)):
    _load_enrollment(enrollment_id)
    return {"handle": _issue_handle(enrollment_id), "expires_in": 60}


@app.post("/synthesize", dependencies=[Depends(require_service_token)])
async def synthesize(
    text: str = Form(..., min_length=1, max_length=500),
    enrollment_handle: str | None = Form(None),
):
    request_started = time.perf_counter()
    metrics.request_started("synthesize")
    try:
        enrollment_id = _consume_handle(enrollment_handle)
        reference, reference_text = _load_enrollment(enrollment_id)
        audio = _synthesize_bytes(text, reference, reference_text, mode="buffered")
    except Exception as exc:
        status = exc.status_code if isinstance(exc, HTTPException) else 500
        metrics.request_finished("synthesize", "error", status, time.perf_counter() - request_started)
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=500, detail=f"Synthesis failed: {exc}") from exc
    metrics.request_finished("synthesize", "success", 200, time.perf_counter() - request_started)
    return Response(audio, media_type="audio/wav")


@app.post("/synthesize/stream", dependencies=[Depends(require_service_token)])
async def synthesize_stream(
    text: str = Form(..., min_length=1, max_length=500),
    enrollment_handle: str | None = Form(None),
):
    """Contract-compatible single AUX1 chunk; generation remains buffered locally."""
    enrollment_id = _consume_handle(enrollment_handle)
    reference, reference_text = _load_enrollment(enrollment_id)
    audio = _synthesize_bytes(text, reference, reference_text, mode="stream")
    payload = b"AUX1" + len(audio).to_bytes(4, "big") + audio
    return Response(payload, media_type="application/octet-stream")


@app.post("/embeddings/delete", dependencies=[Depends(require_service_token)])
def delete_enrollments(body: dict = Body(...)):
    deleted = missing = 0
    for enrollment_id in set(body.get("enrollment_ids", [])):
        try:
            directory = _enrollment_dir(enrollment_id)
        except ValueError:
            missing += 1
            continue
        if not directory.exists():
            missing += 1
            continue
        for name in ("reference.wav", "metadata.json"):
            with suppress(FileNotFoundError):
                (directory / name).unlink()
        with suppress(OSError):
            directory.rmdir()
        deleted += 1
    return {"deleted": deleted, "missing": missing}
