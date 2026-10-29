"""
AuXel voice microservice — Coqui TTS XTTS v2 (multilingual voice cloning).

Contract with Node (server/voiceTtsProxy.ts):
  POST /synthesize
    multipart: text, speaker_wav, optional prosody fields → audio/wav
  POST /synthesize/stream
    same multipart → application/octet-stream (AUX1 + length-prefixed WAV per sentence)

Env:
  VOICE_EMBED_CACHE     — default 1; set 0 to disable speaker latent disk cache
  VOICE_EMBED_CACHE_DIR — default cache/embeddings
  VOICE_DEVICE          — auto | cuda | mps | cpu (default auto)
  XTTS_MODEL, TTS_LANGUAGE — unchanged from v0.1
"""

from __future__ import annotations

import hashlib
import os
import re
import secrets
import struct
import tempfile
import threading
import time
from collections.abc import Callable
from contextlib import suppress
from functools import partial
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Annotated, Any, TypeVar

import numpy as np
import soundfile as sf
import torch
import torchaudio
from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, Field, StringConstraints

from metrics import metrics
from service_auth import assert_service_token_policy, configured_token, listen_host, require_service_token

SERVICE_VERSION = "0.3.0"
app = FastAPI(title="AuXel Voice TTS", version=SERVICE_VERSION)


@app.on_event("startup")
def _startup_service_token_policy() -> None:
    # Fail closed: the voice service holds children's voice models (VERIFY-2).
    assert_service_token_policy(configured_token(), listen_host(), os.environ)


# Single-use enrollment handles (VERIFY-2): a speak request never carries the enrollment id itself.
HANDLE_TTL_SECONDS = 60.0
MAX_LIVE_HANDLES = 1024
_handles: dict[str, tuple[str, float]] = {}
_handles_lock = threading.Lock()


def _issue_handle(enrollment_id: str) -> str:
    """A random 256-bit handle bound to one enrollment, valid for HANDLE_TTL_SECONDS, usable once."""
    now = time.monotonic()
    handle = secrets.token_urlsafe(32)
    with _handles_lock:
        for key in [k for k, (_, exp) in _handles.items() if exp <= now]:
            del _handles[key]
        if len(_handles) >= MAX_LIVE_HANDLES:
            _handles.pop(next(iter(_handles)))
        _handles[handle] = (enrollment_id, now + HANDLE_TTL_SECONDS)
    return handle


def _consume_handle(handle: str) -> str | None:
    """Removes the handle (single use) and returns its enrollment id, or None if unknown or expired."""
    with _handles_lock:
        entry = _handles.pop(handle, None)
    if entry is None:
        return None
    enrollment_id, expires_at = entry
    return enrollment_id if expires_at > time.monotonic() else None


def _enrollment_from_handle(enrollment_handle: str | None, enrollment_id: str | None) -> str | None:
    """Resolves a synthesis request's enrollment. Raw ids are refused; bad handles are 404."""
    if enrollment_id is not None:
        raise HTTPException(status_code=400, detail="enrollment_id is not accepted; send enrollment_handle.")
    if not enrollment_handle:
        return None
    resolved = _consume_handle(enrollment_handle)
    if resolved is None:
        raise HTTPException(status_code=404, detail="Enrollment not found — re-enroll the voice.")
    return resolved

STREAM_MAGIC = b"AUX1"
MAX_STREAM_SENTENCES = 24

_tts = None
_device_name: str = "cpu"
_model_load_lock = threading.Lock()
_model_operation_lock = threading.Lock()
_Result = TypeVar("_Result")


def _mps_available() -> bool:
    try:
        return bool(getattr(torch.backends, "mps", None) and torch.backends.mps.is_available())
    except Exception:
        return False


def resolve_device() -> str:
    """Prefer CUDA, then Apple Metal (MPS) on M-series Macs, else CPU."""
    forced = os.environ.get("VOICE_DEVICE", "auto").strip().lower()
    if forced in ("cuda", "mps", "cpu"):
        if forced == "cuda" and not torch.cuda.is_available():
            raise RuntimeError("VOICE_DEVICE=cuda but CUDA is not available")
        if forced == "mps" and not _mps_available():
            raise RuntimeError("VOICE_DEVICE=mps but Apple Metal (MPS) is not available")
        return forced

    if torch.cuda.is_available():
        return "cuda"
    if _mps_available():
        return "mps"
    return "cpu"


def _use_cuda_flag() -> bool:
    """Coqui's legacy `gpu=` flag only means NVIDIA CUDA."""
    return resolve_device() == "cuda"


def _load_audio_soundfile(audiopath: str, sampling_rate: int) -> torch.Tensor:
    """XTTS-compatible loader that avoids torchaudio→torchcodec (needs system FFmpeg)."""
    data, lsr = sf.read(audiopath, dtype="float32", always_2d=True)
    audio = torch.from_numpy(np.ascontiguousarray(data.T))
    if audio.size(0) != 1:
        audio = torch.mean(audio, dim=0, keepdim=True)
    if int(lsr) != int(sampling_rate):
        audio = torchaudio.functional.resample(audio, int(lsr), int(sampling_rate))
    audio.clip_(-1, 1)
    return audio


def _start_request(endpoint: str) -> float:
    metrics.request_started(endpoint)
    return time.perf_counter()


def _finish_request(endpoint: str, outcome: str, status_code: int, started_at: float) -> None:
    metrics.request_finished(
        endpoint=endpoint,
        outcome=outcome,
        status_code=status_code,
        duration_seconds=time.perf_counter() - started_at,
    )


def _run_model_operation(
    operation: str,
    mode: str,
    callback: Callable[[], _Result],
) -> tuple[_Result, float]:
    """Serialize access to Coqui's model and record queue + execution time."""
    queued_at = time.perf_counter()
    with _model_operation_lock:
        started_at = time.perf_counter()
        outcome = "success"
        try:
            return callback(), time.perf_counter() - started_at
        except Exception:
            outcome = "error"
            raise
        finally:
            finished_at = time.perf_counter()
            metrics.record_model_operation(
                operation=operation,
                mode=mode,
                outcome=outcome,
                duration_seconds=finished_at - started_at,
                queue_wait_seconds=started_at - queued_at,
            )


def _patch_xtts_audio_loader() -> None:
    """Newer torchaudio routes load() through TorchCodec; patch Coqui to use soundfile instead."""
    import TTS.tts.models.xtts as xtts_mod

    xtts_mod.load_audio = _load_audio_soundfile  # type: ignore[assignment]


def _ensure_wav_path(src_path: str, suffix: str) -> str:
    """Return a WAV path that Coqui can load through soundfile."""
    if suffix.lower() == ".wav":
        return src_path
    try:
        import librosa

        y, _ = librosa.load(src_path, sr=22050, mono=True)
    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Could not decode {suffix} speaker audio ({e!s}). "
                "Upload WAV clips (the enrollment wizard converts recordings to WAV)."
            ),
        ) from e

    wav_path = src_path + ".wav"
    sf.write(wav_path, y, 22050)
    return wav_path


def get_tts():
    global _tts, _device_name
    if _tts is not None:
        return _tts

    with _model_load_lock:
        if _tts is not None:
            return _tts

        started_at = time.perf_counter()
        outcome = "success"
        model = os.environ.get(
            "XTTS_MODEL",
            "tts_models/multilingual/multi-dataset/xtts_v2",
        )
        try:
            # Coqui XTTS checkpoints require weights_only=False on newer PyTorch.
            _orig_load = torch.load

            def _load_compat(*args, **kwargs):
                kwargs.setdefault("weights_only", False)
                return _orig_load(*args, **kwargs)

            torch.load = _load_compat  # type: ignore[assignment]

            from TTS.api import TTS

            _patch_xtts_audio_loader()

            # Helpful on Apple Silicon when an op lacks an MPS kernel.
            os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

            device = resolve_device()
            _device_name = device
            # Load on CPU first; Coqui `gpu=True` only moves to CUDA.
            _tts = TTS(model_name=model, progress_bar=False, gpu=False)
            if device != "cpu":
                _tts.to(device)
            try:
                engine_version = version("TTS")
            except PackageNotFoundError:
                engine_version = "unknown"
            parameter_count = sum(
                parameter.numel() for parameter in _tts.synthesizer.tts_model.parameters()
            )
            metrics.set_model_loaded(
                model=model,
                device=device,
                loaded=True,
                engine_version=engine_version,
                parameter_count=parameter_count,
            )
        except Exception as e:
            outcome = "error"
            _tts = None
            metrics.set_model_loaded(model=model, device=_device_name, loaded=False)
            raise HTTPException(
                status_code=503,
                detail=(
                    f"TTS engine not available: {e!s}. "
                    "Install torch/torchaudio for your platform and pip install TTS. "
                    "On Apple Silicon use the default VOICE_DEVICE=auto (MPS)."
                ),
            ) from e
        finally:
            duration = time.perf_counter() - started_at
            metrics.model_loads_total.labels(outcome=outcome).inc()
            metrics.model_load_duration_seconds.labels(outcome=outcome).observe(duration)
    return _tts


def _embed_cache_enabled() -> bool:
    return os.environ.get("VOICE_EMBED_CACHE", "1").lower() not in ("0", "false", "no")


def _cache_dir() -> Path:
    p = Path(os.environ.get("VOICE_EMBED_CACHE_DIR", "cache/embeddings"))
    p.mkdir(parents=True, exist_ok=True)
    return p


def _cache_path(key: str) -> Path:
    sub = _cache_dir() / key[:2]
    sub.mkdir(parents=True, exist_ok=True)
    return sub / f"{key}.pt"


def is_xtts(tts) -> bool:
    mn = getattr(tts, "model_name", "") or ""
    return "xtts" in mn.lower()


def _emotion_temperature(emotion: str | None) -> float | None:
    if not emotion:
        return None
    return {
        "happy": 0.82,
        "serious": 0.55,
        "neutral": 0.75,
        "calm": 0.62,
        "excited": 0.9,
        "whisper": 0.5,
        "warm": 0.7,
        "playful": 0.85,
    }.get(emotion.lower().strip())


def build_inference_kwargs(
    *,
    speed: float | None,
    temperature: float | None,
    length_penalty: float | None,
    repetition_penalty: float | None,
    top_k: int | None,
    top_p: float | None,
    emotion: str | None,
) -> dict[str, Any]:
    kw: dict[str, Any] = {}
    for key, value in (
        ("speed", speed),
        ("length_penalty", length_penalty),
        ("repetition_penalty", repetition_penalty),
        ("top_p", top_p),
    ):
        if value is not None:
            kw[key] = float(value)
    if top_k is not None:
        kw["top_k"] = int(top_k)

    temp = temperature if temperature is not None else _emotion_temperature(emotion)
    if temp is not None:
        kw["temperature"] = float(temp)
    return kw


def _load_or_compute_latents(tts, model, wav_path: str, cache_key: str):
    path = _cache_path(cache_key)
    device = next(model.parameters()).device

    if _embed_cache_enabled() and path.is_file():
        try:
            try:
                blob = torch.load(path, map_location=device, weights_only=True)
            except TypeError:
                blob = torch.load(path, map_location=device)
            gpt = blob["gpt"].to(device)
            spk = blob["spk"].to(device)
            metrics.embedding_cache_total.labels(cache="reference", result="hit").inc()
            return gpt, spk
        except Exception:
            metrics.embedding_cache_total.labels(cache="reference", result="error").inc()

    metrics.embedding_cache_total.labels(cache="reference", result="miss").inc()
    (gpt, spk), _ = _run_model_operation(
        "conditioning",
        "reference",
        lambda: model.get_conditioning_latents(audio_path=wav_path),
    )

    if _embed_cache_enabled():
        with suppress(OSError):
            torch.save({"gpt": gpt.cpu(), "spk": spk.cpu()}, path)

    return gpt.to(device), spk.to(device)


_ENROLLMENT_ID_RE = re.compile(r"^[0-9a-f]{64}$")
_ENROLLMENT_CONDITIONING_VERSION = "xtts-multi-reference-v2"


def _validate_enrollment_reference(audio_path: str) -> None:
    """Reject references that cannot produce a dependable speaker identity."""
    try:
        samples, sample_rate = sf.read(audio_path, dtype="float32", always_2d=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Could not decode an enrollment recording.") from exc

    mono = np.mean(samples, axis=1)
    duration_seconds = len(mono) / max(int(sample_rate), 1)
    if duration_seconds < 1.5:
        raise HTTPException(
            status_code=400,
            detail="An enrollment phrase is too short. Record the complete phrase.",
        )
    if duration_seconds > 16:
        raise HTTPException(
            status_code=400,
            detail="An enrollment phrase is too long. Keep each recording under 15 seconds.",
        )
    if not np.isfinite(mono).all():
        raise HTTPException(status_code=400, detail="An enrollment recording contains invalid audio.")

    rms = float(np.sqrt(np.mean(np.square(mono), dtype=np.float64)))
    peak = float(np.max(np.abs(mono), initial=0.0))
    clipped_fraction = float(np.mean(np.abs(mono) >= 0.99))
    if rms < 0.008 or peak < 0.04:
        raise HTTPException(
            status_code=400,
            detail="An enrollment phrase is too quiet. Move closer to the microphone and re-record it.",
        )
    if clipped_fraction > 0.01:
        raise HTTPException(
            status_code=400,
            detail="An enrollment phrase is distorted from being too loud. Move away from the microphone and re-record it.",
        )


def _enrollment_conditioning_latents(model, audio_paths: list[str], device):
    """Build one XTTS voice identity from all accepted reference phrases.

    XTTS handles multiple references itself: it averages speaker embeddings across
    clips, concatenates their speech, and builds chunked GPT conditioning from that
    combined signal. Calling it once is important; averaging independently-created
    GPT latents loses the temporal information XTTS uses for voice identity/prosody.
    """
    if not audio_paths:
        raise ValueError("At least one reference clip is required")

    try:
        gpt_cond_seconds = int(os.environ.get("VOICE_ENROLL_GPT_COND_SECONDS", "30"))
    except ValueError:
        gpt_cond_seconds = 30
    gpt_cond_seconds = max(6, min(30, gpt_cond_seconds))
    (gpt, speaker), _ = _run_model_operation(
        "conditioning",
        "enroll",
        partial(
            model.get_conditioning_latents,
            audio_path=audio_paths,
            max_ref_length=15,
            gpt_cond_len=gpt_cond_seconds,
            gpt_cond_chunk_len=6,
            # XTTS applies librosa trimming after moving audio to the model device.
            # librosa cannot convert an MPS/CUDA tensor to NumPy, so references are
            # quality-checked here and passed without XTTS's device-unsafe trim.
            librosa_trim_db=None,
            sound_norm_refs=False,
        ),
    )
    return gpt.to(device), speaker.to(device)


def _is_valid_enrollment_id(enrollment_id: str) -> bool:
    """Enrollment ids are the sha256 hex digests this service issues (VERIFY-2)."""
    return isinstance(enrollment_id, str) and _ENROLLMENT_ID_RE.fullmatch(enrollment_id) is not None


def _enrollment_cache_path(enrollment_id: str) -> Path:
    # Validate before touching the filesystem: the id comes from a client form field.
    if not _is_valid_enrollment_id(enrollment_id):
        raise ValueError("invalid enrollment id")
    root = (_cache_dir() / "enrollments").resolve()
    path = (root / enrollment_id[:2] / f"{enrollment_id}.pt").resolve()
    if not path.is_relative_to(root):
        raise ValueError("enrollment path escapes the cache")
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _load_enrollment(enrollment_id: str, device):
    if not _is_valid_enrollment_id(enrollment_id):
        metrics.embedding_cache_total.labels(cache="enrollment", result="invalid").inc()
        return None, None
    path = _enrollment_cache_path(enrollment_id)
    if not path.is_file():
        metrics.embedding_cache_total.labels(cache="enrollment", result="miss").inc()
        return None, None
    try:
        try:
            blob = torch.load(path, map_location=device, weights_only=True)
        except TypeError:
            blob = torch.load(path, map_location=device)
        metrics.embedding_cache_total.labels(cache="enrollment", result="hit").inc()
        return blob["gpt"].to(device), blob["spk"].to(device)
    except Exception:
        metrics.embedding_cache_total.labels(cache="enrollment", result="error").inc()
        return None, None


def _wav_bytes_from_numpy(tts, wav_arr) -> bytes:
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as out:
        out_path = out.name
    try:
        tts.synthesizer.save_wav(wav_arr, out_path)
        with open(out_path, "rb") as f:
            return f.read()
    finally:
        with suppress(OSError):
            os.unlink(out_path)


def _audio_duration_seconds(tts, wav_arr) -> float:
    sample_rate = getattr(tts.synthesizer, "output_sample_rate", None)
    if not sample_rate:
        sample_rate = 24_000
    return max(0.0, float(len(wav_arr)) / float(sample_rate))


def _postprocess_enabled() -> bool:
    return os.environ.get("VOICE_POSTPROCESS_AUDIO", "1").strip().lower() not in (
        "0",
        "false",
        "no",
    )


def _postprocess_waveform(wav_arr, sample_rate: int, *, trim_silence: bool = True):
    """Normalize output level and optionally trim silent edge padding.

    Buffered clips trim leading and trailing near-silence while retaining a
    short cushion. Streaming chunks keep their padding so sentence pauses
    remain natural. VOICE_POSTPROCESS_AUDIO can disable both operations
    immediately if production audio reveals an unexpected regression.
    """
    if not _postprocess_enabled():
        return wav_arr

    arr = np.asarray(wav_arr, dtype=np.float32)
    if arr.size == 0:
        return wav_arr

    if trim_silence:
        silence_threshold = 0.01  # Approximately -40 dBFS.
        audible = np.where(np.abs(arr) > silence_threshold)[0]
        if audible.size > 0:
            pad_samples = int(0.05 * sample_rate)
            start = max(0, int(audible[0]) - pad_samples)
            end = min(arr.size, int(audible[-1]) + pad_samples + 1)
            arr = arr[start:end]

    peak = float(np.max(np.abs(arr))) if arr.size else 0.0
    target_peak = 10 ** (-1 / 20)  # -1 dBFS.
    if peak > 1e-6:
        arr = arr * (target_peak / peak)

    return arr


def _unlink_quiet(path: str) -> None:
    with suppress(OSError):
        os.unlink(path)


def _synthesize_xtts(
    tts,
    text: str,
    lang: str,
    infer_kw: dict[str, Any],
    *,
    stream_sentences: bool,
    spk_path: str | None = None,
    speaker_hash: str | None = None,
    gpt_lat=None,
    spk_emb=None,
    request_started_at: float | None = None,
):
    model = tts.synthesizer.tts_model
    if gpt_lat is None or spk_emb is None:
        if spk_path is None or speaker_hash is None:
            raise ValueError(
                "Either (spk_path, speaker_hash) or (gpt_lat, spk_emb) must be provided"
            )
        gpt_lat, spk_emb = _load_or_compute_latents(tts, model, spk_path, speaker_hash)

    if not stream_sentences:
        out, inference_seconds = _run_model_operation(
            "synthesis",
            "buffered",
            lambda: model.inference(
                text.strip(),
                lang,
                gpt_lat,
                spk_emb,
                enable_text_splitting=True,
                **infer_kw,
            ),
        )
        sample_rate = getattr(tts.synthesizer, "output_sample_rate", None) or 24_000
        processed_wav = _postprocess_waveform(out["wav"], sample_rate)
        audio_seconds = _audio_duration_seconds(tts, processed_wav)
        metrics.record_generated_audio(
            mode="buffered",
            input_characters=len(text.strip()),
            audio_seconds=audio_seconds,
            inference_seconds=inference_seconds,
        )
        return _wav_bytes_from_numpy(tts, processed_wav)

    sens = tts.synthesizer.split_into_sentences(text)
    sens = [s.strip() for s in sens if s.strip()][:MAX_STREAM_SENTENCES]
    if not sens:
        sens = [text.strip() or "."]

    def gen():
        yield STREAM_MAGIC
        for index, sentence in enumerate(sens):
            out, inference_seconds = _run_model_operation(
                "synthesis",
                "stream",
                partial(
                    model.inference,
                    sentence,
                    lang,
                    gpt_lat,
                    spk_emb,
                    enable_text_splitting=False,
                    **infer_kw,
                ),
            )
            sample_rate = getattr(tts.synthesizer, "output_sample_rate", None) or 24_000
            processed_wav = _postprocess_waveform(
                out["wav"], sample_rate, trim_silence=False
            )
            audio_seconds = _audio_duration_seconds(tts, processed_wav)
            metrics.record_generated_audio(
                mode="stream",
                input_characters=len(sentence),
                audio_seconds=audio_seconds,
                inference_seconds=inference_seconds,
            )
            chunk = _wav_bytes_from_numpy(tts, processed_wav)
            if index == 0 and request_started_at is not None:
                metrics.time_to_first_audio_seconds.labels(mode="stream").observe(
                    time.perf_counter() - request_started_at
                )
            metrics.stream_chunks_total.inc()
            yield struct.pack(">I", len(chunk))
            yield chunk

    return gen


def _update_device_metrics() -> None:
    if _device_name == "cuda" and torch.cuda.is_available():
        metrics.device_memory_bytes.labels(device="cuda", kind="allocated").set(
            torch.cuda.memory_allocated()
        )
        metrics.device_memory_bytes.labels(device="cuda", kind="reserved").set(
            torch.cuda.memory_reserved()
        )
    elif _device_name == "mps" and _mps_available():
        metrics.device_memory_bytes.labels(device="mps", kind="allocated").set(
            torch.mps.current_allocated_memory()
        )
        metrics.device_memory_bytes.labels(device="mps", kind="driver").set(
            torch.mps.driver_allocated_memory()
        )


@app.get("/metrics")
def metrics_endpoint() -> Response:
    _update_device_metrics()
    metrics.update_process_metrics()
    return Response(content=metrics.render(), media_type=metrics.content_type())


@app.get("/health")
def health():
    # Report capability without forcing a full model load (first /synthesize loads XTTS).
    try:
        device = resolve_device()
    except Exception:
        device = "cpu"
    return {
        "ok": True,
        "service": "auxel-voice",
        "version": SERVICE_VERSION,
        "device": device,
        "cuda": device == "cuda",
        "mps": device == "mps",
        "model_loaded": _tts is not None,
        "active_device": _device_name if _tts is not None else None,
    }


@app.post("/warmup", dependencies=[Depends(require_service_token)])
def warmup():
    """Load XTTS into memory (cold start can take tens of seconds on first call)."""
    started_at = _start_request("warmup")
    try:
        tts = get_tts()
        _finish_request("warmup", "success", 200, started_at)
        return {
            "ok": True,
            "model_loaded": tts is not None,
            "device": _device_name,
        }
    except HTTPException as exc:
        _finish_request("warmup", "error", exc.status_code, started_at)
        raise
    except Exception as e:
        _finish_request("warmup", "error", 503, started_at)
        raise HTTPException(status_code=503, detail=f"Warmup failed: {e}") from e


async def _read_speaker_file(speaker_wav: UploadFile) -> tuple[bytes, str, str]:
    data = await speaker_wav.read()
    if len(data) < 800:
        raise HTTPException(status_code=400, detail="Speaker audio too short")

    suffix = Path(speaker_wav.filename or "speaker.wav").suffix or ".wav"
    if suffix not in (".wav", ".webm", ".ogg", ".mp4", ".m4a"):
        suffix = ".wav"

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as spk:
        spk.write(data)
        spk_path = spk.name

    wav_path = _ensure_wav_path(spk_path, suffix)
    if wav_path != spk_path:
        with suppress(OSError):
            os.unlink(spk_path)
        spk_path = wav_path

    h = hashlib.sha256(data).hexdigest()
    return data, spk_path, h


class EnrollmentModelUnsupported(HTTPException):
    """The loaded model cannot enroll (not XTTS): a deployment fault, still answered as 422 for API compatibility."""

    def __init__(self) -> None:
        super().__init__(status_code=422, detail="Enrollment requires XTTS model")


@app.post("/enroll", dependencies=[Depends(require_service_token)])
async def enroll_voice(speaker_wav: list[UploadFile] = File(...)):
    started_at = _start_request("enroll")
    try:
        if not speaker_wav:
            raise HTTPException(status_code=400, detail="At least one speaker_wav file required")
        if len(speaker_wav) > 12:
            raise HTTPException(status_code=400, detail="Maximum 12 reference clips per enrollment")

        tts = get_tts()
        if not is_xtts(tts):
            raise EnrollmentModelUnsupported()

        model = tts.synthesizer.tts_model
        device = next(model.parameters()).device

        clip_hashes: list[str] = []
        tmp_paths: list[str] = []

        try:
            try:
                for clip in speaker_wav:
                    _, path, h = await _read_speaker_file(clip)
                    tmp_paths.append(path)
                    _validate_enrollment_reference(path)
                    clip_hashes.append(h)
                gpt_cond, speaker_embedding = _enrollment_conditioning_latents(
                    model,
                    tmp_paths,
                    device,
                )
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(
                    status_code=500,
                    detail=f"Enrollment failed while encoding voice samples: {e!s}",
                ) from e
        finally:
            for p in tmp_paths:
                with suppress(OSError):
                    os.unlink(p)

        # Version the digest so re-enrolling the same clips cannot accidentally reuse
        # embeddings produced by the old per-clip latent-averaging algorithm.
        combined = _ENROLLMENT_CONDITIONING_VERSION + ":" + "".join(sorted(clip_hashes))
        enrollment_id = hashlib.sha256(combined.encode()).hexdigest()

        enrollment_path = _enrollment_cache_path(enrollment_id)
        torch.save(
            {
                "gpt": gpt_cond.cpu(),
                "spk": speaker_embedding.cpu(),
                "conditioning_version": _ENROLLMENT_CONDITIONING_VERSION,
                "clip_count": len(clip_hashes),
            },
            enrollment_path,
        )
        duration = time.perf_counter() - started_at
        metrics.enrollment_duration_seconds.labels(outcome="success").observe(duration)
        _finish_request("enroll", "success", 200, started_at)
        return JSONResponse({"enrollment_id": enrollment_id})
    except HTTPException as exc:
        # client_error: the request or its audio was rejected (too short, too many clips). A model
        # that cannot enroll is a deployment fault even though the API answers 422.
        client_rejected = exc.status_code < 500 and not isinstance(exc, EnrollmentModelUnsupported)
        outcome = "client_error" if client_rejected else "server_error"
        metrics.enrollment_duration_seconds.labels(outcome=outcome).observe(
            time.perf_counter() - started_at
        )
        _finish_request("enroll", "error", exc.status_code, started_at)
        raise
    except Exception:
        metrics.enrollment_duration_seconds.labels(outcome="server_error").observe(
            time.perf_counter() - started_at
        )
        _finish_request("enroll", "error", 500, started_at)
        raise


@app.post("/enrollments/handle", dependencies=[Depends(require_service_token)])
async def issue_enrollment_handle(enrollment_id: str = Body(..., embed=True)):
    """Exchanges a stored enrollment id for a single-use, short-lived handle (VERIFY-2).

    404 when the id is malformed or names no enrollment, so the caller can discard it.
    """
    if not _is_valid_enrollment_id(enrollment_id) or not _enrollment_cache_path(enrollment_id).is_file():
        raise HTTPException(status_code=404, detail="Enrollment not found — re-enroll the voice.")
    return {"handle": _issue_handle(enrollment_id), "expires_in": int(HANDLE_TTL_SECONDS)}


_SHA256_HEX = r"^[0-9a-f]{64}$"
_MAX_DELETE_ITEMS = 50


class EmbeddingDeleteRequest(BaseModel):
    """S3-4: what account deletion (or removing a child's voice) asks this service to forget."""

    enrollment_ids: list[Annotated[str, StringConstraints(pattern=_SHA256_HEX)]] = Field(
        default_factory=list, max_length=_MAX_DELETE_ITEMS
    )
    reference_hashes: list[Annotated[str, StringConstraints(pattern=_SHA256_HEX)]] = Field(
        default_factory=list, max_length=_MAX_DELETE_ITEMS
    )


def _embedding_file(root: Path, key: str) -> Path:
    """The cache file for a validated key, refusing anything outside `root`. Creates nothing."""
    root = root.resolve()
    path = (root / key[:2] / f"{key}.pt").resolve()
    if not path.is_relative_to(root):
        raise ValueError("embedding path escapes the cache")
    return path


@app.post("/embeddings/delete", dependencies=[Depends(require_service_token)])
async def delete_embeddings(body: EmbeddingDeleteRequest):
    """S3-4: removes enrollment latents and reference latents (keyed by the sample's SHA-256).

    A file that is already gone counts as `missing`, not an error, so the caller can retry safely.
    """
    targets = [_embedding_file(_cache_dir() / "enrollments", i) for i in body.enrollment_ids]
    targets += [_embedding_file(_cache_dir(), h) for h in body.reference_hashes]
    deleted = missing = 0
    for path in dict.fromkeys(targets):
        try:
            path.unlink()
            deleted += 1
        except FileNotFoundError:
            missing += 1
    return {"deleted": deleted, "missing": missing}


@app.post("/synthesize", dependencies=[Depends(require_service_token)])
async def synthesize(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    enrollment_handle: str | None = Form(None),
    speed: float | None = Form(None),
    temperature: float | None = Form(None),
    length_penalty: float | None = Form(None),
    repetition_penalty: float | None = Form(None),
    top_k: int | None = Form(None),
    top_p: float | None = Form(None),
    emotion: str | None = Form(None),
):
    started_at = _start_request("synthesize")
    spk_path: str | None = None

    try:
        enrollment_id = _enrollment_from_handle(enrollment_handle, enrollment_id)
        lang = os.environ.get("TTS_LANGUAGE", "en")
        infer_kw = build_inference_kwargs(
            speed=speed,
            temperature=temperature,
            length_penalty=length_penalty,
            repetition_penalty=repetition_penalty,
            top_k=top_k,
            top_p=top_p,
            emotion=emotion,
        )
        tts = get_tts()
        if is_xtts(tts):
            model = tts.synthesizer.tts_model
            device = next(model.parameters()).device
            gpt_lat, spk_emb = None, None
            spk_hash: str | None = None

            if enrollment_id:
                gpt_lat, spk_emb = _load_enrollment(enrollment_id, device)
                if gpt_lat is None:
                    raise HTTPException(
                        status_code=404,
                        detail="Enrollment not found — re-enroll the voice.",
                    )

            if gpt_lat is None:
                if speaker_wav is None:
                    raise HTTPException(
                        status_code=400,
                        detail="Provide enrollment_handle or speaker_wav.",
                    )
                _, spk_path, spk_hash = await _read_speaker_file(speaker_wav)

            wav_bytes = _synthesize_xtts(
                tts,
                text,
                lang,
                infer_kw,
                stream_sentences=False,
                spk_path=spk_path,
                speaker_hash=spk_hash,
                gpt_lat=gpt_lat,
                spk_emb=spk_emb,
            )
            _finish_request("synthesize", "success", 200, started_at)
            return Response(content=wav_bytes, media_type="audio/wav")

        # Non-XTTS models
        if speaker_wav is None:
            raise HTTPException(status_code=400, detail="speaker_wav required for non-XTTS models")
        _, spk_path, _ = await _read_speaker_file(speaker_wav)
        out_fd, out_path = tempfile.mkstemp(suffix=".wav")
        os.close(out_fd)
        try:
            _, inference_seconds = _run_model_operation(
                "synthesis",
                "buffered",
                lambda: tts.tts_to_file(
                    text=text,
                    speaker_wav=spk_path,
                    language=lang,
                    file_path=out_path,
                ),
            )
            audio_seconds = float(sf.info(out_path).duration)
            metrics.record_generated_audio(
                mode="buffered",
                input_characters=len(text.strip()),
                audio_seconds=audio_seconds,
                inference_seconds=inference_seconds,
            )
            with open(out_path, "rb") as f:
                wav_bytes = f.read()
        finally:
            _unlink_quiet(out_path)
        _finish_request("synthesize", "success", 200, started_at)
        return Response(content=wav_bytes, media_type="audio/wav")
    except HTTPException as exc:
        _finish_request("synthesize", "error", exc.status_code, started_at)
        raise
    except Exception:
        _finish_request("synthesize", "error", 500, started_at)
        raise
    finally:
        if spk_path:
            _unlink_quiet(spk_path)


def _instrument_stream(source, endpoint: str, started_at: float, cleanup_paths: list[str]):
    outcome = "success"
    status_code = 200
    try:
        yield from source
    except GeneratorExit:
        outcome = "cancelled"
        status_code = 499
        raise
    except Exception:
        outcome = "error"
        status_code = 500
        raise
    finally:
        for path in cleanup_paths:
            _unlink_quiet(path)
        _finish_request(endpoint, outcome, status_code, started_at)


def _build_single_wav_stream(tts, text: str, lang: str, spk_path: str, started_at: float):
    out_fd, out_path = tempfile.mkstemp(suffix=".wav")
    os.close(out_fd)
    try:
        _, inference_seconds = _run_model_operation(
            "synthesis",
            "stream",
            lambda: tts.tts_to_file(
                text=text,
                speaker_wav=spk_path,
                language=lang,
                file_path=out_path,
            ),
        )
        audio_seconds = float(sf.info(out_path).duration)
        metrics.record_generated_audio(
            mode="stream",
            input_characters=len(text.strip()),
            audio_seconds=audio_seconds,
            inference_seconds=inference_seconds,
        )
        with open(out_path, "rb") as wav_file:
            body = wav_file.read()
    finally:
        _unlink_quiet(out_path)

    metrics.time_to_first_audio_seconds.labels(mode="stream").observe(
        time.perf_counter() - started_at
    )
    metrics.stream_chunks_total.inc()
    return iter((STREAM_MAGIC, struct.pack(">I", len(body)), body))


async def _resolve_xtts_speaker(tts, enrollment_id: str | None, speaker_wav: UploadFile | None):
    model = tts.synthesizer.tts_model
    device = next(model.parameters()).device
    gpt_lat, spk_emb = None, None
    spk_path: str | None = None
    spk_hash: str | None = None

    if enrollment_id:
        gpt_lat, spk_emb = _load_enrollment(enrollment_id, device)
        if gpt_lat is None:
            raise HTTPException(
                status_code=404,
                detail="Enrollment not found — re-enroll the voice.",
            )

    if gpt_lat is None:
        if speaker_wav is None:
            raise HTTPException(
                status_code=400,
                detail="Provide enrollment_handle or speaker_wav.",
            )
        _, spk_path, spk_hash = await _read_speaker_file(speaker_wav)

    return gpt_lat, spk_emb, spk_path, spk_hash


@app.post("/synthesize/stream", dependencies=[Depends(require_service_token)])
async def synthesize_stream(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    enrollment_handle: str | None = Form(None),
    speed: float | None = Form(None),
    temperature: float | None = Form(None),
    length_penalty: float | None = Form(None),
    repetition_penalty: float | None = Form(None),
    top_k: int | None = Form(None),
    top_p: float | None = Form(None),
    emotion: str | None = Form(None),
):
    started_at = _start_request("synthesize_stream")
    spk_path: str | None = None
    handed_off = False

    try:
        enrollment_id = _enrollment_from_handle(enrollment_handle, enrollment_id)
        lang = os.environ.get("TTS_LANGUAGE", "en")
        infer_kw = build_inference_kwargs(
            speed=speed,
            temperature=temperature,
            length_penalty=length_penalty,
            repetition_penalty=repetition_penalty,
            top_k=top_k,
            top_p=top_p,
            emotion=emotion,
        )
        tts = get_tts()
        if not is_xtts(tts):
            if speaker_wav is None:
                raise HTTPException(
                    status_code=400,
                    detail="speaker_wav required for non-XTTS models",
                )
            _, spk_path, _ = await _read_speaker_file(speaker_wav)
            source = _build_single_wav_stream(tts, text, lang, spk_path, started_at)
        else:
            gpt_lat, spk_emb, spk_path, spk_hash = await _resolve_xtts_speaker(
                tts,
                enrollment_id,
                speaker_wav,
            )
            chunk_gen = _synthesize_xtts(
                tts,
                text,
                lang,
                infer_kw,
                stream_sentences=True,
                spk_path=spk_path,
                speaker_hash=spk_hash,
                gpt_lat=gpt_lat,
                spk_emb=spk_emb,
                request_started_at=started_at,
            )
            source = chunk_gen()

        cleanup_paths = [spk_path] if spk_path else []
        response = StreamingResponse(
            _instrument_stream(
                source,
                "synthesize_stream",
                started_at,
                cleanup_paths,
            ),
            media_type="application/octet-stream",
        )
        handed_off = True
        return response
    except HTTPException as exc:
        _finish_request("synthesize_stream", "error", exc.status_code, started_at)
        raise
    except Exception:
        _finish_request("synthesize_stream", "error", 500, started_at)
        raise
    finally:
        if not handed_off and spk_path:
            _unlink_quiet(spk_path)
