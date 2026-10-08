# AUX-60: Cut over reads to voice-api and monitor

Jira: Task · High · In Progress · assignee Om Patel · labels: phase-1, rollout, voice.
Repository baseline: `main` @ `788ddef`.

- **Description:** "Flip the feature flag to route all voice traffic through voice-api. Monitor for 1 week: TTS latency, fallback-to-browser-speech rate, enrollment error rate (Grafana dashboards from Phase 0)."
- **Acceptance criterion (Jira comment):** "One full week in production with no regression vs. pre-cutover baseline metrics."

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| Flip the flag to route all voice traffic through voice-api | No `voice-api/` exists and there is no routing flag. The monolith proxies to the Python voice-service via `VOICE_TTS_SERVICE_URL` | Blocked | AUX-56 (contract), AUX-58 (voice-api), AUX-59 (flag), decision DR-02 |
| Monitor TTS latency | `voice_tts_request_duration_seconds`, `voice_tts_time_to_first_audio_seconds` with panels | Partially satisfied | A pre-cutover baseline must be recorded in an environment |
| Monitor fallback-to-browser-speech rate | Before: the tablet fell back to browser speech without reporting it | Reported (this PR), consented children only | See limitations |
| Monitor enrollment error rate | Before: no panel, and rejected uploads counted as errors | Measured (this PR) | — |
| One full week in production with no regression | No production; no baseline | Unverifiable | Needs an environment and a baseline |

## What this PR does (observability and CI; no routing change)

**The fallback is spoken and recorded together.**
- `fallbackToBrowserSpeech` (`client/src/lib/voiceTts.ts`) speaks with browser speech after the server
  voice fails. It reports `fallback_used` (provider `browser`) when browser speech starts, or `tts_failed`
  (provider `browser`) when it can't.
- `latencyMs` is how long the child waited, measured from the original request.
- `ChildTablet` uses it.
- `speakBrowserText` no longer reports a start after an error, which had produced a success after a
  failure.

**Delivery survives an offline tablet.**
- Voice events go through a durable client queue (`client/src/lib/voiceTelemetryQueue.ts`): IndexedDB,
  versioned envelopes, a `clientEventId` and `occurredAt` on every event.
- Failed sends are retried with backoff (2 s doubling to 5 min). 4xx responses are dropped.
- Events older than 7 days are dropped, and at most 500 are kept. Fresh events are sent ahead of ones
  that keep failing.
- Sender and store are injectable, so the endpoint can move later, for example to a cloud ingest.

**Recorded once, at the right time.**
- Migration 072 adds `client_event_id` (unique per child, partial index) and `occurred_at` to
  `voice_usage_events`.
- A re-send is stored and counted once, also across concurrent connections (Postgres system test).
- `occurred_at` keeps the device time apart from the receive time.

**Validated.**
- The ingest schema requires `latencyMs` on `tts_succeeded`, `tts_failed` and browser `fallback_used`,
  refuses it where nothing is timed, and caps it at 120 s.
- `occurredAt` must be no more than 7 days old and no more than 5 minutes ahead of the server clock.
- Server-side producers go through the same rules.

**Counted correctly.**
- `voice.tts_failed` has a `source` label (`device` or the server component). Consent blocks are no
  longer counted as failures.
- `voice.tts_fallback_used{provider}` and the new `voice.enrollment_requests{outcome}` start at 0, so a
  first event is counted.
- The monolith records every enrollment outcome, including `unreachable` and `not_configured`.
- The voice service labels enrollments `success`, `client_error` (rejected upload) or `server_error`.

**Visible and documented.**
- `auxel-voice.json` gets six panels: browser fallbacks, server stream → buffered retries, failures by
  source and code, enrollment service-failure rate, and enrollments at the service and as the app saw
  them. Every query aggregates across app instances. Their edge cases were evaluated with promtool.
- `docs/runbooks/tts-failure-alerts.md` now queries metrics that exist. It previously used
  `voice_usage_total`, which no code emits.
- `.github/workflows/voice-service-ci.yml` runs the voice worker's tests (CPU torch only, no model).

## Limitations and decisions for owners (TO CONFIRM; not decided here)

- **V-0, consent scope of the fallback rate** (privacy / legal):
  - Device signals come from voice telemetry, so they count only children whose caregiver gave consent.
  - Counting every fallback would need a separate anonymous counter with no child link.
- **V-1, maximum wait before falling back** (product):
  - The tablet sets no time limit on the cloned-voice request. If the voice service hangs, the child hears
    nothing until the request fails.
  - A limit decides how long a child waits before hearing the device voice.
- **V-2, queue lifetime on the device** (privacy):
  - Queued events stay on the tablet for up to 7 days. That's the default shipped here, not an approved
    value.
- **V-3, shared tablets** (privacy): should the queue be cleared at logout?
  - **Correctness part fixed after the PR #189 review:** queued events belong to the account that queued
    them, so another caregiver's session never sends them. That had recorded events without a child id
    against the new caregiver's default child. Switching account deletes them.
  - **Second review round:**
    - **Account changes mid-drain:** a drain that was reading the store when the account changed now
      stops. It used to delete the new account's just-queued event as another account's.
    - **Before the account is known** (app start): events are held in memory and stored for the
      account that resolves. They used to be sent once and lost on a failure. If the session resolves
      to signed out, they're dropped.
    - **Speech that finishes after sign-out:** the event is stored for the account that signed out,
      not sent once and lost. It follows the same rules as that account's other queued events.
  - **Still open (privacy):** while signed out, the events stay on the device, paused, until the same
    account signs back in or they expire. Clearing them at sign-out would trade delivery for
    on-device minimisation.
- **V-4, failure-code wording shown to caregivers** (product):
  - Codes are derived from error text.
  - An offline tablet and an unreachable server both read `server_tts_failed`.
  - Explicit codes would change what VoiceAnalytics shows.

## Not in this PR

- **AUX-56, AUX-58, AUX-59:** the voice-api contract, service and routing flag.
- **DR-02 (architecture):** whether voice-api is a new Node service in front of voice-service, or the
  proxy stays in the monolith.
- **A G5 readiness ADR for voice** (`docs/GOVERNANCE.md`).
- **Metric instance identity:** separate PR `fix/otel-instance-identity` (ADR 012). The panels here
  already follow its query rules.
- **Recording the pre-cutover baseline, then the one-week window:** these need a deployed environment.

## Definition of done for the ticket

- **CI-verified:** this PR merged, with its tests and the new voice-service workflow green.
- **Decision-complete:** V-0 to V-4 answered or deferred, with a date.
- **Deployment-ready:** AUX-56/58/59 done; a baseline recorded.
- **Production-verified:** one week against the baseline, with dated evidence.
