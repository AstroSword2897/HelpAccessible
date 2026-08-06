# Voice enrollment & TTS on the communication board

This document describes **usable voice cloning** in AuXel: caregiver enrollment, Server TTS on the tablet, and fallbacks when the ML service is down.

## Layered pronunciation (exceptions + G2P)

Do **not** grow a giant hard-coded dictionary. Pipeline:

```text
Text → normalize → DB exceptions (seed + caregiver) → G2P fallback → XTTS / browser
```

| Layer | What |
|-------|------|
| Seed exceptions | Small medical/AAC list in Postgres (`source=seed`) |
| Caregiver fixes | Only failures — tablet **Yes / Fix** or Configuration panel |
| G2P | `espeak-ng` IPA when installed, else English orthography heuristics for long words |

APIs: `POST /api/voice/prepare-speakable`, `GET/POST/DELETE /api/voice/pronunciation-overrides`. Migration: `migrations/030_pronunciation_overrides.sql`.

## Product flow (checklist)

1. Start the voice service: `./scripts/start-voice-service.sh` (Python 3.11 + Coqui XTTS).
2. Set `VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080` in `.env` and restart the Node app.
3. Configuration → enable **caregiver consent**.
4. Run the **voice enrollment wizard** (multi-clip). Enrollment auto-sets **ttsMode = server** and persists `enrollmentId`.
5. Open the child tablet → tap a board tile or **Speak**. Audio uses the cloned voice when the service is up.
6. Stop the voice service → tablet toasts once and falls back to **browser** Web Speech.
7. **Remove enrollment** → clears `enrollmentId`, sets mode to browser; cloning stops for the app.

## System diagram

```text
Caregiver
    │
    ▼
Voice Enrollment
    │
    ▼
Store sample + enrollmentId (embeddings on GPU host)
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
    ├── Load enrollmentId or speaker_wav
    ├── Log telemetry
    ▼
Python XTTS service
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

## Embedding cache

Multi-clip **`POST /enroll`** averages speaker latents once and stores them under `enrollment_id`. Later synthesis sends `enrollment_id` instead of re-encoding WAV every request. Clearing enrollment in the app removes the id from the profile; GPU-host cache files may remain until manually cleared.

## Failure matrix

| Condition | Result |
|-----------|--------|
| `VOICE_TTS_SERVICE_URL` unset | 503 from proxy; tablet falls back to browser |
| Python down / timeout | 502; tablet toast + browser fallback |
| No sample and no enrollmentId | 400 |
| Enrollment id missing on GPU host | 404 — re-enroll |
| Stream decode failure | Client falls back to buffered `/speak`, then browser |

## Data lifecycle

| Topic | Behavior |
|-------|----------|
| Storage | Legacy key `voice-samples/{childId}.{ext}` remains authoritative during migration; the voice-owned copy is `voice/voice-samples/{childId}.{ext}` |
| Delete | Configuration “Remove enrollment” deletes sample + clears `enrollmentId` |
| Consent | Required before upload/enroll/speak; revoking consent blocks new synthesis |
| Encryption at rest | Depends on object-store / disk configuration (not app-layer encrypted today) |

### Voice schema migration runbook

The migration is intentionally reversible. Do not switch reads or remove public
tables as part of this rollout.

1. Deploy with `VOICE_SCHEMA_DUAL_WRITE` and `VOICE_OBJECT_DUAL_WRITE` unset.
2. Apply `migrations/035_service_schemas_and_roles.sql`, then
   `migrations/040_voice_schema_dual_write.sql` as the database owner.
3. Enable `VOICE_SCHEMA_DUAL_WRITE=true`, restart the Node service, and reapply
   migration 040 for the final database delta.
4. Enable `VOICE_OBJECT_DUAL_WRITE=true` and restart the Node service.
5. Run `npm run backfill:voice-sample-objects` once, then use the read-only
   `npm run check:voice-object-consistency` for subsequent checks.
6. Run `npm run check:voice-dual-write-consistency` and confirm the Grafana
   migration panels show zero failures.
7. Keep both flags enabled for at least seven days. Require zero database
   divergence, missing objects, dual-write failures, and fallback reads for 48
   continuous hours before proposing read cutover.

Rollback is immediate: unset both flags and restart the Node service. Public
tables and legacy object keys remain the read source, so shadow data should be
kept for investigation rather than deleted.

### voice-api cutover runbook

Separate from the schema migration above: this flips which *process* serves
voice traffic (monolith in-process code vs. the standalone `voice-api`
service), not which schema is authoritative. `voice-api` always reads/writes
the `voice` schema directly and only the `voice` schema — it does not
participate in the public/voice dual-write.

1. Apply `migrations/041_voice_api_service_role.sql`, then set a password on
   `auxel_voice_service` out of band (never commit it) and build
   `VOICE_API_DATABASE_URL` from those credentials.
2. Run `npm run sync-voice-schema-sequences` against the target database once,
   after any dual-write soak has been running. Required: dual-write mirrors
   public-table row ids into the shadow tables directly, which does not
   advance the shadow tables' own sequences, so `voice-api`'s first
   independent insert can otherwise collide with an id already in use.
3. Deploy `voice-api` (`docker compose --profile voice-api up -d --build
   voice-api`) with `VOICE_API_DATABASE_URL` set to the `auxel_voice_service`
   connection string and `VOICE_API_TOKEN` set to a secret-manager-generated
   value. Confirm `GET /health` responds before continuing.
4. On the monolith, set `VOICE_API_URL` and a matching `VOICE_API_TOKEN`, but
   leave `VOICE_API_ENABLED` unset.
5. Enable `VOICE_API_ENABLED=true` on the monolith and restart. Every voice
   call site (TTS proxy, sample storage, telemetry, pronunciation overrides)
   now goes through `voice-api` instead of running in-process.
6. Watch the Grafana "AuXel Voice Service" dashboard for at least one week:
   TTS latency panels (already existed), and the fallback-to-browser-speech
   rate and enrollment error rate panels added alongside this runbook.
   `VoiceFallbackToBrowserSpeechRateHigh` and `VoiceEnrollmentErrorRateHigh`
   page at a sustained 15% rate.
7. Rollback is immediate: unset `VOICE_API_ENABLED` and restart the monolith.
   Every gated function returns to its exact prior in-process behavior; no
   data migration is needed to undo, since reads never moved off the
   monolith's own storage for callers with the flag off.

## Performance (illustrative)

| Hardware | Typical latency |
|----------|-----------------|
| GPU (consumer RTX / cloud GPU) | ~1–3 s for a short phrase |
| CPU only | ~10–40 s — smoke tests only |

Exact times depend on text length and cold-start model load.

## Files to know

| Area | Location |
|------|----------|
| Schema | `shared/schema.ts` |
| Normalization (keeps enrollmentId) | `shared/communicationBoard.ts` |
| Samples | `server/voiceSamples.ts` |
| Proxy + health probe | `server/voiceTtsProxy.ts` |
| Routes | `server/routes.ts` |
| Client TTS | `client/src/lib/voiceTts.ts`, `prepareSpeakableText.ts` |
| Tablet | `client/src/pages/child/ChildTablet.tsx` |
| Caregiver UI | `client/src/pages/dashboard/Configuration.tsx` |
| Python service | `voice-service/main.py` |
| Start script | `scripts/start-voice-service.sh` |

## Related

- [VOICE_COQUI_STACK.md](./VOICE_COQUI_STACK.md) — Coqui stack details
- [VOICE_ELITE.md](./VOICE_ELITE.md) — streaming, prosody, worker queue notes
- [voice-service/README.md](../voice-service/README.md) — install
