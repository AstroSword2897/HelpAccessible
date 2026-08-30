# Learn & Play — Privacy & data boundaries

Placeholder for retention/consent policy. Product rule: **game progress = clinical progress**, but learner UIs must not expose raw clinical indices.

## Persistence (current)

HTTP responses include `storageBackend: "memory"`. Trials and mismatch audits are **in-process only** until a DB migration lands (`server/storage/db/learnAndPlay.ts`). Do not treat memory data as durable or multi-instance safe.

**Persistence is still required for Learn & Play trials** before production traffic: play-comm messages/plans/events now have Postgres tables (`migrations/048_play_comm.sql`), but LAP skill-tree trials remain memory-backed.

**My World** is product language for Playtime / Learn & Play — not a separate app or data plane.

## Learner API allowlist

| Endpoint | Returns |
|----------|---------|
| `GET /api/learn-and-play/config` | Economy + scoring config + `storageBackend` (no clinical indices) |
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

- AI next-target suggestions: opt-in per child via `storageKeyForChild(childId, "ai_consent")` → `auxel_lap_v1:{childId}:ai_consent` (caregiver toggle).
- Do **not** use a user-scoped key such as `auxel_lap_ai_consent_v1:{userId}` — shared devices must isolate consent by child.
- Interest theme packs are cosmetic; they never enter `calculateStars`.

## Retention (TBD)

- Trial + earn history retention window: **TBD days** (set before production).
- Earn history stores immutable `economySnapshot` at award time; remote config changes must not rewrite past stars.

## Shared devices

- All local keys (including AI consent) use `auxel_lap_v1:{childId}:*`.
- Switching child clears session markers and reloads projection state; consent for child A must not apply to child B.
