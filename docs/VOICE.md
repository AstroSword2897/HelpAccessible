# Voice enrollment & TTS on the communication board

This document describes voice cloning in AuXel: caregiver enrollment, server-side TTS on the tablet, and the browser-speech fallback used when the worker is unavailable. Qwen3-TTS is the recommended worker; Coqui XTTS remains a rollback path.

## Layered pronunciation (exceptions + G2P)

Do **not** grow a giant hard-coded dictionary. Pipeline:

```text
Text → normalize → DB exceptions (seed + caregiver) → G2P fallback → Qwen3-TTS / browser
```

| Layer | What |
|-------|------|
| Seed exceptions | Small medical/AAC list in Postgres (`source=seed`) |
| Caregiver fixes | Only failures — tablet **Yes / Fix** or Configuration panel |
| G2P | `espeak-ng` IPA when installed, else English orthography heuristics for long words |

APIs: `POST /api/voice/prepare-speakable`, `GET/POST/DELETE /api/voice/pronunciation-overrides`. Migration: `migrations/030_pronunciation_overrides.sql`.

## Product flow (checklist)

1. Run `npm run dev`, which starts the Qwen3-TTS worker when local auto-start is enabled. To manage it separately, run `./scripts/start-qwen-voice-service.sh`.
2. Set `VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080` in `.env` and restart the Node app.
3. Configuration → enable **caregiver consent**.
4. Run the **voice enrollment wizard** (multi-clip). Enrollment auto-sets **ttsMode = server**; the server stores the enrollment id in `voice_enrollments` (server-only: never in the board or any response; VERIFY-2).
5. Open the child tablet → tap a board tile or **Speak**. Audio uses the cloned voice when the service is up.
6. Stop the voice service → tablet toasts once and falls back to **browser** Web Speech.
7. **Remove enrollment** → deletes the stored enrollment id, sets mode to browser; cloning stops for the app.

## System diagram

```text
Caregiver
    │
    ▼
Voice Enrollment
    │
    ▼
Store sample + server-only enrollment id (embeddings on GPU host)
    │
──────────────────────────────────────
Child selects phrase
    │
    ▼
React (Tablet UI)
    │
    ▼
Express API
    │
    ├── Authenticate session
    ├── Verify caregiver consent
    ├── Assert owns child
    ├── Validate text / prosody
    ├── Exchange the stored enrollment id for a short-lived sample handle
    ├── Log telemetry
    ▼
Python Qwen3-TTS service
    │
    ▼
WAV or AUX1 sentence stream
    │
    ▼
Browser playback
```

## Why the Node proxy exists

The browser never talks to Python. Express centralizes authentication, ownership, consent, request validation, sample loading, telemetry, and hides `VOICE_TTS_SERVICE_URL`. The Python process is dedicated to ML inference.

## Security gates (every speak / enroll / sample route)

| Check | Behavior |
|-------|----------|
| Session auth | `requireAuth` — 401 if missing |
| Child ownership | `assertOwnsChild` — cannot use another account’s enrollment |
| Caregiver consent | `caregiverConsentAt` required — 403 + `consent_blocked` telemetry |
| Input validation | Zod (text ≤ 500, clip size limits) |
| Rate limiting | Shared API rate limiter (`server/security/rateLimit.ts`) |

## TTS modes

| Mode | Tablet behavior |
|------|-----------------|
| `server` | Stream → buffered speak → browser fallback if service fails |
| `browser` | Web Speech API only |
| `off` | Treated as browser on the tablet (AAC must still speak) |

Enrollment sets `server` automatically. Hard words are rewritten by `prepareSpeakableText` before both browser and server synthesis (display text unchanged).

## Streaming vs full WAV

| Path | Use |
|------|-----|
| `POST /api/voice/speak/stream` | AUX1 framed sentence WAVs — playback can start before the full phrase finishes |
| `POST /api/voice/speak` | Single `audio/wav` — used if stream is unavailable |

## Enrollment cache

Multi-clip **`POST /enroll`** validates each prompted recording and its exact transcript, then stores a bounded reference WAV and matching reference text under an `enrollment_id` (a SHA-256 hex digest). Qwen uses that aligned reference for in-context voice cloning. The Node server keeps the id in `voice_enrollments`; clients never see or send it (VERIFY-2).

For each speak request the proxy calls **`POST /enrollments/handle`** with the id and gets a single-use handle (60 s TTL), then sends `enrollment_handle` to `/synthesize` instead of re-encoding WAV. The handle is consumed on first use; synthesis no longer accepts `enrollment_id`. If the voice service doesn't know the id (404), the server discards it, sets `enrollmentStatus: "none"` so the caregiver re-enrolls, and that request falls back to the reference sample.

Every voice-service route except `/health` and `/metrics` requires `X-Auxel-Service-Token` (`VOICE_SERVICE_TOKEN`). Clearing enrollment in the app deletes the stored id; GPU-host cache files may remain until manually cleared.

## Failure matrix

| Condition | Result |
|-----------|--------|
| `VOICE_TTS_SERVICE_URL` unset | 503 from proxy; tablet falls back to browser |
| Python down / timeout | 502; tablet toast + browser fallback |
| No sample and no stored enrollment | 400 |
| Enrollment id unknown on GPU host | Handle 404 → id discarded, `enrollmentStatus: none`, request falls back to the sample — re-enroll |
| Stream decode failure | Client falls back to buffered `/speak`, then browser |

## Data lifecycle

| Topic | Behavior |
|-------|----------|
| Storage | Object store key `voice-samples/{childId}.{ext}` (local `uploads/object-store/` if no bucket) |
| Delete | Configuration “Remove enrollment” deletes sample + the stored enrollment id |
| Consent | Required before upload/enroll/speak; revoking consent blocks new synthesis |
| Encryption at rest | Depends on object-store and worker-disk configuration; AuXel does not add application-layer encryption today |

## Performance expectations

| Hardware | Expectation |
|----------|-----------------|
| Apple Silicon MLX or supported CUDA GPU | Intended interactive runtime; measure on the deployed model and hardware |
| CPU only | Functional fallback, but often too slow for interactive use |

Latency depends on the backend, checkpoint, text length, reference audio, and whether the model is already loaded. Use the voice Grafana dashboard rather than treating a development-machine result as a production target.

## Files to know

| Area | Location |
|------|----------|
| Schema | `shared/schema.ts` |
| Normalization (drops any client `enrollmentId`) | `shared/communicationBoard.ts` |
| Enrollment id storage (server-only) | `server/storage/{db,memory}/voiceEnrollments.ts`, `migrations/073_voice_enrollments.sql` |
| Samples | `server/voiceSamples.ts` |
| Proxy + health probe | `server/voiceTtsProxy.ts` |
| Routes | `server/routes.ts` |
| Client TTS | `client/src/lib/voiceTts.ts`, `prepareSpeakableText.ts` |
| Tablet | `client/src/pages/child/ChildTablet.tsx` |
| Caregiver UI | `client/src/pages/dashboard/Configuration.tsx` |
| Recommended Python service | `voice-service/qwen_main.py` |
| Qwen start script | `scripts/start-qwen-voice-service.sh` |
| Legacy rollback worker | `voice-service/main.py`, `scripts/start-voice-service.sh` |

## Related

- [VOICE_COQUI_STACK.md](./VOICE_COQUI_STACK.md) — legacy Coqui rollback details
- [VOICE_ELITE.md](./VOICE_ELITE.md) — streaming, prosody, worker queue notes
- [voice-service/README.md](../voice-service/README.md) — install
