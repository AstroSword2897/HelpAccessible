# VERIFY-6: the tablet creates no voice telemetry for a child without caregiver consent

_Tier A (child data leaving the device). Branch `fix/verify-6-voice-telemetry-consent`, stacked on
`fix/v1-3-talk-core-words`, since both change `ChildTablet.tsx`. Plan: ACTIVE PLAN, Step 2._

## 1. Problem (traced 2026-10-10; seen in the V1-3 synthetic run)

- Every speech attempt on the tablet (`client/src/lib/voiceTts.ts`) builds a voice analytics event
  carrying the child's id, the UI action, the provider, latency and failure codes. It queues the
  event in the device's telemetry queue (`voiceTelemetryQueue.ts`), which sends it to
  `POST /api/voice-analytics/event`. **Nothing on the device checks caregiver consent.**
- The server refuses the event: `recordBehavioralVoiceEvent` returns `consent_required`, which
  becomes a 403. The queue then drops it as "rejected". But by then the child's data has already
  been stored on the device and sent over the network, and each refusal is written as a
  `consent_blocked` system event.
- Observed in the V1-3 synthetic run against a real server: `POST /api/voice-analytics/event 403
  "Caregiver consent required for voice analytics."` on ordinary Talk taps.

## 2. Intended behaviour

- A voice analytics event about a child is created only when the caller says the caregiver
  consented: `VoiceTelemetryContext.telemetryConsented === true`. The default is false: a caller
  that doesn't say gets no telemetry.
- `ChildTablet` sets it from the loaded profile: `communicationBoard.voice.caregiverConsentAt` is
  set. That's the same field the server checks in `canCollectChildVoiceTelemetry`. While the
  profile is loading, or if it failed to load, nothing is recorded.
- **Speech is unaffected:** browser speech, server speech and the fallback all still speak. Only
  the telemetry side effect is skipped.
- **The server check stays** (defence in depth).

**Out of scope, recorded for a decision:** `/api/voice-analytics/event` isn't on the child-mode
allowlist. So a locked tablet's voice events are always refused with `CHILD_MODE_LOCKED`, even with
consent, which means no voice analytics are collected from a tablet in child mode. Enabling that
would add a route to the child-mode allowlist, pinned to the child (as in VERIFY-1). It's an owner
decision, not part of this fix.

## 3. Governance

- `.claude/review-rules.md`: voice data is sensitive. Consent is caregiver-controlled
  (`caregiverConsentAt`).
- Data minimisation: the device doesn't collect what the server would refuse to keep.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/lib/voiceTts.ts` | `buildVoiceEvent` returns null without `telemetryConsented`; `trackVoiceEvent` skips null; `speakCommunicationPhrase` passes the flag through |
| `client/src/pages/child/ChildTablet.tsx` | Derives consent from the profile and passes it on every speech call |

## 5. Tests (red first)

- **`voiceTts`:**
  - without consent: speech still plays (browser and fallback) and nothing is queued;
  - with consent: the same events as before are queued.
- **ChildTablet:**
  - a profile without `caregiverConsentAt`: a Talk tap queues no voice event;
  - a profile with consent: it does.
- **Existing `voiceTts` tests:** they now state consent explicitly. Their expectations are
  unchanged.

## 6. Evidence

_Filled in after implementation._
