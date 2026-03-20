# Voice enrollment & TTS on the communication board

This document maps **research-grade voice cloning** (codec + transformer + GPU inference) to **what AuXel implements today** and how to extend it.

## What the product does today

| Capability | Status |
|------------|--------|
| Per-intent **spoken phrase** overrides (for the tablet **Speak** button) | ✅ Saved in `communicationBoard.voice.speakPhraseByIntent` |
| **TTS mode**: off / **browser** (Web Speech API) / **server** (placeholder) | ✅ |
| **Caregiver consent** timestamp | ✅ `caregiverConsentAt` |
| **Reference audio upload** (`POST /api/communication/voice-sample`) | ✅ Stored on disk (with Postgres) or in memory (dev) |
| **Playback URL** for enrollment audio | ✅ `GET /api/communication/voice-sample` (session + ownership) |
| **Neural voice cloning** (server TTS) | ✅ When **`VOICE_TTS_SERVICE_URL`** is set, `POST /api/voice/speak` proxies to a **Coqui XTTS** (or compatible) service — see **[VOICE_COQUI_STACK.md](./VOICE_COQUI_STACK.md)** and **[voice-service/README.md](../voice-service/README.md)** |

Browser mode does **not** use the uploaded sample; it uses the device’s built-in voices. **Server** mode sends the enrolled sample + text to your **voice microservice** and plays returned audio.

## Target architecture (industry pattern)

The walkthrough you may have seen looks like this:

```text
text → normalize / phonemes → text tokens
user recording → codec encoder → voice / prompt tokens
text tokens + voice tokens → transformer → audio tokens → codec decoder → waveform
```

Training that stack from scratch requires large datasets, GPUs, and months of work. Production teams usually:

1. Use a **pretrained** codec (e.g. EnCodec) and **pretrained** or **fine-tuned** speech model.
2. Run inference in a **separate service** (Python + PyTorch / ONNX + GPU).
3. Expose **`POST /generate`** (or gRPC) from that service.
4. Keep the **web app** thin: send `text` + `voice_id`, stream audio back.

## How neural TTS is wired (implemented)

1. Reference audio stays on the profile (`communicationBoard.voice` + `voiceSamples` storage).
2. **`VOICE_TTS_SERVICE_URL`** points at the Python service (default contract: **`POST /synthesize`**).
3. **`server/voiceTtsProxy.ts`** forwards `text` + `speaker_wav` (from stored sample).
4. **`client/src/lib/voiceTts.ts`** calls **`POST /api/voice/speak`** and plays the returned audio when TTS mode is **server**.
5. **Security**: session auth, caregiver consent gate, rate limits — see [SECURITY.md](./SECURITY.md).

**Coqui XTTS v2** quick path: [VOICE_COQUI_STACK.md](./VOICE_COQUI_STACK.md).

## Files to know

| Area | Location |
|------|----------|
| Schema types | `shared/schema.ts` — `CommunicationBoardVoiceSettings`, `VoiceCloneTtsMode` |
| Normalization | `shared/communicationBoard.ts` — `normalizeCommunicationBoard`, `resolvedSpeakPhrase` |
| Sample storage | `server/voiceSamples.ts` |
| HTTP routes | `server/routes.ts` — `api.communicationVoice.*`, `api.voiceSpeak`, `api.voiceSpeakStream` |
| TTS proxy | `server/voiceTtsProxy.ts` |
| Tablet UI | `client/src/pages/child/ChildTablet.tsx` — Speak button |
| Browser TTS | `client/src/lib/voiceTts.ts` |
| Caregiver UI | `client/src/pages/dashboard/Configuration.tsx` |

## Load testing

HTTP-level stress for TTS or session APIs is documented in [test/load/README.md](../test/load/README.md) (k6).

---

*Last aligned with in-app voice settings: communication board voice block + optional neural service.*
