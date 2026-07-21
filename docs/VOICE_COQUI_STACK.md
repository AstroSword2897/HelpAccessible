# Practical near–industry voice cloning (Coqui XTTS v2)

Open-source stack that reaches roughly **85–90% of commercial voice quality** without training a model from scratch, wired into AuXel.

## Architecture

```text
AuXel (Node + React)
       │  POST /api/voice/speak[/stream]  (session cookie)
       ▼
voiceTtsProxy.ts  ──multipart──►  Python FastAPI  (voice-service/)
       │                              │
       │                              ▼
       │                         Coqui TTS / XTTS v2
       │                              │
       ◄──── audio/wav or AUX1 ◄──────┘
```

The Node proxy exists so the browser never reaches Python: auth, consent, ownership, validation, logging, and sample loading stay in Express. Python only runs inference.

## Stack

| Component | Role |
|-----------|------|
| **Coqui TTS** | Loads pretrained models |
| **XTTS v2** | Voice cloning from `speaker_wav` or cached enrollment latents |
| **FastAPI** | `/enroll`, `/synthesize`, `/synthesize/stream`, `/health` |
| **AuXel Node** | Session, consent, ownership → proxy |

## Quick start

```bash
# 1. Voice microservice (Python 3.11)
./scripts/start-voice-service.sh

# 2. Node app .env
VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080

# 3. npm run dev → Configuration → consent → enroll wizard
#    (auto-enables Server TTS) → tablet Speak
```

### Apple Silicon (M3 Pro)

CUDA does not run on Mac. With `VOICE_DEVICE=auto` (default), the service uses **PyTorch MPS (Metal)**.

```bash
./scripts/start-voice-service.sh
curl -s http://127.0.0.1:8080/health
# expect: "device":"mps","mps":true,"cuda":false
```

Or manually:

```bash
cd voice-service && source ../.venv-voice/bin/activate  # or your venv
uvicorn main:app --host 127.0.0.1 --port 8080
```

## Enrollment optimization

```text
Enroll once → average latents → store enrollment_id
Each Speak → send enrollment_id (skip re-encoding WAV)
```

Without enrollment, synthesis uploads `speaker_wav` from object storage each time (slower).

## Streaming

- **Full WAV** (`/synthesize`): wait for entire phrase, then play.
- **Stream** (`/synthesize/stream`): AUX1 + length-prefixed sentence WAVs so playback can start earlier. Client tries stream first, then buffered. See [VOICE_ELITE.md](./VOICE_ELITE.md).

## Latency expectations (illustrative)

| Hardware | Short phrase |
|----------|--------------|
| GPU | ~1–3 s |
| CPU | ~10–40 s |

## Recording tips

| Topic | Guidance |
|-------|----------|
| Duration | ~30–60 s total across wizard clips |
| Environment | Quiet room; trim silence when possible |
| Hardware | GPU for usable tablet latency |

## Security

Speak/enroll paths require session + child ownership + caregiver consent. Details and failure matrix: [VOICE.md](./VOICE.md).

## Related

- [VOICE.md](./VOICE.md) — product checklist, gates, data lifecycle
- [voice-service/README.md](../voice-service/README.md)
- [test/load/README.md](../test/load/README.md)
