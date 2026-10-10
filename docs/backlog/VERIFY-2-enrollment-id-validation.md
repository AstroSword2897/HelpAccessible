# VERIFY-2: voice enrollment ids are server-only, and speak requests use single-use handles

_Tier A (child voice data, path traversal, an unauthenticated internal service). Branch
`fix/verify-2-enrollment-id` from `origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 1,
item 4. Owner decisions 2026-10-10: the id is server-only; one single-use handle per request; an
invalid or unknown id is discarded and the request falls back._

## 1. Problem (reproduced 2026-10-10)

1. **Path traversal.** `_enrollment_cache_path` (`voice-service/main.py`) builds
   `cache/enrollments/<id[:2]>/<id>.pt` from a client-supplied form field, with no check and after
   a `mkdir`.
   - `../../../../../tmp/evil` becomes `../../../tmp/evil.pt`; `/etc/x` becomes `/etc/x.pt`.
   - `torch.load(weights_only=True)` limits this to loading tensor files, but the service still
     opens, and creates directories at, client-chosen paths.
2. **The id is client data.** It lives in `child_profiles.communication_board.voice.enrollmentId`.
   - Any caregiver session, or child-mode tablet, can read and write it through
     `/api/child-profile`, as any string up to 128 characters (`shared/communicationBoard.ts`).
   - The enroll endpoint returns it to the browser (`registerVoiceRoutes.ts`), and
     `Configuration.tsx` stores it back into the board.
   - The proxy forwards whatever is stored (`server/voiceTtsProxy.ts`).
3. **The voice service has no authentication.** No token is checked on `/enroll`,
   `/synthesize` or `/synthesize/stream`. This breaks the invariant in
   `shared/service-auth/policy.ts`: "no such service is reachable without an authenticated
   boundary". aac-service, assessment-service and inference-service all follow it.

## 2. Intended behaviour

**A. Service boundary (voice service):**
- Same policy as the other internal services, ported from `inference-service/service_auth.py`.
- `VOICE_SERVICE_TOKEN` (at least 16 characters) is required.
- `/enroll`, `/synthesize`, `/synthesize/stream` and the new `/enrollments/handle` reject a
  missing or wrong `x-auxel-service-token` with 401.
- `/health` and `/metrics` stay open.
- The only exception is local development with `AUXEL_ALLOW_UNAUTHENTICATED_SERVICES=1`, an
  explicit loopback `LISTEN_HOST`, and not production.
- The app sends the token from `VOICE_SERVICE_TOKEN` on every voice-service call.

**B. Server-only enrollment id:**
- A new table `voice_enrollments`:
  - `child_id` is the primary key, with a foreign key to `child_profiles` `ON DELETE CASCADE`;
  - `enrollment_id` is `NOT NULL` and `CHECK` matches `^[0-9a-f]{64}$`;
  - plus timestamps.
- It's reached only through new `IStorage` methods. **No API route ever returns it or accepts
  it.**
- `communicationBoard.voice.enrollmentId` is removed from the type and from normalization.
  Client-sent values are ignored. The board keeps only `enrollmentStatus` and
  `enrollmentClipCount`.
- **Enrollment:** the server stores the id the voice service returns (after checking it's a
  64-hex digest). The response to the browser is `{ clipCount, enrollmentStatus: "uploaded" }`.
- **Removal:** deleting the voice sample also clears the stored id.
- **Migration 073:**
  - creates the table;
  - copies each existing **valid** board id into it;
  - then removes `voice.enrollmentId` from every stored board, so the id doesn't stay in client
    data.
  - This is an explicit, documented data change made as part of the fix; invalid ids are
    discarded, as the owner decided.

**C. Single-use handle per request:**
- **Voice service:** `POST /enrollments/handle` `{ enrollment_id }`.
  - Validates the format; returns 404 if no such enrollment exists.
  - Otherwise returns `{ handle, expires_in }`: a random 256-bit url-safe handle, valid for 60
    s, usable once.
  - Handles live in memory (thread-safe; expired ones purged; capped).
- **`/synthesize` and `/synthesize/stream`** accept `enrollment_handle` instead of
  `enrollment_id`. The handle is consumed (removed) on first use, whether or not synthesis
  succeeds. An unknown, used or expired handle gives 404 "Enrollment not found". The
  `enrollment_id` form field is no longer accepted.
- **App, per speak request:**
  1. look up the stored id by child;
  2. request a handle;
  3. send `enrollment_handle` with the synthesis call.

  The id is held only in local variables for that request, and is never logged, cached or
  returned.
- **If the handle request returns 404** (the voice service doesn't know the id): the server
  **discards** the stored id, sets the board's `enrollmentStatus` to `"none"` (the caregiver sees
  that re-enrollment is needed), records a system event `enrollment_discarded`, and that request
  **falls back** to the stored reference sample. If there's none, the existing 400 applies and the
  client uses browser speech. Talk never fails because of this.

**Defence in depth:**
- The voice service validates the id format before touching the filesystem, and checks the
  resolved path stays inside the cache.
- The database `CHECK` enforces the format.
- The storage layer validates on write.

**Unchanged:**
- consent checks;
- reference-sample synthesis;
- the voice telemetry contract (no id in it);
- pronunciation;
- the client speech fallback.

## 3. Governance

- Implements the internal-service invariant in `shared/service-auth/policy.ts` for the voice
  service.
- `.claude/review-rules.md`:
  - sensitive data includes voice samples and embeddings;
  - an enrollment id is a key to a child's voice model, so it's server-only.
- **Deploy dependency:** the app and the voice service must ship together, because the protocol
  changes (handles plus the token). `docker-compose.yml` and `.env.example` gain
  `VOICE_SERVICE_TOKEN`.
- **The data change in migration 073** (copy valid ids, strip the board key, discard invalid
  ids) is the owner-approved behaviour of this fix.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `voice-service/service_auth.py` (new) | Token policy and the FastAPI dependency (port of inference-service) |
| `voice-service/main.py` | Boot policy check; token on data routes; `_is_valid_enrollment_id`, contained `_enrollment_cache_path`; handle store (`_issue_handle`, `_consume_handle`); `/enrollments/handle`; `enrollment_handle` on synthesis |
| `migrations/073_voice_enrollments.sql`, `shared/schema.ts` | Table, check constraint, backfill, board key removal |
| `IStorage` + `db/voiceEnrollments.ts` + `memory/voiceEnrollments.ts` | `getVoiceEnrollmentId`, `setVoiceEnrollmentId` (validates), `clearVoiceEnrollmentId` |
| `shared/communicationBoard.ts`, `shared/schema.ts` type | No `enrollmentId` in the board |
| `server/voiceTtsProxy.ts` | Token header; on enroll, validate the returned id; per request: look up → handle → synthesize; discard and fall back on 404 |
| `server/routes/registerVoiceRoutes.ts` | Store the id server-side; never return it; clear it on sample delete |
| `server/routes/registerAdaptiveRoutes.ts` | Speak routes stop reading the id from the board |
| `client/.../VoiceEnrollmentWizard.tsx`, `Configuration.tsx` | Never receive, hold or send an enrollment id; show status from `enrollmentStatus` |

## 5. Tests (red before the fix where the behaviour exists)

- **voice service** (`voice-service/tests/`):
  - path validation and containment, with no directories created for bad ids;
  - token required on the data routes (401 without, success with), `/health` open;
  - the boot policy cases;
  - handle: issued for a known enrollment, 404 for unknown or invalid; usable once (a second use
    gives 404); expires;
  - synthesis rejects `enrollment_id` and unknown handles.
- **monolith:**
  - storage parity for the three methods, with the DB check rejecting non-hex;
  - `normalizeCommunicationBoard` drops any client `enrollmentId`;
  - the enroll route stores the id, and **the response has no id**;
  - `PUT /api/child-profile` can't set one;
  - the speak proxy sends `enrollment_handle` (never `enrollment_id`) with the token header;
  - on a handle 404 the stored id is cleared, `enrollmentStatus` becomes `"none"`, and the
    request falls back to the reference sample;
  - a system test for migration 073 (backfill valid, discard invalid, board key removed, cascade
    on child delete).
- **client:** the wizard and Configuration no longer send or store an enrollment id.

**Mutations to check:**
- token check bypassed;
- handle not consumed;
- id returned in the enroll response;
- no discard on 404.

## 6. Evidence

_Filled in after implementation._
