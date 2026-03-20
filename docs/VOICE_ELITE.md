# Elite voice stack upgrades (AuXel)

This doc describes **implemented** and **recommended** upgrades over the baseline Coqui proxy: streaming, prosody, embedding cache, and how to add a **GPU worker queue**.

## 1. Streaming (`/synthesize/stream`)

**Implemented**

- Python: `POST /synthesize/stream` returns **`application/octet-stream`** with:
  - 4-byte magic **`AUX1`**
  - Repeated: **`uint32` big-endian length** + **WAV bytes** (one mini-WAV per sentence for XTTS).
- Node: `POST /api/voice/speak/stream` pipes the upstream body to the client (`X-AuXel-Tts-Stream: auxel-v1`).
- Client: `speakServerTts()` tries the stream first, then falls back to `POST /api/voice/speak` if the stream is missing or malformed.

**Why**

- XTTS still **generates per sentence** on the GPU, but **time-to-first-audio** improves because the tablet can **decode and schedule** sentence 1 while later sentences are still generating.
- True token-level streaming would require model-native streaming APIs (Coqui exposes related hooks for XTTS; this repo uses **sentence framing** for browser-friendly WAV decoding).

## 2. Prosody / emotion (inference kwargs)

**Implemented (JSON → multipart → XTTS `inference`)**

| Field (JSON)        | Maps to (form / XTTS)   |
|---------------------|-------------------------|
| `speed`             | `speed` (length scale)  |
| `temperature`       | `temperature`           |
| `lengthPenalty`     | `length_penalty`        |
| `repetitionPenalty` | `repetition_penalty`    |
| `topK`              | `top_k`                 |
| `topP`              | `top_p`                 |
| `emotion`           | If `temperature` omitted: `happy` / `serious` / `neutral` → default temperature presets in Python |

Same body schema as **`api.voiceSpeak`** / **`api.voiceSpeakStream`** (`shared/routes.ts` → `voiceSpeakBodySchema`).

**Future**

- Reference **emotion clip** (`emotion_wav`) for style transfer — not wired yet; would extend multipart and Python.

## 3. Voice embedding cache

**Implemented**

- After the first synthesis for a given **SHA-256 of the uploaded speaker bytes**, latents are saved under **`VOICE_EMBED_CACHE_DIR`** (default `cache/embeddings/xx/<hash>.pt`).
- Disable with **`VOICE_EMBED_CACHE=0`**.
- Reduces repeated **speaker encoder / conditioning** work for the same enrollment clip.

## 4. GPU worker queue (Redis)

**Not implemented in-repo** (ops pattern only).

Recommended layout:

```text
Node POST /api/voice/speak
   → enqueue { jobId, text, speakerBlobRef, prosody }
Redis list / stream
   → GPU workers run Coqui inference
   → result in object storage or Redis + poll/WebSocket to client
```

Benefits: horizontal scale, **N GPUs**, back-pressure, retries. The current design (FastAPI **direct inference**) is fine for **single-GPU** or low concurrency.

## 5. Client playback

Streaming playback uses **Web Audio** (`AudioContext.decodeAudioData` per sentence chunk) and schedules sources back-to-back. Requires a **user gesture** (tablet **Speak** tap satisfies this in most browsers).

## Related

- **[VOICE_COQUI_STACK.md](./VOICE_COQUI_STACK.md)** — baseline architecture  
- **[voice-service/README.md](../voice-service/README.md)** — runbook & env vars  
- **`server/voiceTtsProxy.ts`**, **`voice-service/main.py`**
