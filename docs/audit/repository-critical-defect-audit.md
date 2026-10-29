# AuXel V1 — Repository-wide critical defect audit (Workstream A)

**Read §9 first.** It gives the current status of every finding (2026-10-27) and adds the six auditors' reports. The
sections before it are the original record and are not edited.

**Status:** read-only audit, version 1 (2026-10-21). Six focused deep dives (authorization through indirect ids, release
gating, BLM sign-off and copy, rule effectiveness, crisis, RAG) were started by independent auditors and paused by a
usage limit; their results will be added as a dated addendum, not merged into this text. Until then those areas are
covered only as far as stated below.

**Baseline:** `integrate/v1-batch` (main + every open V1 branch, plus this batch's work), in an isolated worktree. Local
only: Postgres 18 (Postgres.app), Redis on loopback, no hosted CI, no staging. No production system was touched.

**Verdict:** **High-severity defects confirmed.** Two High (P1) defects were found and are fixed on `integrate/v1-batch`;
both are still present on `main` and `dev`. No P0 was found in the inspected scope. Release readiness cannot be fully
assessed: the six deep dives are pending, hosted CI has not run (plan 0.0), and nothing has been verified on staging or
a device.

| Severity | Confirmed | Of which fixed on `integrate/v1-batch` | Open |
|---|---|---|---|
| P0 | 0 | 0 | 0 |
| P1 | 2 | 2 | 0 on the branch (2 on `main`/`dev`) |
| P2 | 6 | 3 | 3 |
| P3 | 8 | 0 | 8 |

Evidence levels: E1 static (code read), E2 executed (a test or command ran and showed it), E3 adversarial (a negative or
failure-path run). Confidence follows the evidence: E1 alone is at most Medium.

---

## 1. P1 findings

### AUDIT-001 · P1 · Therapist invite tokens stored in clear
- **Confidence:** High (E1 + E2). **Status:** fixed on the branch (SEC-2, commits `d4cfc52`, `89641c4`); present on `main`/`dev`.
- **Where:** `server/phase4StorageCore.ts` `dbCreateTherapistInvite` (wrote `token: row.token`), the auth-schema
  shadow copy (`shadowInsert`), `server/storage/memory/behavior.ts`; column `therapist_invites.token` (NOT NULL, UNIQUE,
  `shared/identityTableColumns.ts:36`).
- **Invariant:** a bearer credential is never stored; child-data isolation.
- **Scenario:** anyone who can read `therapist_invites` (a backup, an export, a database user, a SQL read) takes a
  pending token and calls `POST /api/therapist/invites/accept`. For an invitee with no account, accepting **creates**
  the therapist account with the attacker's password and links it to the child; no sign-in is needed.
- **Why nothing stopped it:** acceptance compares `sha256(token)` with `token_hash` (`registerPhase4Routes.ts:298`); the
  clear copy was never needed and no test looked at the stored row.
- **Remediation (done):** the column holds `hash-only:<token_hash>`, which is not redeemable; the storage API no longer
  accepts the token. **Open:** rows written before the fix still hold clear tokens until they expire (≤ 30 days); a
  one-off scrub is an owner decision (`docs/backlog/SEC-2-therapist-invite-token-at-rest.md`).
- **Regression test:** `server/registerPhase4Routes.inviteTokenAtRest.test.ts` (fails when the token is stored again),
  `test/system/therapist-summary.system.test.ts` asserts the Postgres row.
- **Evidence on Postgres:** after the fix, 4 new rows `hash-only:`, 5 older rows still in clear (local test database).

### AUDIT-002 · P1 · A linked therapist cannot see any child who has a care plan (500)
- **Confidence:** High (E2). **Status:** fixed on the branch (`1252069`); present on `main`/`dev`.
- **Where:** `server/registerPhase4Routes.ts` `buildTherapistSummary`, `reviewDate: item.reviewDate ?? null`; schema
  `shared/behavior/phase4Schemas.ts` (`isoDateString`).
- **Invariant:** v1_intel §15.1 "therapist access works"; critical flow.
- **Scenario:** a family applies a suggestion (a care-plan item with a review date); their linked therapist opens the
  dashboard; `GET /api/therapist/children/:id/summary` answers 500 (ZodError: expected string, received Date).
- **Why nothing stopped it:** route tests run on MemoryStorage, where the value is not a `Date`; no Postgres test of the
  summary existed. Found by the therapist synthetic journey.
- **Regression test:** `test/system/therapist-summary.system.test.ts` (fails without the fix).

## 2. P2 findings

### AUDIT-003 · P2 · The signed-pairs gate fails open on an unexpected `AUXEL_ENV` value
- **Confidence:** High (E2). **Status:** open.
- **Where:** `server/behavior/signedPairs.ts` `signoffEnforced`; compare `shared/service-auth/policy.ts`
  `isProductionEnv` and `shared/featureRegistry.ts` `isProductionEnv`.
- **Invariant:** "signed pairs only" (non-waivable, plan R.8).
- **Scenario:** production runs with `NODE_ENV=production` and `AUXEL_ENV=prod` (a typo or a convention from another
  system). TLS and service policies treat it as production, feature flags use production defaults, but sign-off is not
  enforced: unsigned pattern→intervention pairs are shown and can be applied for real families.
- **Evidence (E2):** `npx tsx` against the three functions: `{NODE_ENV: production, AUXEL_ENV: prod}` → TLS policy prod
  `true`, feature prod `true`, sign-off enforced `false`, unsigned pair eligible `true`.
- **Remediation:** fail closed: enforce unless `AUXEL_ENV` is an explicit non-production name (`development`, `test`,
  `staging`, `local`); log an unknown value. Better, one shared production-detection function (three exist).
- **Regression test:** `AUXEL_ENV=prod` + `NODE_ENV=production` → unsigned pair ineligible; `staging` keeps labelling.

### AUDIT-004 · P2 · Changing the password leaves every other session signed in
- **Confidence:** Medium (E1; live reproduction in Workstream B). **Status:** open.
- **Where:** `server/routes/registerAuthRoutes.ts:277–291` (change password updates the hash only); compare reset
  password, which calls `sessionStore.deleteSessionsForUser`.
- **Scenario:** a caregiver who suspects someone else has their session changes the password; the other session keeps
  full access to the family's records. No rate limit on the current-password check either.
- **Remediation:** revoke the user's other sessions (keep the current one); apply `authRateLimit`.

### AUDIT-005 · P2 · Signing out leaves the child's queued Talk taps on the device
- **Confidence:** Medium (E1). **Status:** open; needs an owner decision.
- **Where:** `client/src/lib/clearLocalAccountData.ts` is called only from account deletion
  (`DeleteAccountSection.tsx:8`); the logout mutation (`client/src/hooks/use-auth.ts:67`) clears nothing.
- **Scenario:** on a shared browser, after sign-out, `localStorage` keeps `auxel_tablet_event_queue_v2:<childId>`
  (queued and failed taps), the active child, and the outbox databases.
- **Trade-off:** clearing at sign-out would delete taps not yet delivered (S5-1 guarantees they are not lost). Remedy:
  flush, then clear; or clear only delivered state. **TO CONFIRM: owner.**

### AUDIT-006 · P2 · The "AI consent" switch is a dead control
- **Confidence:** High (E1: no reader exists). **Status:** open; Learn & Play is off in V1.
- **Where:** `client/src/components/learn-and-play/AiConsentToggle.tsx` stores `…ai_consent` in `localStorage`;
  `git grep ai_consent|aiConsent` finds no other reader in client, server or shared code.
- **Scenario:** a caregiver turns consent off and believes AI use stops; nothing consults it. If any AI path under
  Learn & Play is enabled, consent is not enforced.
- **Remediation:** store consent server-side and enforce it at the AI call, or remove the control until it does.

### Fixed on the branch (found by the V1 journeys; present on `main`/`dev`)
- **AUDIT-007 · P2 · Therapist dashboard empty on a fresh load** (`TherapistDashboard.tsx`, selection read once before
  the children loaded). Fixed `fc6adf6`; `TherapistDashboard.test.tsx`.
- **AUDIT-008 · P2 · Gated `/play` link is a dead end for a child** (V1, Learn & Play off: no way back to Talk on a
  locked tablet). Fixed `bf569ba`; `LearnAndPlayUnavailable.test.tsx`; `release.v1_exclusions` synthetic.
- **AUDIT-009 · P2 · Disposable sweep compared a timezone-less timestamp with a UTC date** (`created_at` vs a JS `Date`;
  a just-created signup account looked hours old). Fixed `5fdfe7a` before release; the same pattern may exist elsewhere:
  **unverified**.

## 3. P3 findings (open)
| ID | Finding | Where | Remediation |
|---|---|---|---|
| AUDIT-010 | The Mailgun stored-message fetch sends the API key to the URL in the (signed) webhook payload with no host allowlist, no redirect refusal and no timeout | `server/mail/…` `retrieveMailgunStoredMessage` | Allow only Mailgun API hosts; `redirect: "error"`; a deadline |
| AUDIT-011 | Validation messages can echo user input into logs: routes return `err.errors[0].message` on 400 and the log keeps an error's `message`; Zod enum messages quote the received value | `server/http/responseLogPreview.ts`, auth and other routes | Log a fixed message per status, or strip values |
| AUDIT-012 | System and integration suites skip themselves without `DATABASE_URL` / Redis and nothing fails the job on skips | 28 test files; `.github/workflows/ci-deep.yml` | Assert zero skipped in the system job |
| AUDIT-013 | The test inbox is readable by any signed-in user outside production (reset codes of other accounts on staging) | `server/routes/registerMailRoutes.ts:121–166` | Operator-only access (known S3-3 F6) |
| AUDIT-014 | Crisis transitions answer 400/404 before the role check, so any signed-in user can learn which event ids exist | `server/registerPhase4Routes.ts` `transition` | Check the role and ownership before body and existence |
| AUDIT-015 | A synthetic household's banner says "Email: sending…" although its emails are suppressed (0 sent, verified) | crisis delivery summary | Show "not sent: synthetic" |
| AUDIT-016 | A therapist's sidebar shows caregiver links (Launch Tablet, Configuration, Test Inbox); the server refuses the actions | `DashboardLayout.tsx` | Role-based navigation |
| AUDIT-017 | Assessment AI analysis has no request deadline (off in production) | `registerAssessmentRoutes.ts:308` | `AbortSignal.timeout` |

## 4. Release blockers that are not code defects
- Hosted CI has not run since 2026-10-15 (plan 0.0, needs `gh auth login`).
- `check:blm-evidence`: 20 problems: the gate registry approves strategies whose evidence-map rows have no BCBA
  sign-off (needs the BCBA, 2.1b/2.1s). In production the signed-pairs gate shows nothing unsigned (see AUDIT-003 for the
  one way it does not).
- BLM-wall checks fail: C-2 changed walled files without the exception file (plan 0.1, owner fills `approvedBy`).
- `check:conformance`: 140 API paths without a matrix row (plan 1.2).
- Lint: 1,850 pre-existing errors repo-wide (CI lints changed files only).

## 5. Hypotheses checked and not confirmed (falsification record)
| Hypothesis | Result | Evidence |
|---|---|---|
| espeak-ng option injection through a Talk word (`-w/path` writes a file) | **Not exploitable** | `prepareSpeakableText.ts` strips leading non-word characters before `g2pWord`; `execFile` with an argument array (no shell) |
| CSRF through a state-changing GET | **None found** | Session cookie `SameSite=Lax`, `httpOnly`; no GET handler writes (route scan; two hits were neighbouring POSTs); no CORS middleware |
| Mailgun webhook forgery or replay | **Protected** | HMAC-SHA256 with `timingSafeEqual`, timestamp skew limit, single-use token claim in Redis |
| Unauthenticated service endpoints | **Protected** | aac-service and auth-service guard all of `/v1` with the service token as middleware; rule effectiveness uses a constant-time operator token and answers 404 otherwise |
| Adaptive engine reaches an LLM (ADR-004) | **No path** | `shared/adaptive/llm.ts` holds schemas only; no runtime import. The only model call is assessment analysis, off in production (A-8) |
| Production database without verified TLS | **Refused** | B4 tests and the TLS drill against real TLS-only Postgres (merged, `test/system/database-tls.system.test.ts`, `scripts/drill-db-tls.sh`) |
| Secrets committed to history | **None found for the scanned formats** | `git log -p -G` for AWS, OpenAI, private keys, Slack, GitHub, Mailgun key formats: 0 added lines. Not a full secret scan |

## 6. Coverage
| Surface | Inspected | Executed | Gaps |
|---|---|---|---|
| Route inventory | 150 routes across monolith, aac-service, auth-service; guard scan | — | Object-level authorization per route: deep dive pending; live sweep in Workstream B |
| Sessions and auth | login, logout, change/reset password, cookie flags, service tokens | unit + system tests (existing) | Session expiry and revocation live: Workstream B |
| Invites | create, accept, storage | SEC-2 tests, Postgres check | Who may be invited: owner policy |
| Webhooks | Mailgun | — | — |
| Telemetry | log allowlist, metric labels (4.4), collector scrubber (3.7) | label check, real collector | Span attributes; Loki retention |
| Client storage | all `localStorage`/`sessionStorage`/IndexedDB uses | — | Capacitor storage: not built |
| BLM gate | signed pairs, production detection | E2 probe | Deep dive pending |
| Deletion | S3-3/S3-4 code paths (read), synthetic deletion journey | journeys + system tests | Restore drill on a real backup |
| RAG, crisis, rule effectiveness, gating | partly (journeys) | crisis and gating journeys | Deep dives pending |
| CI integrity | conditional skips, system job services | — | Hosted CI |

**Not inspected in this version:** voice-service (Python), inference-service, mlplatform, assessment-service internals,
Capacitor (not built), Redis stream retention beyond the existing test.

---

## 7. Stage 4 — remediation status after Workstream B (added 2026-10-21; the findings above are unchanged)

| Finding | Live reproduction (Workstream B) | Status | Regression test |
|---|---|---|---|
| AUDIT-001 | — (fixed before the audit) | Fixed on the branch; old rows await the owner | `server/registerPhase4Routes.inviteTokenAtRest.test.ts` |
| AUDIT-002 | Yes (therapist synthetic) | Fixed on the branch | `test/system/therapist-summary.system.test.ts` |
| AUDIT-003 | Yes (E2: three detectors disagree for `AUXEL_ENV=prod`) | **Fixed (E2E-010)**, uncommitted | `server/behavior/signedPairs.test.ts` |
| AUDIT-004 | **Yes** (the second session stayed signed in after a password change) | **Fixed (E2E-009)**, uncommitted | `server/routes/registerAuthRoutes.changePassword.test.ts` |
| AUDIT-005, AUDIT-006 | Not reproduced live | Open: owner decision / off in V1 | — |
| AUDIT-007, AUDIT-008 | Yes (journeys) | Fixed on the branch | `TherapistDashboard.test.tsx`, `LearnAndPlayUnavailable.test.tsx` |
| AUDIT-010 … AUDIT-017 | Not reproduced live | Open (P3) | — |
| **AUDIT-018 (new, found live)** · P1 | **Yes (E3):** 15 wrong passwords with a rotating `X-Forwarded-For` were never limited; a pinned address was locked out | **Fixed (E2E-011)**, uncommitted: the limiter keys on `req.ip` | `server/security/rateLimit.forwardedFor.test.ts` |
| **AUDIT-019 (new, found live)** · P1 | **Yes:** crisis alert and invite emails were not sent with SMTP (only Mailgun) | **Fixed (E2E-007)**, uncommitted | `server/crisisEmail.transport.test.ts` |
| AUDIT-020 (new) · P2 | Yes: the auth limit counts successes (shared 10 per 15 min per address) | Open: policy decision | — |
| AUDIT-021 (new) · P2 | Yes: no per-account lockout after wrong passwords | Open: needs a policy and schema | — |

Updated counts (original + new): P0 0 · P1 4 (all fixed on the branch) · P2 8 (4 fixed) · P3 8 (0 fixed).

---

## 8. Stage 5 — findings from the V1 runs (added 2026-10-22; the findings above are unchanged)

Runs: the unit suite (5,447 pass), the Postgres system suite (87 pass, 7 TLS-drill skips), every item's own tests, the
synthetic catalog against the local integration app (33 pass, 2 fail, 4 blocked), and one manual case on `dev`
(8df1838) with its own fresh Postgres. Features are named F1–F11 as in the V1 plan.

| ID | Sev | Finding | Evidence | Status |
|---|---|---|---|---|
| AUDIT-022 | P1 | **A locked tablet reads and writes a sibling's records on `dev`** (F1, F9). Naming a sibling's id returned that child's profile and adaptive state; writes landed on the sibling (profile avatar, ABC entry, session log, Talk tap, adaptive events); a request naming no child went to the caregiver's first child | E3, manual case on `dev` with per-table Postgres counts before and after (the pinned child: no rows; the siblings: every write) | `integrate/v1-batch` has the default-child half (AUTHZ-1 F-6) and answers for the pinned child; the refusal (VERIFY-1, `fix/verify-1-child-mode-pinning`) is not merged anywhere. Awaiting the owner's manual check |
| AUDIT-023 | P1 | **The child's help signal is refused on a locked tablet on `dev`** (F1, F8): `POST /api/crisis/child-signal` answered 403 "Not available while a child is using this tablet" | E2, same manual case | Fixed on `integrate/v1-batch` (1.7a, `9c0861a`); present on `dev` and `main` |
| AUDIT-024 | P1 | **The child's name is sent to a third party** (F1, F9): the fallback avatar is `https://api.dicebear.com/7.x/bottts/svg?seed=<child name>`, loaded on the tablet and dashboards; the host is not on the egress allowlist. When it timed out, the Talk and SOS journeys failed | E2, Playwright trace (`net::ERR_CONNECTION_TIMED_OUT` for `api.dicebear.com/...seed=Child%20SU-012`); `client/src/components/child/AvatarPicker.tsx:40,44`; same code on `dev` and `main` | Open. Fix: bundle the avatars; decide on Google Fonts (also not allowlisted). Include in the legal review (6.2) |
| AUDIT-025 | P2 | **Fixes recorded as merged that were not in the code**: V1-5 (pinch-zoom) and VERIFY-3 (malformed cookie → 500 with a stack trace) | E3, live reproduction of both before the fix | Fixed on the branch, staged, uncommitted; VERIFY-1 is the same case (AUDIT-022). Process: a "merged" claim needs the commit on the target branch |
| AUDIT-026 | P2 (release) | **RAG is not connected** (F5): nothing calls `retrieveEvidence`, `annotate` or `isRagEvidenceEnabled`; no ingestion command; `PostgresEvidenceIndex` and the evidence-feedback Postgres storage have no tests. Turning `ragEvidence` on changes nothing, so none of the V1 RAG criteria can be proven | E1 (import scan) + E2 (RAG tests: 29 pass, all on in-memory code) | Open: P5.6/P5.7, which are in the ledger but not on the board |
| AUDIT-027 | P2 | **The evidence-feedback endpoint is open while RAG is off** (F7): `POST /api/behavior/evidence-feedback` has no `ragEvidence` check and accepts any well-formed passage id (not checked against `rag_chunks` or what was shown); marks feed the daily weights job | E1, `server/routes/registerEvidenceFeedbackRoutes.ts` | Open. Weights do not reorder anything yet, so impact is low today |
| AUDIT-028 | P2 | **A suggestion's "Do this" cannot be done in V1** (F4): "Use a transition visual before changes" (first-then or countdown) links to Configuration; no first-then, countdown or visual-schedule tool exists in the client | E1, client search; `shared/behavior/interventionCatalog.ts` | Open: audit all 10 interventions' destinations (plan H2) |
| AUDIT-029 | P3 | Release gating (3.10) changed five behaviours with no test of their own: `/play` gated, no "Launch Play" entry, Configuration hides Playtime, `/api/playtime/settings` 404 with Learn & Play off, the `ragEvidence` reader | E1, the 3.10 branch adds no test files; only the manifest check and the `release.v1_exclusions` journey cover them | Open (plan B.4) |
| AUDIT-030 | P3 | Two data-gap patterns (`ENGAGEMENT_GAP`, `INTERACTION_DATA_GAP`) map to no intervention, so detecting them gives the caregiver no guidance | E1, `shared/behavior/interventionRules.ts` | Open: clinician decision (plan H3) |

Not defects, recorded for the owner: production shows no BLM suggestions until a BCBA signs pairs (`check:blm-evidence`
20 problems, two rows at "Emerging" strength that A-12 cannot sign); ADR 016 and the RAG content policy are awaiting
approval; ledger RC mode fails all 48 criteria at this commit (nothing has hosted-CI proof).

Updated counts (all stages), listed by id so they can be checked:
- P0: none.
- P1 (7): 001, 002, 018, 019, 022, 023, 024. Fixed on the branch: 001, 002, 018, 019, 023. Open: 022 (the refusal), 024.
- P2 (13): 003, 004, 005, 006, 007, 008, 009, 020, 021, 025, 026, 027, 028. Fixed on the branch: 003, 004, 007, 008,
  009, and 025's two fixes (staged). Stage 4's "P2 8" left out AUDIT-009.
- P3 (10): 010–017, 029, 030. None fixed.

---

## 9. Where every finding stands (2026-10-27), and the six auditors' reports

All status here is local (L1). "Fixed" means fixed and tested on `integrate/v1-batch`, uncommitted. Nothing is fixed
on `main` or `dev` until D-5 merges. Every open item is a row on `release/v1-execution-board.json`.

### 9.1 Findings from sections 1–8
| Finding | Now |
|---|---|
| AUDIT-022 (a locked tablet reads and writes a sibling's records on `dev`) | Default-child half fixed on the branch. The refusal (VERIFY-1) still has to merge: **open, D-5** |
| AUDIT-023 (the help signal refused on a locked tablet on `dev`) | Fixed on the branch; reaches `dev` with D-5 |
| AUDIT-024 (child's name sent to a third party in the avatar address) | **Fixed (D-2):** avatars and fonts bundled; zero outside requests |
| AUDIT-025 (fixes recorded as merged but not in the code) | **Fixed:** V1-5 and VERIFY-3 are in the code, with tests |
| AUDIT-026 (RAG not connected) | **Still true, by owner decision:** waits for permission or the first BCBA sign-off (D-30, P5.*) |
| AUDIT-027 (evidence feedback open while RAG is off) | **Fixed (RAG-F1)** |
| AUDIT-028 (a "Do this" that can't be done) | **Fixed (H2):** offline steps say "Do this with your child, away from the app." The visual-schedule tool waits on A-16 (D-16) |
| AUDIT-029 (gating fixes without tests) | **Fixed:** five tests, one per fix |
| AUDIT-030 (two data-gap patterns give no guidance) | **Open:** needs a BCBA (D-29) |

### 9.2 The six auditors' reports (received 2026-10-23)
| Area | Finding | Now |
|---|---|---|
| Indirect-id authorization (1.7a) | F-A: an expired therapist still got crisis emails | **Fixed (D-9)** |
| | F-B: the Play-comm sibling send | Low priority: Learn & Play is off in V1 |
| | F-C, F-D: missing exact-message and allow-case tests | **Open (D-22)** |
| Release gating (3.10) | F1: nothing reads `ragEvidence` | Route fixed (RAG-F1); weights job still runs: **open (D-21)** |
| | F2: `AUXEL_ENV=production` not treated as production | **Fixed (D-12)** |
| | F3: no tests for the gating fixes | **Fixed** |
| | F5: AAC inference flags outside the feature registry | **Open**, low priority |
| BLM sign-off and copy (2.1, 2.3, 2.4) | F1: the ABC Log showed refused suggestions | **Fixed (SIGN-2)** |
| | F3: a "revoked" field was ignored | **Fixed (D-11)** |
| | F5: gaps in the banned-word list | **Open**, low priority (with a BCBA) |
| | F7: the sign-off packet shows no "what changed" | **Open**, low priority |
| | F10: the adherence count included hidden ideas | **Fixed (D-31):** the caregiver sentence counts only visible ideas; the server figure is unchanged |
| Rule effectiveness (2.2) | F1: a hidden week could be worked out by subtraction | **Open (D-20)** |
| | F2: the job never runs at startup | **Open (D-20)** |
| | F3: surviving mutants M2, M3, M5, M9 | **Open (D-20)** |
| | F5: no database-level insert-only guarantee | **Open**, low priority |
| Crisis (2.5, 1.3c) | F1: "Get help" failed on a new alert | **Fixed (D-3)** |
| | F2: a newer alert hid a critical one | **Fixed (D-4)** |
| | F3: the SOS's own engine alert was never delivered | **Fixed (D-8)** |
| | F4–F6, F8: retry claims, reminders as rows, failures before a row, job alerts | **Open (D-19)** |
| | F10–F15: smaller proof gaps | **Open (D-22)** |
| RAG | F1: not connected | Waiting, by owner decision (D-30) |
| | F2: rate-limit race | **Open**, low priority |
| | F3: arbitrary passage ids accepted | Lands with P5.6/P5.8 (needs the shown set) |
| | F4: isolation guard can be bypassed | **Open**, low priority |
| | F5: Postgres index untested | **Open**, with P5.6 |
| | F6: re-ingest keeps old text | **Open**, low priority |
| | F7–F12 | **Open**, low priority |

### 9.3 Found this round (2026-10-27)
| Finding | Now |
|---|---|
| Crisis alerts told caregivers to "call 911", even on "A pattern worth a look" | **Fixed (D-33):** the line is now "AuXel is not an emergency or monitoring service." |
| A pattern alert didn't say which pattern | **Fixed (D-33):** it names each pattern in plain words |
| "Email: sending…" shown for an email that would never be sent (synthetic households) | **Fixed (D-33):** "Email: not sent" |
| Caregiver screens used clinical terms ("antecedent", "escape behavior", "regulation mode", "adherence") | **Fixed (D-31):** goal wording v1.1.0. **Still open:** a BCBA review of that wording, and the learner-journey and weekly-plan blocks (D-35) |
| The learner journey said "taps per day over the last 28 days" for an average that starts at the first tap | **Fixed (D-31)** |
| The adaptive engine's choice limit, density and sensory settings never reach the Talk board | **Open (D-34):** owner decision |
| The ABC time was always the time of saving, and the server accepted any date | **Fixed (D-14)** |
