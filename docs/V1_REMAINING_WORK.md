# AuXel V1: remaining work, in order

_Decisions locked 2026-10-10; status updated 2026-10-13 (§0). The scope authority is
[`docs/v1_intel`](v1_intel), with the owner amendments in its §18. This document is the execution
order and the evidence each step needs._

A passing test suite, merged PRs or App Store acceptance are not release readiness. A step is
done only when its exit criterion has evidence.

**Reading `docs/v1_intel`.** Its §18 amendments override the sections they name, and the earlier
text was left as written. Where they disagree, the amendment wins:
- §10 excludes the Crisis Engine: **A-1 keeps it**, unchanged;
- §1 and §4 describe "supported Learn functions": **A-2 hides Learn**, with Playtime, in V1;
- §10 doesn't mention routines or assessment AI analysis: **A-3 and A-8 exclude them**;
- §4 doesn't require offline Talk: **A-4 requires it**, including cold start;
- §12 and §13: A-5 (Capacitor first), A-6 (branching), A-7 (RAG may ship off).

## 0. Status (2026-10-15)

Since the 2026-10-13 table below: #224, #225, #226, #227, #228, #229, #231, #234, #235 and #230 (the AUX-95 preview branch) are merged to `main`, with the first Playtime PRs (#196, #210, #214–#218, #221, #236, #237, #242, #243). Audit findings fixed in those PRs: Talk taps are queued per child; the assessment AI flag is read through the registry; account deletion has time limits, a fair sweeper, a second session revoke and a log line; the local object store is owner-only. **Not fixed:** account deletion does not remove a child's words from the Redis event stream or voice embeddings from voice-service; the container image cannot apply migrations; `main` was not re-verified as a whole after these merges. The table below is the 2026-10-13 state.

"Branch" means pushed with local CI green but no PR yet: opening those PRs is waiting on the owner
(`gh` isn't signed in here). Hosted CI still fails on every PR while the same jobs pass locally;
the cause is unconfirmed.

| Step | Done (evidence on the branch or PR) | Open |
|---|---|---|
| 0 | #197–#205 merged | #206, #207 and AUX-95 (in the #230 preview branch) open; hosted CI cause |
| 1 | VERIFY-7 (#208), MI-3 (#209); VERIFY-1, VERIFY-4, VERIFY-3, VERIFY-2 (migration 074) on branches | PRs for the four branches |
| 2 | Core support words (#224); VERIFY-6, `maximum-scale` removed (V1-5) and Talk on a failed profile load (V1-4) on branches | PRs; #227 also carries VERIFY-6 and V1-4 until they have their own |
| 3 | Feature registry and release manifest (#225); tablet Playtime release gate (#227); account deletion with durable object deletion (#228); SIGTERM drain (#226) | Dashboard and route gating beyond the tablet; build-time exclusion (undecided, `v1_intel` §13.1) |
| 4 | ADR-013 drafted (branch `docs/adr-013-native-ios-delivery`) | Capacitor spike: blocked until the owner runs `sudo xcodebuild -runFirstLaunch` |
| 5 | Talk tap queue acknowledgement rules, first in first out (#229); Talk never waits on the network (branch); Learn & Play outbox with quarantine (branch) | Offline cold start, which depends on Step 4 |
| 6–10 | Not started | 6 needs owner approval and a legal review; 8 no longer waits on D6 (permission recorded 2026-12-12) |

Outside V1 (development line): the Playtime world stack #210–#223 has its review fixes pushed;
PR #196 duplicates it. The dashboard shows recommendations under Analytics before the activity
logs (branch `feat/dashboard-analytics-recommendations`).

## 1. Decisions (locked 2026-10-10)

| Topic | Decision |
|---|---|
| Scope | `docs/v1_intel` + amendments A-1…A-8 |
| In V1 | Talk (always available, **offline including cold start**); the caregiver/therapist workflow (ABC logs, care plans, outcomes, journey, recommendations); the deterministic BLM; the heuristic support model; the instructional safety gate; the **Crisis Engine and banner**; native iOS via **Capacitor**; RAG once validated (may ship off) |
| Out of V1 (flag off, code kept) | Playtime **including Learn**; routines (one persisted model later; `/play/routine` frozen); sequential RL; the advanced data pipeline; assessment OpenAI analysis |
| Releases | Merge to `dev` behind flags (production defaults off); `dev` is promoted to `main`; at release candidate cut `release/v1.0` and tag it. Amends A-6: see `v1_intel` §18, A-9 |
| Process | **Tier A** (security, authorization, child data, record integrity): doc first, red test, mutation check in an isolated worktree, one file per commit. **Tier B**: small PR, red test where behaviour changes |
| Historical data | Untouched. Any production or staging inspection needs explicit authorization |
| Resolved | **D6:** Autism Speaks content permission granted 2026-10-19, citation required; recorded 2026-12-12 (`docs/rag/permissions/autism-speaks.md`) |

## 2. Verified defects (reproduced 2026-10-10)

The reproduction tests become each fix's red test.

| ID | Severity | Defect | Where |
|---|---|---|---|
| VERIFY-1 | High | A child-mode tablet locked to child A downloads sibling B's voice recording (200 + audio) | `server/routes/registerVoiceRoutes.ts` voice-sample GET (no child-mode pinning) |
| VERIFY-4 | High (privacy) | With `OPENAI_API_KEY` set, assessment free text (name, health details, school) is sent to OpenAI verbatim | `server/routes/registerAssessmentRoutes.ts` analyze |
| VERIFY-3 | Medium | A malformed cookie makes auth-service return 500 HTML with a stack trace instead of 401 JSON | `auth-service/src/http.ts` `parseCookie`, called outside `try` |
| VERIFY-2 | Medium | `enrollment_id` reaches a file path unvalidated (`../`, absolute paths) | `voice-service/main.py` `_enrollment_cache_path`; `shared/communicationBoard.ts` only trims it. Fixed on a branch: server-only, single-use ids (migration 074) |
| VERIFY-5 | Medium (data loss) | The Learn & Play trial outbox never deletes delivered records, never replays failed ones, and treats 404 as delivered | `client/src/lib/learn-and-play/offlineQueue.ts` |
| VERIFY-6 | Low | The tablet sends voice telemetry for children without voice consent (server rejects with 403) | tablet voice telemetry queue |
| VERIFY-7 | Low | AAC and assessment proxies serve non-JSON upstream bodies as `text/html` on AuXel's origin | `registerAacProxyRoutes.ts`, `registerAssessmentProxyRoutes.ts` |
| VERIFY-8 | Low (hardening) | The local object store doesn't keep keys inside its root (not reachable today) | `server/objectStore.ts` |
| MI-3 | Medium | Advisory lock and unlock can run on different pool connections, even with one instance | `server/storage/db/behavior.ts` |

## 3. Work queue (strict order)

Each step's exit criterion must hold before the next starts.

| Step | Work | Tier | Exit criterion |
|---|---|---|---|
| **0** | Merge the open queue: #197 (synthetics drift), #198–#204 (test fixes), #205 (Talk under the screen-time lock), #206 (routine completion writes no trials), #207 (this doc + `v1_intel`), AUX-95 (crisis delivery metrics). Find and fix why hosted CI fails: every job passes locally | — | All merged with green hosted CI |
| **1** | VERIFY-1 (audit every child-mode route that takes a `childId`), VERIFY-4 (flag, off), VERIFY-3, VERIFY-2 (64-hex only, app + voice service), VERIFY-7, MI-3 | A | Each reproduction test green; no High finding open |
| **2** | **All six** core support words (Help, Break, Stop, No, More time, All done) on Talk with Learn & Play off; no voice telemetry without consent (VERIFY-6); remove `maximum-scale=1`; Talk survives a failed profile load | B (A where auth) | Talk tests and synthetics green with Playtime off |
| **3** | Feature registry with production defaults (Playtime/Learn, routines, RL, pipeline, OpenAI analysis, RAG off; crisis on; invalid configuration never enables anything); route, navigation and API gating; build-time exclusion where `v1_intel` §13.1 requires; release manifest + tag procedure; **in-app account deletion** including every stored object; SIGTERM drain (MI-4) | A for deletion | One excluded and one included feature verified via UI, deep link and API; a deletion system test leaves nothing child-linked |
| **4** | iOS + offline ADR: Capacitor spike; native-container suitability (speech, VoiceOver, durable storage, offline cold start, background/resume); session auth in the app; configurable API base; queue acknowledgement rules. **Separate offline criteria:** the app opens offline / Talk UI usable / speech plays / taps queued. Speech failure never blocks a communication action | A for sync | ADR accepted, with a simulator build that launches, signs in and speaks |
| **5** | Offline Talk: cached board and profile, offline speech, durable tap queue. **Acknowledge only documented success; 404 is never success**; 400 goes to a counted failed store; 401 pauses; 5xx retries; single-flight replay; durable server idempotency (`client_event_id`). Same rules for the Learn & Play outbox, where **historical routine-generated trials (`routineSessionId`) are quarantined: not replayed, not deleted**, and remediation is an owner decision | A | Airplane-mode cold start passes; each offline criterion has its own test; the quarantine test passes |
| **6** | Foundations: product claims (including the "Diagnose" label); data governance (every child-data item, OpenAI, retention, deletion); **audience and child-privacy classification** (Kids Category, parental consent; qualified legal review); accessibility requirements; advisor and AAC review plans | B | Approved by the owner; the legal review is recorded |
| **7** | Heuristic support model (`v1_intel` §6): ADR (heuristic replaces sequential RL), BLM→heuristic interface, versioned deterministic rules with rule IDs, fallback, safety-gate validation | A | Same input gives the same output (tested); the gate rejects unsupported outputs |
| **8** | RAG evidence layer (`v1_intel` §7): D6 permission recorded; ADR, provenance, the §7.3 evidence contract, insufficient-evidence results, heuristic integration, a failure fallback that never touches Talk | A | §7.7 criteria; otherwise ships off |
| **9** | Release verification: synthetic journeys (offline Talk, lock, ABC → recommendation, crisis banner, cross-family refusal), axe checks, tablet viewports, Strix scan, build vs manifest | B | All green; Strix findings reproduced or rejected |
| **10** | iOS qualification: real iPhone and iPad (VoiceOver, text size, background, offline, upgrade), backup/restore and rollback drills, monitoring without child data, support owner, TestFlight, consented pilot, App Store submission of the verified build | — | Go/no-go recorded with evidence |

## 4. Deferred (post-V1; not blocking)

- **Routines**, built as one persisted, text-only model first:
  - photos only with deletion and orphan cleanup;
  - no timers at first;
  - a removed active step is never marked done;
  - recovery keyed by child + routine + version;
  - Talk usable through every routine failure;
  - routine state is never skill evidence.
- Learn & Play trial persistence.
- VERIFY-8, needed only with photos.
- MI-1, MI-2, MI-5, MI-6 (multi-instance; V1 runs one instance).
- Wave 3 schema ADRs (voice, personalization, analytics/crisis).
- Test coverage and test-tooling upgrades.
- Test-owner cleanups.
- AUX-90 safety review: no ML in V1.

## 5. Not authorized by this document

Each needs explicit approval:
- production or staging database inspection;
- historical data changes;
- deploys;
- TestFlight or App Store uploads;
- paid services, including any LLM provider;
- bulk ingestion of third-party content;
- deleting existing feature code.
