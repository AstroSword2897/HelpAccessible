# Runbook: TTS failure / fallback alerts

## Signals

OTEL counters (see `server/observability/metrics.ts`):

| Instrument | When |
|------------|------|
| `voice.tts_failed` | Behavioral `tts_failed` events (label `failure_code`) and system events with `failureCode` |
| `voice.tts_fallback_used` | Behavioral `fallback_used` events |

Underlying rows remain in `voice_usage_events` / `voice_system_events` (code-only; no speech content).

## Suggested alert (staging → prod)

Fire when global rate is elevated over a short window, e.g.:

- `rate(voice_tts_failed_total[5m]) > 0.5` sustained 10m, **or**
- `rate(voice_tts_fallback_used_total[5m]) / clamp_min(rate(voice_usage_total[5m]), 0.01) > 0.25`

Optionally break down by `failure_code` (keep cardinality low — codes are enum-like).

## Triage

1. Check voice-service health / XTTS upstream and `redis.publisher_up` unrelated unless synthesis is queued elsewhere.
2. Inspect recent `voice_system_events` (`provider_unavailable`, `upstream_failed`, `stream_failed`).
3. Confirm browser TTS path: `browser_tts_failed` / client `failure_code` vocabulary.
4. If per-child spike: verify consent + enrollment; do not log utterance text.

## Non-goals

- Schema changes for TTS failures (already structured).
- Purging crisis audit while investigating voice outages.
