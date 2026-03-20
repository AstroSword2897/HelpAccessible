# Practical near–industry voice cloning (Coqui XTTS v2)

This document describes the **open-source stack** that reaches roughly **85–90% of commercial voice quality** without training a model from scratch, and how it connects to AuXel.

## Architecture

```text
AuXel (Node + React)
       │  POST /api/voice/speak  (session cookie)
       ▼
voiceTtsProxy.ts  ──multipart──►  Python FastAPI  (this repo: voice-service/)
       │                              │
       │                              ▼
       │                         Coqui TTS / XTTS v2
       │                              │
       ◄──── audio/wav ◄──────────────┘
```

You **do not** embed PyTorch inside the Express app. The **voice microservice** runs separately (GPU host).

## Stack (what each piece does)

| Component | Role |
|-----------|------|
| **Coqui TTS** | Framework loading pretrained models |
| **XTTS v2** | Multilingual **voice cloning** from a short `speaker_wav` |
| **Built-in vocoder** | XTTS outputs waveform (HiFi-GAN–class quality is bundled in the model pipeline) |
| **FastAPI** | HTTP API: `POST /synthesize` |
| **AuXel Node** | Auth, consent checks, loads stored sample, proxies to `VOICE_TTS_SERVICE_URL` |

> *HiFi-GAN* as a **standalone** vocoder is common in research stacks; with XTTS you typically use the **packaged inference path** from Coqui (`tts_to_file`), not a separate HiFi-GAN repo unless you customize.

## AuXel wiring (already implemented)

1. Caregiver enables **consent**, uploads a **reference clip** (Configuration).
2. Tablet **TTS mode** = **Server**; child taps **Speak**.
3. Browser calls **`POST /api/voice/speak`** with `{ text }`.
4. **`server/voiceTtsProxy.ts`** loads the child’s sample and **`POST /synthesize`** to the Python service with `text` + `speaker_wav`.
5. Returned **audio** plays in the browser.

Configure the main server:

```bash
export VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080
```

## Running the Python service

See **[voice-service/README.md](../voice-service/README.md)**.

```bash
cd voice-service && source .venv/bin/activate
uvicorn main:app --host 0.0.0.0 --port 8080
```

## Recording & quality tips (from common practice)

| Topic | Guidance |
|-------|----------|
| **Duration** | ~30–60 s minimum; 5–10 min with varied emotion/speed helps quality |
| **Cleanup** | Trim silence, normalize loudness (librosa / soundfile) before keeping a “golden” file |
| **Phoneme coverage** | Prompts with diverse phonemes (e.g. pangrams) improve cloning |
| **Hardware** | Inference: consumer **RTX** / **A100** class GPUs for usable latency; CPU is for smoke tests |

## Streaming & scale

AuXel adds **`POST /synthesize/stream`** (AUX1-framed sentence WAVs) and **`POST /api/voice/speak/stream`** — see **[VOICE_ELITE.md](./VOICE_ELITE.md)** for prosody fields, embedding cache, and Redis worker guidance.

For **very low** end-to-end latency (&lt;150 ms), you typically need model-native streaming and custom stacks; sentence-level streaming + GPU still moves perceived latency much closer to “instant” than a single blocking WAV.

## Security

Consent, ownership, and abuse controls are required for voice cloning — see **[SECURITY.md](./SECURITY.md)** and in-app **caregiver consent** fields.

## Related docs

- **[VOICE.md](./VOICE.md)** — what AuXel stores in `communicationBoard.voice` and browser vs server modes
- **[test/load/README.md](../test/load/README.md)** — load-testing HTTP endpoints

---

*Aligned with Coqui TTS XTTS v2 as commonly used in 2024–2025 OSS deployments; upgrade model IDs when newer checkpoints ship.*
