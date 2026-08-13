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
  VOICE_FINETUNE_JOBS_DIR    — default training_jobs (scratch space, deleted per job on completion)
  VOICE_FINETUNE_EPOCHS      — default 3 (experimental; Coqui's own demo default is 10)
  VOICE_FINETUNE_BATCH_SIZE  — default 2
"""

from __future__ import annotations

import hashlib
import os
import shutil
import struct
import tempfile
import threading
import time
import uuid
from collections.abc import Callable
from contextlib import suppress
from copy import deepcopy
from functools import partial
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any, TypeVar

import numpy as np
import soundfile as sf
import torch
import torchaudio
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse

from metrics import metrics

SERVICE_VERSION = "0.3.0"
app = FastAPI(title="AuXel Voice TTS", version=SERVICE_VERSION)

STREAM_MAGIC = b"AUX1"
MAX_STREAM_SENTENCES = 24
FINETUNE_MIN_TOTAL_SECONDS = 120.0
FINETUNE_JOBS_ROOT = Path(os.environ.get("VOICE_FINETUNE_JOBS_DIR", "training_jobs")).resolve()
FINETUNE_NUM_EPOCHS = int(os.environ.get("VOICE_FINETUNE_EPOCHS", "3"))
FINETUNE_BATCH_SIZE = int(os.environ.get("VOICE_FINETUNE_BATCH_SIZE", "2"))

_tts = None
_device_name: str = "cpu"
_model_load_lock = threading.Lock()
_model_operation_lock = threading.Lock()
_gpt_swap_lock = threading.Lock()
_base_gpt_state: dict[str, torch.Tensor] | None = None
_current_finetune_id: str | None = None
_finetune_jobs: dict[str, dict[str, Any]] = {}
_finetune_jobs_lock = threading.Lock()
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


def _patch_torchaudio_load() -> None:
    """The GPT fine-tuning dataset loader (TTS.tts.layers.xtts.trainer.dataset) imports XTTS's
    load_audio directly at import time, so patching only the xtts module's attribute above doesn't
    reach it — that copy still calls torchaudio.load() -> TorchCodec -> ModuleNotFoundError (no
    system FFmpeg/torchcodec here). Patch torchaudio.load itself, which every caller ultimately
    goes through, so training data loading works too.
    """

    def _load_compat(path, *_args, **_kwargs):
        data, sr = sf.read(path, dtype="float32", always_2d=True)
        return torch.from_numpy(np.ascontiguousarray(data.T)), sr

    torchaudio.load = _load_compat  # type: ignore[assignment]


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
            _patch_torchaudio_load()

            # Helpful on Apple Silicon when an op lacks an MPS kernel.
            os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

            device = resolve_device()
            _device_name = device
            # Load on CPU first; Coqui `gpu=True` only moves to CUDA.
            _tts = TTS(model_name=model, progress_bar=False, gpu=False)
            if device != "cpu":
                _tts.to(device)

            if is_xtts(_tts):
                global _base_gpt_state
                _base_gpt_state = deepcopy(_tts.synthesizer.tts_model.gpt.state_dict())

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
        "neutral": 0.8,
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


def _trim_silence_inplace(path: str, top_db: float = 40.0) -> None:
    """Trim leading/trailing near-silence from a WAV file in place, on CPU.

    XTTS's own `librosa_trim_db` conditioning-latent parameter runs the trim
    *after* moving the audio tensor to the inference device, which crashes on
    MPS (and would on CUDA too — librosa/numpy need a CPU array). Longer
    reference clips make leading/trailing dead air (a pause before/after
    speaking) more likely, and left untrimmed it gets baked into the
    conditioning latents — surfacing as mid-utterance gaps or a trailing tail
    of noise at synthesis time. Trimming ourselves on CPU before handing files
    to get_conditioning_latents avoids the device crash entirely.
    """
    import librosa

    y, sr = librosa.load(path, sr=None, mono=True)
    trimmed, _ = librosa.effects.trim(y, top_db=top_db)
    if trimmed.size == 0:
        return
    sf.write(path, trimmed, sr)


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
    _trim_silence_inplace(wav_path)
    (gpt, spk), _ = _run_model_operation(
        "conditioning",
        "reference",
        lambda: model.get_conditioning_latents(audio_path=wav_path, sound_norm_refs=True),
    )

    if _embed_cache_enabled():
        with suppress(OSError):
            torch.save({"gpt": gpt.cpu(), "spk": spk.cpu()}, path)

    return gpt.to(device), spk.to(device)


def _enrollment_cache_path(enrollment_id: str) -> Path:
    sub = _cache_dir() / "enrollments" / enrollment_id[:2]
    sub.mkdir(parents=True, exist_ok=True)
    return sub / f"{enrollment_id}.pt"


def _load_enrollment(enrollment_id: str, device):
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


@app.post("/warmup")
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


@app.post("/enroll")
async def enroll_voice(speaker_wav: list[UploadFile] = File(...)):
    started_at = _start_request("enroll")
    try:
        if not speaker_wav:
            raise HTTPException(status_code=400, detail="At least one speaker_wav file required")
        if len(speaker_wav) > 12:
            raise HTTPException(status_code=400, detail="Maximum 12 reference clips per enrollment")

        tts = get_tts()
        if not is_xtts(tts):
            raise HTTPException(status_code=422, detail="Enrollment requires XTTS model")

        model = tts.synthesizer.tts_model
        device = next(model.parameters()).device

        clip_hashes: list[str] = []
        tmp_paths: list[str] = []

        try:
            try:
                for clip in speaker_wav:
                    _, path, h = await _read_speaker_file(clip)
                    tmp_paths.append(path)
                    clip_hashes.append(h)

                # Pass every clip to XTTS in one call so it conditions on the full
                # concatenated reference (chunked + averaged natively) instead of
                # averaging independently-encoded per-clip latents, which dilutes
                # pitch/timbre identity when each clip is only a few seconds long.
                for p in tmp_paths:
                    _trim_silence_inplace(p)

                (gpt_avg, spk_avg), _ = _run_model_operation(
                    "conditioning",
                    "enroll",
                    partial(
                        model.get_conditioning_latents,
                        audio_path=tmp_paths,
                        max_ref_length=30,
                        gpt_cond_len=30,
                        gpt_cond_chunk_len=6,
                        sound_norm_refs=True,
                    ),
                )
                gpt_avg = gpt_avg.to(device)
                spk_avg = spk_avg.to(device)
                # get_conditioning_latents() L2-normalizes each per-clip speaker embedding
                # (l2_norm=True) then mean-pools them, but never renormalizes the result —
                # averaging multiple unit vectors yields a shrunken (<1 norm) vector, diluting
                # how strongly this speaker's timbre is expressed to the vocoder relative to
                # its own learned bias. Restore unit norm to match what the speaker encoder
                # actually produces per-clip.
                spk_norm = torch.norm(spk_avg)
                if spk_norm > 0:
                    spk_avg = spk_avg / spk_norm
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

        combined = "".join(sorted(clip_hashes))
        enrollment_id = hashlib.sha256(combined.encode()).hexdigest()

        enrollment_path = _enrollment_cache_path(enrollment_id)
        torch.save({"gpt": gpt_avg.cpu(), "spk": spk_avg.cpu()}, enrollment_path)
        duration = time.perf_counter() - started_at
        metrics.enrollment_duration_seconds.labels(outcome="success").observe(duration)
        _finish_request("enroll", "success", 200, started_at)
        return JSONResponse({"enrollment_id": enrollment_id})
    except HTTPException as exc:
        metrics.enrollment_duration_seconds.labels(outcome="error").observe(
            time.perf_counter() - started_at
        )
        _finish_request("enroll", "error", exc.status_code, started_at)
        raise
    except Exception:
        metrics.enrollment_duration_seconds.labels(outcome="error").observe(
            time.perf_counter() - started_at
        )
        _finish_request("enroll", "error", 500, started_at)
        raise


# --- Per-user fine-tuning (experimental) -----------------------------------
#
# Zero-shot XTTS cloning (above) has a real accuracy ceiling for voices/accents
# underrepresented in the base checkpoint's training data. This section adds an
# opt-in path that fine-tunes the GPT decoder on a user's own recordings, using
# Coqui's own bundled single-speaker trainer (TTS.demos.xtts_ft_demo). Training
# runs in a background thread; the client polls /finetune/status/{job_id}.
#
# Only the GPT submodule's weights are extracted from the trainer's checkpoint
# and swapped into the shared, already-loaded Xtts model at synthesis time —
# the DVAE/HiFiGAN/tokenizer and the zero-shot conditioning latents are reused
# unchanged. This keeps memory bounded to one loaded model plus small per-user
# GPT deltas instead of one full model per user.


def _finetune_cache_dir() -> Path:
    d = _cache_dir() / "finetunes"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _finetune_cache_path(finetune_id: str) -> Path:
    return _finetune_cache_dir() / f"{finetune_id}.pt"


def _set_job(job_id: str, **fields: Any) -> None:
    with _finetune_jobs_lock:
        _finetune_jobs.setdefault(job_id, {})
        _finetune_jobs[job_id].update(fields)


def _get_job(job_id: str) -> dict[str, Any] | None:
    with _finetune_jobs_lock:
        job = _finetune_jobs.get(job_id)
        return dict(job) if job is not None else None


def _ensure_gpt_weights(model: Any, finetune_id: str | None) -> None:
    """Swap the shared model's GPT decoder to the requested user's fine-tuned
    weights (or back to the pristine base weights when finetune_id is None).
    A no-op if the requested weights are already loaded. Serialized separately
    from _model_operation_lock (which guards conditioning/inference) since a
    state_dict swap is fast and this must not deadlock with that lock.
    """
    global _current_finetune_id
    with _gpt_swap_lock:
        if finetune_id == _current_finetune_id:
            return
        # strict=False: the checkpoint only has the trainable GPT decoder's own keys, not the
        # gpt_inference.* mirror init_gpt_for_inference() builds on top of it (same underlying
        # tensors, referenced not copied — see TTS.tts.layers.xtts.gpt_inference.GPT2InferenceModel
        # storing `self.transformer = gpt` by reference) nor gpt.wte, which gets aliased to
        # mel_embedding during inference prep and so is already updated via that key instead.
        if finetune_id is None:
            if _base_gpt_state is not None:
                model.gpt.load_state_dict(_base_gpt_state, strict=False)
            _current_finetune_id = None
            return
        path = _finetune_cache_path(finetune_id)
        if not path.is_file():
            raise HTTPException(
                status_code=404,
                detail="Fine-tuned voice not found — it may still be training, or training failed.",
            )
        device = next(model.parameters()).device
        state = torch.load(path, map_location=device, weights_only=True)
        model.gpt.load_state_dict(state, strict=False)
        _current_finetune_id = finetune_id


def _extract_gpt_state(checkpoint_path: Path) -> dict[str, torch.Tensor]:
    """GPTTrainer.state_dict() keys are prefixed `xtts.gpt.<...>` (GPTTrainer.xtts.gpt is the
    Xtts model's own GPT wrapper, which itself has a nested `.gpt` HF GPT2Model submodule plus
    siblings like conditioning_encoder/text_embedding/mel_embedding). Xtts.gpt.load_state_dict()
    expects keys relative to that wrapper, e.g. "gpt.h.0.ln_1.weight" — so strip only the anchored
    "xtts.gpt." prefix, not every "gpt." substring (a blanket replace also eats the inner HF
    submodule's own "gpt." token and produces keys the model rejects).
    """
    blob = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
    state = blob["model"] if isinstance(blob, dict) and "model" in blob else blob
    prefix = "xtts.gpt."
    gpt_state = {key[len(prefix):]: value for key, value in state.items() if key.startswith(prefix)}
    if not gpt_state:
        raise RuntimeError("No GPT weights found in fine-tuned checkpoint")
    return gpt_state


def _find_best_checkpoint(exp_path: Path) -> Path | None:
    best = exp_path / "best_model.pth"
    if best.is_file():
        return best
    candidates = sorted(exp_path.glob("checkpoint_*.pth"), key=lambda p: p.stat().st_mtime)
    return candidates[-1] if candidates else None


def _run_finetune_job(job_id: str, train_csv: str, eval_csv: str, job_dir: str) -> None:
    _set_job(job_id, status="running")
    exp_path: str | None = None
    try:
        # Imported lazily: pulls in the `trainer` package and downloads base
        # checkpoint files on first use, which we want to defer until a
        # fine-tune is actually requested.
        from finetune_trainer import train_gpt_in_process

        # Shared, persistent output root (NOT job_dir): training downloads
        # ~2GB of base XTTS/DVAE checkpoint files into output_path and skips
        # re-downloading if they're already there. Reusing one shared root
        # across jobs means only the first fine-tune ever pays that cost.
        # Each job still lands in its own timestamped subfolder (Trainer's own
        # naming), returned as exp_path below, which we delete individually.
        shared_root = FINETUNE_JOBS_ROOT / "_shared"

        exp_path = train_gpt_in_process(
            language=os.environ.get("TTS_LANGUAGE", "en"),
            num_epochs=FINETUNE_NUM_EPOCHS,
            batch_size=FINETUNE_BATCH_SIZE,
            grad_acumm=1,
            train_csv=train_csv,
            eval_csv=eval_csv,
            output_path=str(shared_root),
        )

        best_model_path = _find_best_checkpoint(Path(exp_path))
        if best_model_path is None:
            raise RuntimeError("Training finished but no checkpoint was produced")

        gpt_state = _extract_gpt_state(best_model_path)
        torch.save(gpt_state, _finetune_cache_path(job_id))
        _set_job(job_id, status="ready", finetune_id=job_id, error=None)
    except Exception as e:
        _set_job(job_id, status="failed", error=str(e))
    finally:
        with suppress(Exception):
            shutil.rmtree(job_dir, ignore_errors=True)
        if exp_path:
            with suppress(Exception):
                shutil.rmtree(exp_path, ignore_errors=True)


@app.post("/finetune/start")
async def finetune_start(
    speaker_wav: list[UploadFile] = File(...),
    texts: list[str] = Form(...),
):
    if not speaker_wav:
        raise HTTPException(status_code=400, detail="At least one clip is required")
    if len(speaker_wav) != len(texts):
        raise HTTPException(status_code=400, detail="texts must have one entry per speaker_wav clip")

    tts = get_tts()
    if not is_xtts(tts):
        raise HTTPException(status_code=422, detail="Fine-tuning requires XTTS model")

    job_id = uuid.uuid4().hex
    job_dir = FINETUNE_JOBS_ROOT / job_id
    wavs_dir = job_dir / "wavs"
    wavs_dir.mkdir(parents=True, exist_ok=True)

    tmp_paths: list[str] = []
    rows: list[tuple[str, str, str]] = []
    try:
        total_seconds = 0.0
        for i, (clip, text) in enumerate(zip(speaker_wav, texts)):
            _, path, _h = await _read_speaker_file(clip)
            tmp_paths.append(path)
            total_seconds += float(sf.info(path).duration)

            dest_name = f"clip_{i:04d}.wav"
            shutil.copyfile(path, wavs_dir / dest_name)
            clean_text = " ".join(text.strip().split()).replace("|", " ")
            rows.append((f"wavs/{dest_name}", clean_text, "user"))
    finally:
        for p in tmp_paths:
            _unlink_quiet(p)

    if total_seconds < FINETUNE_MIN_TOTAL_SECONDS:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(
            status_code=400,
            detail=(
                f"Need at least {FINETUNE_MIN_TOTAL_SECONDS:.0f}s of recorded audio to fine-tune "
                f"(got {total_seconds:.1f}s). Record a few more phrases and try again."
            ),
        )

    split = max(1, int(len(rows) * 0.85))
    train_rows, eval_rows = rows[:split], (rows[split:] or rows[-1:])
    train_csv = job_dir / "metadata_train.csv"
    eval_csv = job_dir / "metadata_eval.csv"
    for csv_path, subset in ((train_csv, train_rows), (eval_csv, eval_rows)):
        with open(csv_path, "w", encoding="utf-8") as f:
            f.write("audio_file|text|speaker_name\n")
            for audio_file, text, speaker in subset:
                f.write(f"{audio_file}|{text}|{speaker}\n")

    _set_job(
        job_id,
        status="queued",
        error=None,
        finetune_id=None,
        total_seconds=round(total_seconds, 1),
    )

    thread = threading.Thread(
        target=_run_finetune_job,
        args=(job_id, str(train_csv), str(eval_csv), str(job_dir)),
        daemon=True,
    )
    thread.start()

    return JSONResponse({"job_id": job_id, "status": "queued", "total_seconds": round(total_seconds, 1)})


@app.get("/finetune/status/{job_id}")
def finetune_status(job_id: str):
    job = _get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")
    return JSONResponse(job)


@app.post("/synthesize")
async def synthesize(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    finetune_id: str | None = Form(None),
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
            _ensure_gpt_weights(model, finetune_id)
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
                        detail="Provide enrollment_id or speaker_wav.",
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
                detail="Provide enrollment_id or speaker_wav.",
            )
        _, spk_path, spk_hash = await _read_speaker_file(speaker_wav)

    return gpt_lat, spk_emb, spk_path, spk_hash


@app.post("/synthesize/stream")
async def synthesize_stream(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    finetune_id: str | None = Form(None),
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
            _ensure_gpt_weights(tts.synthesizer.tts_model, finetune_id)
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
