# VOICE-1: Voice proxy deadlines, size limits and stream telemetry

**Status:** Ticket doc (2026-10-15). Not started. Tier B (no child-data change), except §2.2 which bounds
what the server holds in memory.
**Source:** owner's review of `server/voiceTtsProxy.ts`, 2026-10-15. Findings 1 and 6 were fixed in S3-4.

## 1. Findings (code reading, 2026-10-15)

| # | Finding | Status |
|---|---|---|
| 1 | `voiceServiceHeaders()` omits the token when `VOICE_SERVICE_TOKEN` is unset, so the proxy sends unauthenticated requests | **Fixed in S3-4:** production refuses to start with `VOICE_TTS_SERVICE_URL` set and no token of at least 16 characters (`server/security/voiceServicePolicy.ts`). voice-service rejects a missing or wrong token on `/warmup`, `/enroll`, `/synthesize`, `/synthesize/stream`, `/enrollments/handle` and `/embeddings/delete` (pytest). |
| 2 | Enrollment, handle creation, synthesis and streaming have no deadline (health has 4 s, warmup 180 s) | Open (§2.1) |
| 3 | `proxyVoiceSynthesis` buffers the whole answer (`arrayBuffer()`), and error paths read the whole body before truncating to 500 characters | Open (§2.2) |
| 4 | The module takes a `childId` and does not check authorization itself | **Confirmed safe:** every caller (`POST /api/voice/speak`, `/api/voice/speak/stream`, the enrollment route, the voice-sample routes) runs `requireAuth`, resolves the child with `resolveRequestedChildId` (the pinned child in child mode) and `assertOwnsChild` before calling it. A route test asserting this per caller is added in §3. |
| 5 | The stream records `request_completed` when the upstream headers arrive, so `latencyMs` is time to first byte, not delivery | Open (§2.3) |
| 6 | The embedding delete had no deadline | **Fixed in S3-4:** aborted at 10 s, reported as a timeout, recorded pending for the sweeper |

## 2. Intended behaviour

### 2.1 Deadlines (AbortSignal on every call)

- `/enrollments/handle` 5 s; `/enroll` 120 s (several clips of model encoding); `/synthesize` 30 s.
- `/synthesize/stream`: 10 s to receive headers, then an idle limit of 15 s between chunks and an
  overall cap of 120 s. Hitting a limit cancels the upstream request and ends the client's stream.
- A timeout is recorded as `failureCode: "*_timeout"`, separate from other upstream failures.
- The values are constants in one place, and proposed until measured in staging.

### 2.2 Size limits

- Synthesis answers are capped at 10 MiB, read incrementally: anything larger is cancelled and answered 502.
- Error bodies are read up to 4 KiB only, then truncated to 500 characters as today.
- The `Content-Type` must be `audio/*`, or the answer is rejected (502).

### 2.3 Stream telemetry

- Record `time_to_first_byte_ms` when headers arrive, then `stream_completed` (with `duration_ms` and
  `bytes`) or `stream_failed` (with a failure code) when the stream ends.
- No text, audio or child id in telemetry (plan 6A.9).

## 3. Tests (red first)

1. Each call is aborted at its deadline, and records a timeout (stubbed `fetch` that never answers).
2. An 11 MiB synthesis answer is cancelled and answered 502, and memory stays bounded (the stub counts
   bytes read).
3. A 1 MiB error body is read no further than 4 KiB.
4. A non-audio `Content-Type` is rejected.
5. A stream that stalls after its first chunk ends at the idle limit, and records `stream_failed`.
6. A completed stream records `stream_completed` with its byte count; `request_completed` no longer fires
   at header time.
7. Route tests: each voice route answers 403 for another family's child and never reaches `fetch`.

## 4. Open

- The deadline and size values, to confirm from a staging measurement.

## 5. Design and responsibilities (2026-10-17, before code)

**Status:** in progress on `fix/voice-1-proxy-hardening` (from `dev`). Rebased onto `dev` once S3-4 (#246) merges,
since both touch `server/voiceTtsProxy.ts`.

| Unit | Responsibility | Does not |
|---|---|---|
| `server/voiceUpstream.ts` (new) | The limits in one place (`VOICE_LIMITS`); reading an answer up to a byte cap; reading an error body up to 4 KiB; telling a deadline from other fetch failures; wrapping a stream with idle and overall limits and reporting how it ended | Know about children, storage, routes or telemetry storage |
| `server/voiceTtsProxy.ts` | Each voice-service call: builds the request, sets its deadline, maps the outcome to the caller's answer and to telemetry | Read bodies without a cap; time streams itself |
| `server/observability/voiceStreamMetrics.ts` (new) | Stream metrics: `voice.stream.first_byte` (ms), `voice.stream.duration` (ms), `voice.stream.bytes`, each labelled `outcome` = `completed`, `failed` or `client_closed` | Carry text, audio, child or enrollment ids |

**Telemetry, adjusted from §2.3 to the existing event vocabulary** (no schema change): a stream records
`request_completed` when it **ends**, with `latencyMs` = the whole delivery, or `stream_failed` with
`stream_headers_timeout`, `stream_idle_timeout`, `stream_total_timeout` or `stream_upstream_error`. Time to first byte
and byte counts go to the metrics above. A client that disconnects is not a service failure: metric outcome
`client_closed`, no system event. Buffered calls record `*_timeout` (`enroll_timeout`, `synthesize_timeout`,
`enrollment_handle_timeout`) instead of the generic fetch failure, `response_too_large` and `bad_content_type`
when §2.2 rejects an answer.

**Governance:** Tier B. No child data, schema or migration change; no new external call. The route-level
authorization (§1 #4) is pinned by route tests that count `fetch` calls.

## 6. Evidence (2026-10-17)

| Requirement | Code | Test | Result |
|---|---|---|---|
| §2.1 deadlines; a deadline answers **504** (decided here so the client can tell "too slow" from "refused") | `voiceUpstream.ts` `VOICE_LIMITS`, `attempt`; `voiceTtsProxy.ts` `request*` | `voiceTtsProxy.limits.test.ts` (synthesis, enroll, stream headers) | red on `dev` (hung), green |
| §2.2 synthesis cap, 4 KiB error read, `audio/*` only | `readCapped`, `readErrorText`, `isAudioContentType` | same file (byte-counting stub) | red (1 MiB read; non-audio accepted), green |
| §2.3 stream idle and overall limits; completion at the end | `GuardedVoiceStream`, `streamEndReporter` | same file (stalling, trickling, complete) | red (no limits; completed at headers), green |
| §5 stream metrics, `outcome` label only | `observability/voiceStreamMetrics.ts` | `voiceStreamMetrics.test.ts` | red (missing), green |
| §3 test 7: 403 before any voice call | routes unchanged (confirmed safe) | `routes/voiceRoutes.authorization.test.ts` (6 routes + owner control) | green; removing the speak route's ownership check fails it |

**Mutation check:** removing the synthesis deadline, the error-body cap, the idle clock or the content-type check
each fails exactly one test. **Suites:** unit 4970 pass; the only failures are the 3 Talk client tests already
failing on `dev`. **Combination:** merged with `fix/s3-4-deletion-gaps`, two import-line conflicts and this doc;
resolved, typecheck clean, 81 voice, deletion and observability tests pass.
