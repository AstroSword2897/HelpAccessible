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

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed. Every protection below has a test that fails without it.

**Tests added or changed:**

| File | What it proves |
|---|---|
| `voice-service/tests/test_enrollment_id.py` | Path validation and containment; no directory created for a bad id; `_load_enrollment` refuses invalid ids |
| `voice-service/tests/test_service_auth_and_handles.py` | Token required on `/warmup`, `/enroll`, `/enrollments/handle`, `/synthesize`, `/synthesize/stream` (401 without, works with); `/health` open; boot policy cases; handle issued only for a known enrollment, single use, expires; synthesis rejects `enrollment_id` and unknown handles |
| `voice-service/tests/test_main_observability.py` | Enroll tests now send the token |
| `server/voiceTtsProxy.handle.test.ts` (new) | Speak sends `enrollment_handle` + token, never the id; a new handle per request (buffered and stream); handle 404 clears the id, sets `enrollmentStatus: "none"`, records `enrollment_discarded` and falls back to the sample; other handle failures keep the id and fall back; no handle call without an enrollment; storage refuses non-64-hex ids |
| `server/voiceTtsProxy.enroll.test.ts` | Enroll proxy stores only a 64-hex id; a UUID or path is `bad_response` |
| `server/routes/registerVoiceRoutes.enroll.test.ts` | Enroll response is `{ clipCount, enrollmentStatus }` with no id; the id is in server storage and not in the board |
| `server/routes/registerChildProfileRoutes.childMode.test.ts` | `PUT /api/child-profile` with a planted `voice.enrollmentId` stores nothing |
| `shared/communicationBoard.test.ts` | Normalization drops a client `enrollmentId`, keeps the other voice fields |
| `server/storageParity.test.ts` | DB and memory agree: upsert, child scoping, format rejection, clear |
| `test/system/voice-enrollments-073.system.test.ts` (new) | Migration 073 in a scratch schema: only the valid id is copied; `enrollmentId` removed from every board (valid, path, UUID, uppercase); other fields kept; re-run changes nothing; CHECK refuses raw non-hex inserts; cascade on child delete. Also DatabaseStorage round trip across instances |

**Mutation checks** (isolated worktree, clean tree before and after at `1321cac` / `21c9033`; each
file restored with `git checkout --`). All 18 killed:

| # | Mutation | Killed by |
|---|---|---|
| M1 | Proxy sends the stored id instead of exchanging it for a handle | handle test (4 failed) |
| M2 | No `clearVoiceEnrollmentId` on handle 404 | handle test |
| M3 | No `enrollmentStatus: "none"` on discard | handle test |
| M4 | Service token header dropped | handle test |
| M5 | Board normalization keeps a client `enrollmentId` | board test |
| M6 | Enroll response includes the id | enroll route test |
| M7 | Enroll doesn't store the id | enroll route test |
| M8 | Format regex case-insensitive | handle test |
| M9 | Memory storage skips validation | handle test |
| M10 | Enroll proxy accepts any string id | enroll proxy test |
| M11 | Migration doesn't strip the board key | system test |
| M12 | Migration CHECK replaced with `true` | system test (2 failed) |
| M13 | Board keeps a client id (route level) | child-profile route test |
| P1 | `require_service_token` returns early | voice-service tests (15 failed) |
| P2 | Handle not consumed (`get` instead of `pop`) | voice-service tests (2 failed) |
| P3 | Handle never expires | voice-service tests |
| P4 | Raw `enrollment_id` accepted on synthesis | voice-service tests |
| P5 | `_enrollment_cache_path` skips validation | voice-service tests (5 failed) |

**Runs:**
- `npm run check`: clean.
- Full unit suite with `DATABASE_URL` (CI mirror): 326 files, 4536 tests passed.
- `npm run test:system` on a throwaway database (`drizzle-kit push`, then every migration applied
  twice): 45 passed, 1 skipped (the existing Redis-only PIN test).
- Voice service: `python -m unittest discover -s tests`: 22 passed.
- Local CI mirror (`ci.yml`, 23 steps): 23/23 at `1321cac`.
- Extra jobs (migration-validate, edge-boundary, test-inbox probe, auth dual-write, backup/restore
  and deploy-rollback drills, assessment image, gitleaks, Semgrep diff scan): 10/10 at `21c9033`.
  Semgrep: 174 rules on 31 changed files, 0 findings.

**Deploy notes:**
- Set the same `VOICE_SERVICE_TOKEN` (`openssl rand -hex 32`) on the app and the voice service
  before deploying. Without it the voice service refuses to start (by design). The app then gets
  no server voice, and Talk falls back to browser speech.
- Ship the app and the voice service together: an old voice service doesn't know
  `/enrollments/handle`, so every speak request would fall back to the reference sample.
- Run migration 073 with the app deploy. It discards invalid board ids (owner decision); valid
  ones keep working with no re-enrollment.

**Follow-up (needs your decision):** `shared/voiceServiceClient.ts` (plus its test) is a typed
client for the old protocol: it sends `enrollment_id` to `/synthesize`, which the voice service now
rejects. Nothing imports it (`grep` 2026-10-10: only its own test and a mention in
`ARCHITECTURE_NOTES.md`). Since it's shared code that handles enrollment ids, the options are:
delete it (needs your per-file approval), or update it to the handle protocol if a service caller
is planned. It's left untouched here.
