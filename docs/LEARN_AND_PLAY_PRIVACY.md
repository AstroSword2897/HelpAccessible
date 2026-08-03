# Learn & Play — Privacy & data boundaries

Placeholder for retention/consent policy. Product rule: **game progress = clinical progress**, but learner UIs must not expose raw clinical indices.

## Persistence (current)

HTTP responses include `storageBackend: "memory"`. Trials and mismatch audits are **in-process only** until a DB migration lands (`server/storage/db/learnAndPlay.ts`). Do not treat memory data as durable or multi-instance safe.

## Learner API allowlist

| Endpoint | Returns |
|----------|---------|
| `GET /api/learn-and-play/projection` | `GameStateProjection[]` + high-water ranks only |
| `POST /api/learn-and-play/trials` | Accept/dedupe ack |

Learner clients must **never** call `GET /api/learn-and-play/telemetry` (403 for learner role).

## Role-gated clinical data

| Data | Learner | Caregiver | Therapist |
|------|---------|-----------|-----------|
| Rank / stars / help energy | Yes (projection) | Yes | Yes |
| Raw LPI / SDI / DCS / CI / CS / GR | No | Yes | Yes |
| Mismatch override audit + reason | No | Yes | Yes |

## Consent

- AI next-target suggestions: opt-in via `auxel_lap_ai_consent_v1:{userId}` (caregiver).
- Interest theme packs are cosmetic; they never enter `calculateStars`.

## Retention (TBD)

- Trial + earn history retention window: **TBD days** (set before production).
- Earn history stores immutable `economySnapshot` at award time; remote config changes must not rewrite past stars.

## Shared devices

- All local keys use `auxel_lap_v1:{childId}:*`.
- Switching child clears session markers and reloads projection state.
