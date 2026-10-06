# AUX-60: Cut over reads to voice-api and monitor

Jira: Task · High · In Progress · assignee Om Patel · labels: phase-1, rollout, voice.
Repository baseline: `main` @ `788ddef`.

- **Description:** "Flip the feature flag to route all voice traffic through voice-api. Monitor for 1 week: TTS latency, fallback-to-browser-speech rate, enrollment error rate (Grafana dashboards from Phase 0)."
- **Acceptance criterion (Jira comment):** "One full week in production with no regression vs. pre-cutover baseline metrics."

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| Flip the flag to route all voice traffic through voice-api | No `voice-api/` exists (only an ESLint ignore entry). No routing flag. The monolith proxies to the Python voice-service via `VOICE_TTS_SERVICE_URL` (`server/voiceTtsProxy.ts`) | Blocked | Depends on AUX-56 (contract), AUX-58 (voice-api), AUX-59 (flag), and decision DR-02 |
| Monitor TTS latency | `voice_tts_request_duration_seconds` and `voice_tts_time_to_first_audio_seconds` (voice-service) with panels in `auxel-voice.json` | Partially satisfied | A pre-cutover baseline must be recorded in an environment |
| Monitor fallback-to-browser-speech rate | **Before this PR:** the tablet fell back to browser speech (`speakCommunicationPhrase` → `onServerUnavailable`) without reporting it. The only `fallback_used` event was the server stream → buffered fallback | Unsatisfied → reported after this PR | This PR |
| Monitor enrollment error rate | `voice_tts_enrollment_duration_seconds{outcome}` exists; no panel | Unsatisfied → panel after this PR | This PR |
| One full week in production with no regression | No production; no recorded baseline | Unverifiable | Needs an environment and a baseline |

## Changes in this PR (observability and CI; no routing change)

1. **`client/src/lib/voiceTts.ts`:** when server speech fails and the caller falls back to browser speech, the tablet now sends a `fallback_used` event with `provider: "browser"`. It goes through the existing voice-analytics channel, which records child-linked voice events only with caregiver consent, the same rule as every other voice event.
2. **`server/voiceTelemetry.ts` and `server/observability/metrics.ts`:** the `voice.tts_fallback_used` counter now carries a `provider` label (`browser` | `server` | `unknown`). The browser fallback can then be told apart from the server stream → buffered fallback.
3. **`auxel-voice.json`:** panels for the browser speech fallback rate and the enrollment error rate.
4. **`docs/runbooks/tts-failure-alerts.md`:** the suggested alert divided by `voice_usage_total`, which no code emits, so it could never fire. It now uses metrics that exist.
5. **`.github/workflows/voice-service-ci.yml`:** runs `voice-service/tests` on changes to voice-service. The suite needs only CPU `torch` and `torchaudio` (Coqui TTS is imported lazily), so no model is downloaded.

## Limitation recorded, not decided

**The browser fallback rate counts only children whose caregiver gave voice-telemetry consent.** That is how the existing voice-analytics channel works: without consent, the server records only an anonymous `consent_blocked` system event.

**Decision needed (privacy):** counting every fallback regardless of consent would need a separate, anonymous counter with no child link. Owner: privacy / legal, TO CONFIRM.

## Not in this PR

- **AUX-56, AUX-58, AUX-59:** the voice-api contract, service and routing flag.
- **DR-02 (architecture):** whether voice-api is a new Node service in front of voice-service (AUX-58's description) or the proxy stays in the monolith. Owner: TO CONFIRM.
- **A G5 readiness ADR for voice** (`docs/GOVERNANCE.md`).
- **Recording the pre-cutover baseline, then the one-week window:** these need a deployed environment.

## Definition of done for the ticket

- **CI-verified:** this PR merged, with its tests and the new workflow green.
- **Deployment-ready:** AUX-56/58/59 done; a baseline recorded.
- **Production-verified:** one week against the baseline, with dated evidence.
