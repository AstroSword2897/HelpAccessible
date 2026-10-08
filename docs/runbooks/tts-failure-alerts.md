# Runbook: TTS failure / fallback alerts

## Signals

Monolith counters (`server/observability/metrics.ts`), exported through the collector with the `auxel_`
prefix. Every app instance has its own series (`exported_instance`), so always aggregate. See
[OBSERVABILITY.md → Instance identity and query rules](../OBSERVABILITY.md).

| Prometheus metric | Labels | Counts |
|---|---|---|
| `auxel_voice_tts_failed_total` | `failure_code`, `source` | `source="device"`: `tts_failed` reported by a tablet. Otherwise the server component that saw the failure (`node_proxy`, `routes`, `voice_service`, `client`). Consent blocks are **not** counted |
| `auxel_voice_tts_fallback_used_total` | `provider` | `browser`: the tablet spoke with browser speech because the server voice failed. `server`: streaming failed and the tablet retried buffered synthesis. Starts at 0 per provider |
| `auxel_voice_enrollment_requests_total` | `outcome` | Enrollments as the app saw them: `success`, `not_configured`, `unreachable`, `upstream_client_error`, `upstream_server_error`, `bad_response`. Starts at 0 per outcome |

Voice-service metrics (scraped directly, no prefix):
- `voice_tts_requests_total{endpoint, outcome, status_code}`.
- `voice_tts_enrollment_duration_seconds_count{outcome}`, where `outcome` is `success`, `client_error`
  (upload rejected) or `server_error` (the service's fault).

**Limits of the device signals** (`source="device"` and all of `fallback_used`):
- **Consent:** they come from tablet telemetry, so they include only children whose caregiver gave
  voice-telemetry consent.
- **Re-sends:** each event is queued on the device and re-sent until delivered. A re-send is counted once
  (`(child_id, client_event_id)` is unique).
- **Timing:** a queued event is counted when it arrives, not when it happened. The device time is
  `voice_usage_events.occurred_at`.
- **Failure codes:** they are derived from error text on the tablet. A tablet that is offline currently
  reports `server_tts_failed`, the same as an unreachable server (decision V-4 in
  `docs/backlog/AUX-60.md`).

Rows: `voice_usage_events` (per child, consent-gated) and `voice_system_events` (no child id). Both hold
codes only, never speech content.

## Existing alerts

`VoiceServiceDown`, `VoiceHighErrorRate`, `VoiceSlowTimeToFirstAudio`, `VoiceInferenceSlowerThanRealtime`
and `VoiceModelOperationErrors` in `deploy/observability/prometheus-rules.yml` cover the voice service.
The queries below cover what the tablet and the monolith see. They're starting points, to tune once
real traffic exists.

## Suggested queries (staging → prod)

- **Device-reported failures** (sustained 10m):
  `sum(rate(auxel_voice_tts_failed_total{source="device"}[5m])) > 0.5`
- **Server-side failures by component:**
  `sum by (source) (rate(auxel_voice_tts_failed_total{source!="device"}[5m])) > 0.5`
- **Children hearing the device voice instead of their own** (absolute rate):
  `sum(rate(auxel_voice_tts_fallback_used_total{provider="browser"}[15m])) * 60 > 1`
  There is no monolith counter of all speak requests, so a fallback *share* can't come from metrics. For
  the share among consented children, use the SQL below.
- **Enrollment cannot reach the voice service** (any in 15m):
  `sum(increase(auxel_voice_enrollment_requests_total{outcome=~"not_configured|unreachable|upstream_server_error|bad_response"}[15m])) > 0`

Browser-fallback share per hour, consented children, by device time:

```sql
SELECT date_trunc('hour', coalesce(occurred_at, created_at)) AS hour,
       count(*) FILTER (WHERE event_type = 'fallback_used' AND provider = 'browser') AS browser_fallbacks,
       count(*) FILTER (WHERE event_type = 'tts_requested') AS speak_requests
FROM voice_usage_events
WHERE coalesce(occurred_at, created_at) > now() - interval '24 hours'
GROUP BY 1
ORDER BY 1;
```

## Triage

1. **Voice service:**
   - Are `VoiceServiceDown` or `VoiceHighErrorRate` firing?
   - Check `/health` on the worker.
   - If `auxel_voice_enrollment_requests_total{outcome="unreachable"}` is rising, the app can't reach
     `VOICE_TTS_SERVICE_URL`.
2. **Where the failures are reported** (`sum by (source, failure_code)`):
   - `node_proxy` `stream_fetch_failed` / `fetch_failed`: the monolith can't reach the worker.
   - `device` only: the tablets or their network.
3. **Recent `voice_system_events`:** look at `provider_unavailable`, `upstream_failed` and
   `stream_failed`, with `status_code`.
4. **Browser speech failing too:** `tts_failed` with `provider = 'browser'` in `voice_usage_events` means
   the child heard nothing. Treat that as more urgent than a fallback.
5. **A spike for one child:** check consent and enrollment. Never log utterance text.

## Non-goals

- Schema changes for TTS failures (already structured).
- Purging crisis audit while investigating voice outages.
