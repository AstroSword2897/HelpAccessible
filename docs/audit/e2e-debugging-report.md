# AuXel V1 — End-to-end debugging report (Workstream B)

**Date:** 2026-10-21. **Scope:** the integrated V1 code (`integrate/v1-batch`), running locally. Separate from the
read-only audit (`repository-critical-defect-audit.md`); cross-references use its `AUDIT-` ids.

## 1. Environment
| Item | Value |
|---|---|
| App | `npx tsx server/index.ts` from an isolated worktree, `NODE_ENV=development`, port 5310 (the owner's app on 3000 untouched) |
| Database | `auxel_syn_v1batch`, a local clone built like CI (schema push + every migration); synthetic and test data only |
| Redis | local, database 7 (isolated from other use) |
| Mail | `SMTP_URL` → local SMTP catcher (`test/synthetics/support/smtpSink.ts`); nothing leaves the machine |
| Flags | V1 configuration: Learn & Play off (`ENABLE_LEARN_AND_PLAY=0`, `VITE_…=0`) |
| Telemetry | local collector receiving and discarding (OTLP) |
| Not available | voice service, staging, hosted CI, a device, Mailgun |

Production was never contacted. No external service received data.

## 2. Temporary accounts
Created through the normal sign-up and invite flows with test-only addresses `e2e-audit-<run>-{a,b,t,z}@example.test`
(reserved `.test` domain; **not** the synthetic domain, so normal behaviour applies, including real crisis emails, which
go only to the local catcher). Credentials lived only in a 0600 file outside the repository and were deleted after
cleanup. No credential or session token appears in any report.

Cleanup is through the in-app deletion (`DELETE /api/auth/account` with the password), then a sign-in that must be
refused. Status per run: see §6.

## 3. How features were exercised
- **Browser:** the synthetic catalog (39 journeys, Playwright, real UI) — `test/synthetics/catalog/`.
- **API:** a harness kept outside the repository (`scratchpad/e2e/harness.mjs`, summarised below): sign-up, sessions,
  child profile, ABC log, suggestions, care plan, completion, PIN and child mode, Talk, the safety signal, crisis
  alerts, a cross-account sweep (B against every child- or id-taking route of A), anonymous access, therapist invite →
  accept → read-only → revoke, password change, account deletion.
- **Rate limits are respected, never bypassed:** the harness waits out each 15-minute auth window.

## 4. Defects found and fixed in this workstream
Each has a regression test that fails without the fix (checked by reverting the fix).

| ID | Severity | Defect | Root cause | Fix | Regression test | Cross-ref |
|---|---|---|---|---|---|---|
| E2E-007 | P1 | **Crisis alert and therapist invite emails were never sent unless Mailgun was configured.** With SMTP (supported for password reset, required to use STARTTLS in production), password codes arrived but crisis alerts did not | `server/crisisEmail.ts` returned early unless Mailgun; password reset had its own transport choice | Both use `sendTransactionalEmail` (Mailgun → SMTP → Resend), the password-reset transport choice | `server/crisisEmail.transport.test.ts` (real SMTP; HTML part escaped) | new |
| E2E-009 | P2 | **Changing the password left every other session signed in** | `POST /api/auth/change-password` updated the hash only | Revokes all of the user's sessions and issues the current browser a fresh one; the current-password check is rate limited | `server/routes/registerAuthRoutes.changePassword.test.ts` (real sessions) | AUDIT-004 |
| E2E-010 | P2 | **Sign-off gate failed open on an unexpected `AUXEL_ENV`** (e.g. `prod`): unsigned pairs eligible in production | `signoffEnforced` honoured only the exact word `production` once `AUXEL_ENV` was set | Fails closed: only `development`, `test`, `staging`, `local` label; anything else enforces and logs once | `server/behavior/signedPairs.test.ts` | AUDIT-003 |
| E2E-011 | P1 | **The auth rate limit could be steered by the client**: rotating `X-Forwarded-For` gave unlimited password guesses (15 wrong passwords, never limited); naming another address locked that address out | The limiter keyed on the first `X-Forwarded-For` entry, which the client writes; Express's `trust proxy` was ignored | Keys on `req.ip` (resolved under `trust proxy`) | `server/security/rateLimit.forwardedFor.test.ts` | new (AUDIT-018) |

Found earlier in the batch by the synthetic journeys and fixed (see `docs/backlog/SYN-3-v1-journeys.md`): therapist
summary 500 for children with a care plan (AUDIT-002), empty therapist dashboard (AUDIT-007), `/play` dead end on a
locked tablet (AUDIT-008); and SEC-2, therapist invite tokens stored in clear (AUDIT-001).

## 5. Findings left open (need a decision or are by design)
| ID | Severity | Finding | Why not fixed here |
|---|---|---|---|
| E2E-012 | P2 | The auth limit counts **successful** requests too: 10 sign-ups, sign-ins, invites, password changes and deletions per 15 minutes per address, shared by everyone behind it. A clinic or school network locks out its staff after 10 sign-ins | Policy: refunding successes would also stop throttling sign-up volume. Options: refund successful sign-ins only; a per-account failure counter |
| E2E-013 | P2 | No per-account lockout: wrong passwords are limited per address only | Needs a schema change and a lockout policy |
| — | design | A completion is a duplicate only when it repeats the same `completedAt` (offline replay); two separate taps are two completions | By design; the UI debounces double clicks |
| — | design | Leaving child mode needs the PIN only when "require the PIN to leave" is on | By design (caregiver opt-in) |
| AUDIT-005 | P2 | Sign-out leaves queued Talk taps on the device | Owner decision (flush-then-clear) |
| AUDIT-006 | P2 | The Learn & Play "AI consent" switch is never read | Off in V1; needs server-side consent |

## 6. Results (2026-10-22; superseded by §7)

### 6.1 Runs on `integrate/v1-batch` (HEAD `4ff0a06` plus the uncommitted fixes in 6.5)
| Run | Result |
|---|---|
| Typecheck (`npm run check`) | clean |
| Unit suite (`NODE_ENV=test npx vitest run`) | 5,447 passed, 16 skipped, 0 failed (428 files) |
| Postgres system suite (`vitest.system.config.ts`, local Postgres with every migration) | 87 passed, 0 failed; 7 skipped = the database TLS drill (needs TLS-only Postgres servers) |
| auth-service suite | 38 passed (37 + the malformed session-cookie case added here), 1 skipped; typecheck clean |
| API harness (cross-account sweep, sessions, invites, child mode, deletion) | 91/91 PASS, 0 leaks; the auth rate limit was waited out, never bypassed |
| Synthetic catalog (39 journeys, real UI, Learn & Play off) | 33 PASS, 2 FAIL, 4 BLOCKED (below) |
| Lighthouse accessibility (mobile) | login 91, welcome 90, Talk 94, dashboard 92. Failures: colour contrast; `maximum-scale=1` (fixed, V1-5) |
| Release and constraint checks | evidence ledger, rendered views, release manifest (matches V1.0), banned copy, metric labels, instructional safety: pass. `check:blm-evidence`: 20 problems (nothing signed; expected). `check:conformance`: 140 rows missing (plan 1.2) |
| Observability | promtool: all rules valid, 7 rule-test files pass; collector config valid; label scrubber on the real collector passes; 124 dashboard queries valid |

**Catalog failures and blocks:**
- `caregiver.crisis_sos` and `caregiver.tablet_talk` **failed** on one console error: the tablet's avatar request to
  `api.dicebear.com` (with the child's name in the URL) timed out. Both passed earlier the same day, when the third
  party answered. This is AUDIT-024, not a flaky test.
- **Blocked by V1 configuration:** `caregiver.play_comm` and `caregiver.tablet_playtime` (Learn & Play off).
- **Blocked by the environment:** `caregiver.tablet_pronunciation` and `caregiver.voice_enrollment` (no voice service).

### 6.2 Manual case on `dev` (pipeline confirmation)
`origin/dev` (8df1838) ran on its own fresh Postgres (schema push plus 79 migrations), port 5320, with one temporary
caregiver, three children, and the tablet locked to the third. On `dev`:
- naming a sibling's id read that sibling's profile and adaptive state;
- writes landed on siblings;
- a request naming no child went to the first child;
- the help signal was refused.

Per-table Postgres counts are in AUDIT-022 and AUDIT-023. The owner will run the formal manual check separately.

### 6.3 Fixes found as "merged" but not in the code
| ID | Live before the fix | Fix (staged, uncommitted) | Regression test |
|---|---|---|---|
| V1-5 | Lighthouse: `maximum-scale=1` blocks pinch-zoom | `client/index.html` viewport `width=device-width, initial-scale=1` | `client/indexHtml.viewport.test.ts` |
| VERIFY-3 | `Cookie: auxel_session=%E0%A4%A` → 500 `text/html` with a stack trace | auth-service skips undecodable cookies; JSON error handler last | `auth-service/tests/app.test.ts`, `http.test.ts` |

Each test fails without its fix. For VERIFY-3, restoring the old cookie parser fails all three malformed-cookie cases.

### 6.4 Cleanup (verified, not assumed)
Every temporary account was deleted through the app's own deletion, and each was then checked:
- **Sign-in:** refused (401).
- **Postgres:** no `e2e-audit-%` users left, and 0 rows for their children in every `child_id` table (49 on the dev
  database).
- **Redis:** no sessions left; the stream retention job removed the deleted children's events.
- **Mail catcher:** test emails removed.
- **Scratch files:** credential and cookie files deleted.

The accessibility account was deleted through the UI.

**Still running, to stop at the end:** the local apps on :5310 and :5320, the SMTP catcher and the OTLP sink.
**To drop at the end:** the local test databases.

### 6.5 Files changed by this workstream (uncommitted)
- **Changed:** `server/crisisEmail.ts`, `server/passwordResetEmail.ts`, `server/routes/registerAuthRoutes.ts`,
  `server/routes/childModeTestHarness.ts`, `server/security/rateLimit.ts`, `server/behavior/signedPairs.ts` (and its
  test), `client/index.html`, `auth-service/src/app.ts`, `auth-service/src/http.ts`, `auth-service/tests/*.test.ts`.
- **New:** `server/crisisEmail.transport.test.ts`, `server/routes/registerAuthRoutes.changePassword.test.ts`,
  `server/security/rateLimit.forwardedFor.test.ts`, `client/indexHtml.viewport.test.ts`,
  `docs/backlog/V1-5-allow-pinch-zoom.md`, `docs/backlog/VERIFY-3-auth-malformed-cookie.md`, and the reports in
  `docs/audit/`.

### 6.6 Baseline vs regressions
- **Before this workstream:** the unit suite passed (5,442).
- **After:** 5,447. The added tests account for the difference, and no existing test changed its expectation except
  where a defect was fixed.
- **No test was weakened.** The fixes tighten behaviour:
  - sessions are revoked on a password change;
  - the sign-off gate fails closed;
  - the rate limit can't be steered;
  - emails go out over SMTP;
  - pinch-zoom is allowed;
  - malformed cookies get 401 JSON.
- The two catalog failures are a new finding (AUDIT-024), not a regression from these changes.

## 7. Results (2026-10-27)

**The worktree was lost and rebuilt.** A session restart emptied the scratchpad, deleting the uncommitted worktree. It
was rebuilt:
- the staged V1-5 and VERIFY-3 changes came back from the saved git index;
- every other change was replayed, in order, from the session transcript;
- the 10 avatars and 3 fonts were downloaded again from the same addresses.

The same type check, unit suite and Postgres suite passed afterwards.

### 7.1 Runs
| Run | Result |
|---|---|
| Type check (app and `auth-service`) | Clean |
| Unit suite | 5,527 passed, 16 skipped, 0 failed |
| Postgres system suite | 88 passed, 7 skipped (TLS drill) |
| `auth-service` | 38 passed, 1 skipped |
| Copy and release checks | `banned-copy`, `instructional-all`, `metric-labels`, `evidence-ledger`, `release:manifest`: pass |
| `check:conformance` | 140 paths without a row: **the same 140 at `4ff0a06`**, so older than this work |
| `check:blm-evidence` | 20 problems: **the same at `4ff0a06`** (nothing signed yet) |
| `check:egress` | Not run: it needs captured traffic (`--tempo` or `--observed`) |

### 7.2 Every caregiver endpoint, called live
All 34 GET endpoints in the API contract, plus `/api/auth/me` and `/api/crisis/events`, were called on the local app
as a synthetic caregiver:
- **27 answer 200 with data.** All responses came back in under 75 ms.
- **The 6 Learn & Play endpoints answer 404 `FEATURE_DISABLED`,** which is correct for V1.
- **`/api/communication/voice-sample` answers 404,** because no sample has been uploaded.
- **`/api/voice/health` answers 200** and reports that the voice service isn't set up locally.

The refusals are correct too:
- **Another family's child:** the 10 child-data endpoints each answer **403**.
- **Signed out:** each answers **401**.

### 7.3 Logs
Grafana and Loki couldn't be checked, because Docker Desktop isn't running (board row D-18). Instead, I read the app's
own structured log, the same records Loki would collect:
- 126 records since the last restart, all at info level, with no warnings and no errors;
- 108 HTTP requests: 54 × 200, 24 × 304, 12 × 401, 10 × 403 and 8 × 404, which are exactly the checks above;
- no request took over 200 ms.

### 7.4 What the BLM, RAG and the adaptive UI actually do
- **RAG (source evidence, Autism Speaks first):** not connected.
  - The BLM never calls retrieval, and the corpus is empty (0 sources, 0 passages).
  - There's no ingest command, and no Autism Speaks content, because the permission isn't recorded.
  - The "evidence" fields in a recommendation are the rule's strength tier and pattern counts, not source passages.

  This matches the owner's decision to wait (board D-30, P5.*).
- **Adaptive UI:** the engine works out a layout for each child. For the synthetic child that layout was "lowest
  load": Talk only, 3 choices, no prompts, games or ASL. But the tablet uses only two parts of it:
  - which tabs appear;
  - whether switching mode asks first.

  The choice limit, density, sensory level and single-focus settings are computed and shown in Configuration, but
  the Talk board never reads them. Learn & Play is off in V1, so there's only one tab anyway, and the adaptive engine
  has almost no visible effect on the child today (board D-34: apply these settings or stop computing them).

### 7.5 Fixed this round (each with a test that fails without it)
| Fix | What changed |
|---|---|
| D-14 | An ABC entry keeps the time it happened: not in the future and at most 90 days back. A refused save says "Entry not saved" |
| Pattern ids | The ABC Log no longer shows raw pattern ids |
| D-33 | Crisis alerts never say "call 911". A pattern alert names its pattern. "Email: not sent" replaces a permanent "sending…" |
| D-31 | Plain words on suggestion cards: titles, actions, goals (version 1.1.0), "Why we suggest this", "Not yet checked by a behavior specialist", and "You marked N of these M ideas done" (counts only visible ideas). The ABC form is labelled "Before", "What your child did" and "After" |
| D-31 | The learner journey's "taps per day over the last 28 days" was false; the average runs from the first tap. Corrected |
| D-32 | "Progress" replaces "Adaptive Engine" in the caregiver menu: four areas, each with a this-week sentence, why it matters, and a 4-week chart. The engine page stays at `/dashboard/adaptive` |
| D-2 follow-up | 25 tablet tests checked the avatar by finding the child's name in its web address, which is the leak D-2 removed. They now check the local avatar |
