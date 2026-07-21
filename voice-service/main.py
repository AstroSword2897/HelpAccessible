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
import struct
import tempfile
from contextlib import suppress
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
import torch
import torchaudio
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response, StreamingResponse

app = FastAPI(title="AuXel Voice TTS", version="0.2.1")

STREAM_MAGIC = b"AUX1"
MAX_STREAM_SENTENCES = 24

_tts = None
_device_name: str = "cpu"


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


def _patch_xtts_audio_loader() -> None:
    """Newer torchaudio routes load() through TorchCodec; patch Coqui to use soundfile instead."""
    import TTS.tts.models.xtts as xtts_mod

    xtts_mod.load_audio = _load_audio_soundfile  # type: ignore[assignment]


def _ensure_wav_path(src_path: str, suffix: str) -> str:
    """Return a WAV path Coqui can load via soundfile. Converts when needed if librosa can decode."""
    if suffix.lower() == ".wav":
        return src_path
    try:
        import librosa

        y, sr = librosa.load(src_path, sr=22050, mono=True)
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
    if _tts is None:
        try:
            # PyTorch 2.6+ defaults torch.load(weights_only=True), which breaks Coqui XTTS checkpoints.
            _orig_load = torch.load

            def _load_compat(*args, **kwargs):
                kwargs.setdefault("weights_only", False)
                return _orig_load(*args, **kwargs)

            torch.load = _load_compat  # type: ignore[assignment]

            from TTS.api import TTS

            _patch_xtts_audio_loader()

            # Helpful on Apple Silicon when an op lacks an MPS kernel.
            os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

            model = os.environ.get(
                "XTTS_MODEL",
                "tts_models/multilingual/multi-dataset/xtts_v2",
            )
            device = resolve_device()
            _device_name = device
            # Load on CPU first; Coqui `gpu=True` only moves to CUDA.
            _tts = TTS(model_name=model, progress_bar=False, gpu=False)
            if device != "cpu":
                _tts.to(device)
        except Exception as e:
            raise HTTPException(
                status_code=503,
                detail=(
                    f"TTS engine not available: {e!s}. "
                    "Install torch/torchaudio for your platform and pip install TTS. "
                    "On Apple Silicon use the default VOICE_DEVICE=auto (MPS)."
                ),
            ) from e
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
            return gpt, spk
        except Exception:
            pass

    gpt, spk = model.get_conditioning_latents(audio_path=wav_path)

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
        return None, None
    try:
        try:
            blob = torch.load(path, map_location=device, weights_only=True)
        except TypeError:
            blob = torch.load(path, map_location=device)
        return blob["gpt"].to(device), blob["spk"].to(device)
    except Exception:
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
):
    model = tts.synthesizer.tts_model
    if gpt_lat is None or spk_emb is None:
        if spk_path is None or speaker_hash is None:
            raise ValueError("Either (spk_path, speaker_hash) or (gpt_lat, spk_emb) must be provided")
        gpt_lat, spk_emb = _load_or_compute_latents(tts, model, spk_path, speaker_hash)

    if not stream_sentences:
        out = model.inference(
            text.strip(),
            lang,
            gpt_lat,
            spk_emb,
            enable_text_splitting=True,
            **infer_kw,
        )
        return _wav_bytes_from_numpy(tts, out["wav"])

    sens = tts.synthesizer.split_into_sentences(text)
    sens = [s.strip() for s in sens if s.strip()][:MAX_STREAM_SENTENCES]
    if not sens:
        sens = [text.strip() or "."]

    def gen():
        yield STREAM_MAGIC
        for sen in sens:
            out = model.inference(
                sen,
                lang,
                gpt_lat,
                spk_emb,
                enable_text_splitting=False,
                **infer_kw,
            )
            chunk = _wav_bytes_from_numpy(tts, out["wav"])
            yield struct.pack(">I", len(chunk))
            yield chunk

    return gen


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
        "version": "0.2.1",
        "device": device,
        "cuda": device == "cuda",
        "mps": device == "mps",
        "model_loaded": _tts is not None,
        "active_device": _device_name if _tts is not None else None,
    }


@app.post("/warmup")
def warmup():
    """Load XTTS into memory (cold start can take tens of seconds on first call)."""
    try:
        tts = get_tts()
        return {
            "ok": True,
            "model_loaded": tts is not None,
            "device": _device_name,
        }
    except Exception as e:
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
    all_gpt: list = []
    all_spk: list = []
    tmp_paths: list[str] = []

    try:
        try:
            for clip in speaker_wav:
                _, path, h = await _read_speaker_file(clip)
                tmp_paths.append(path)
                clip_hashes.append(h)
                gpt, spk = model.get_conditioning_latents(audio_path=path)
                all_gpt.append(gpt.to(device))
                all_spk.append(spk.to(device))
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

    gpt_avg = torch.stack(all_gpt).mean(dim=0)
    spk_avg = torch.stack(all_spk).mean(dim=0)

    combined = "".join(sorted(clip_hashes))
    enrollment_id = hashlib.sha256(combined.encode()).hexdigest()

    path = _enrollment_cache_path(enrollment_id)
    torch.save({"gpt": gpt_avg.cpu(), "spk": spk_avg.cpu()}, path)

    return JSONResponse({"enrollment_id": enrollment_id})


@app.post("/synthesize")
async def synthesize(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    speed: float | None = Form(None),
    temperature: float | None = Form(None),
    length_penalty: float | None = Form(None),
    repetition_penalty: float | None = Form(None),
    top_k: int | None = Form(None),
    top_p: float | None = Form(None),
    emotion: str | None = Form(None),
):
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
    spk_path: str | None = None

    try:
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
            return Response(content=wav_bytes, media_type="audio/wav")

        # Non-XTTS models
        if speaker_wav is None:
            raise HTTPException(status_code=400, detail="speaker_wav required for non-XTTS models")
        _, spk_path, _ = await _read_speaker_file(speaker_wav)
        out_fd, out_path = tempfile.mkstemp(suffix=".wav")
        os.close(out_fd)
        try:
            tts.tts_to_file(
                text=text,
                speaker_wav=spk_path,
                language=lang,
                file_path=out_path,
            )
            with open(out_path, "rb") as f:
                wav_bytes = f.read()
        finally:
            _unlink_quiet(out_path)
        return Response(content=wav_bytes, media_type="audio/wav")
    finally:
        if spk_path:
            _unlink_quiet(spk_path)


@app.post("/synthesize/stream")
async def synthesize_stream(
    text: str = Form(..., min_length=1, max_length=500),
    speaker_wav: UploadFile | None = File(None),
    enrollment_id: str | None = Form(None),
    speed: float | None = Form(None),
    temperature: float | None = Form(None),
    length_penalty: float | None = Form(None),
    repetition_penalty: float | None = Form(None),
    top_k: int | None = Form(None),
    top_p: float | None = Form(None),
    emotion: str | None = Form(None),
):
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
    spk_path: str | None = None

    if not is_xtts(tts):
        if speaker_wav is None:
            raise HTTPException(status_code=400, detail="speaker_wav required for non-XTTS models")
        _, spk_path, _ = await _read_speaker_file(speaker_wav)
        out_fd, out_path = tempfile.mkstemp(suffix=".wav")
        os.close(out_fd)
        try:
            tts.tts_to_file(text=text, speaker_wav=spk_path, language=lang, file_path=out_path)
            with open(out_path, "rb") as f:
                body = f.read()

            def single_wav():
                yield STREAM_MAGIC
                yield struct.pack(">I", len(body))
                yield body

            return StreamingResponse(single_wav(), media_type="application/octet-stream")
        finally:
            _unlink_quiet(out_path)
            _unlink_quiet(spk_path)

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
                detail="Provide enrollment_id or speaker_wav.",
            )
        _, spk_path, spk_hash = await _read_speaker_file(speaker_wav)

    try:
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
        )
        return StreamingResponse(chunk_gen(), media_type="application/octet-stream")
    finally:
        if spk_path:
            _unlink_quiet(spk_path)


