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

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed. It was first seen in the V1-3 synthetic run against a real
server: `POST /api/voice-analytics/event 403 "Caregiver consent required for voice analytics."` on
ordinary Talk taps.

**Red before the fix:** `voiceTts.consent.test.ts` failed 4 of 5 (events queued without consent:
browser speech, fallback, failed server attempt). The tablet test failed for a profile without
consent (an event was queued after a Talk tap).

**Green after:**
- without consent, speech still plays (browser and fallback) and nothing is queued;
- with consent, the same events as before are queued, and the consent flag isn't sent in the event
  body;
- the tablet follows `communicationBoard.voice.caregiverConsentAt`;
- the existing `voiceTts.fallback` expectations are unchanged.

Client suite: 97 files, 418 tests.

**Mutation checks** (isolated worktree, clean tree before and after at `a739c88`; restored with
`git checkout --`). All 5 killed:

| # | Mutation | Killed by |
|---|---|---|
| C1 | Consent check removed | 5 tests |
| C2 | Check fails open (only `false` blocks) | 3 tests |
| C3 | Tablet always says consented | tablet test |
| C4 | Tablet never says consented | tablet test |
| C5 | `speakCommunicationPhrase` drops the flag | 3 tests |

**Runs:**
- `tsc`: clean.
- Local CI mirror (`ci.yml`): 23/23 at `a739c88` (4547 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep (78 rules, 18 changed files) 0 findings.

**Still open, for a decision:** a tablet in child mode never sends voice analytics, because
`/api/voice-analytics/event` isn't on the child-mode allowlist (403 `CHILD_MODE_LOCKED`, then
dropped). Enabling it means allowlisting the route, pinned to the child.
