# V1 readiness audit — 2026-12-02

**Baseline.** `main` @ `5eef9d0f40c078e6edb67220537e50605fde5131`, inspected 2026-12-02 08:21 UTC. Fixes are on branch
`audit/v1-readiness-fixes` (head `b36dce3`, pushed; no PR, not merged). Environment for local evidence: macOS,
Node 20.19.0, PostgreSQL 17.11 (Postgres.app), Redis 7 local. CI evidence: GitHub Actions on this repository (CI ran
again from 2026-12-02 after the billing block was lifted).

**Evidence classes** (never upgraded without more proof): *E2E* verified end to end · *Int-mock* integration with
external parts mocked · *Unit* · *Impl* implemented, unverified · *Partial* · *Absent* · *Blocked* externally blocked.

## A. Executive summary

**Recommendation: Not ready for V1.**

- `main` does not build or start (P0-1). The fix (#296) is CI-verified on its PR, not merged.
- There is no staging or production environment, so no deployment, drill, monitoring or provider path has been
  verified outside a laptop or CI.
- Production shows **no BLM recommendations** by design until a qualified BCBA signs pairs
  (`release/blm-signoffs.json` is empty).
- Consent is a caregiver acknowledgement, not verified parental consent; legal review is open.

What genuinely works (locally, with tests): the caregiver/therapist authorization model, account deletion with
tombstones and restore re-application, the deterministic BLM pipeline and its gates, crisis write-before-deliver
ordering, assessment scoring (now server-authoritative), RAG annotation behind its flag, voice enrollment/consent
enforcement and the TTS proxy (mocked worker).

The path to **"Conditionally ready"**: merge #296 then the fix PRs; turn on branch protection with required checks; stand
up staging and run the drills and synthetics there; obtain signoffs, legal review of consent and the medical notice, and
a verified sending domain.

## B. System-by-system status

| System | Code | Integration verified | Deployment | Monitoring | Notes / blockers |
|---|---|---|---|---|---|
| Talk / AAC | Complete | Int-mock (tablet functional tests); synthetics 2026-11-25 on older code | Blocked (no env) | Impl | No service worker: the web app cannot cold-start offline (P2-3); depends on Capacitor packaging. AAC sidecar stores in memory (P2-2); keep `AAC_VIA_SERVICE` off. |
| BLM + recommendations | Complete | Unit + Int-mock + system tests (closed loop, Postgres) | Blocked | Impl | Signoffs empty → production withholds all (Blocked: BCBA). `displayed` is the submitted list, not display telemetry (P2-1). Prompt-dependency fixed (P1-7). |
| Caregiver plans, Next Step, outcome reports | Complete | Int-mock + lifecycle e2e tests (memory storage) | Blocked | Impl | Reports never count as completion (tested, package 6). |
| Therapist review | Complete | Int-mock + deletion system tests | Blocked | Impl | Review never edits plan/profile (synthetics check). |
| Crisis / safety notifications | Complete | Int-mock (27 route tests; delivery mocked) | Blocked | Impl | Order holds: dedupe slot → persist → deliver → async evaluation. Provider acceptance ≠ read. Copy fix #295. |
| Skill assessment | Complete | Unit + route + assessment-service tests | Blocked | Impl | Client scores no longer trusted (P1-5). assessment-service stores in memory (P2-2); keep `ASSESSMENT_VIA_SERVICE` off. |
| Auth, authorization, child data | Complete | Int-mock + system tests | Blocked | Impl | Therapist child creation fixed (P1-4). reCAPTCHA fail-open fixed (#290, merged). Consent: Blocked (legal). |
| Account deletion, restore, retention | Complete | System tests on Postgres (94–96 pass); restore drill local 3/3 | Blocked | Impl | Restore TZ fixed (#292) and all zone-less timestamps migrated (089). |
| Voice (enrollment + TTS) — **in V1** | Complete (worker code + proxy) | Unit (pytest 43 + 26 locally; #293 makes CI run them) + proxy tests with mocked worker | Blocked | Impl | Real inference, model hosting, device playback, latency: **not verified** (Blocked: hosted worker, devices). |
| RAG evidence annotation — **in V1** | Infrastructure complete, off by flag | Unit + Postgres system test; isolation guard passes | Blocked | Impl | No permission-cleared corpus (Blocked: source permissions, clinical tagging). Annotates only; never selects ideas (isolation CI check). |
| Monitoring / ops | Config present | Not verified with real traffic | Blocked | Impl | Drills: deploy-rollback and inbox-probe build the base branch, so they fail until `main` builds; backup-restore needs #291. |
| Playtime / Learn & Play — **not in V1** | — | Flag off in production by default (`isFeatureEnabled("learnAndPlay")`) | — | — | Not a blocker. |

## C. Issue register

| ID | Sev | Finding (file · root cause) | Impact | Status / evidence |
|---|---|---|---|---|
| P0-1 | P0 | `shared/behavior/feedbackContract.ts` lost `RecommendationLineage`, `EMPTY_RECOMMENDATION_LINEAGE` in the GitHub conflict merge `79acc2e` | `tsc` fails; ESM import fails at load, so the server, Docker build and drills fail | **Fixed** #296 (restores `aa2978c`'s file exactly; types derived from the lineage writers and `MemoryStorage`/DB readers). CI on #296: check-and-test and migrate-image (Docker) **pass**. Not merged. |
| P0-2 | P0 | `main` has no branch protection (`protected: false`; rulesets API 403 on this plan) | Merges without passing checks; P0-1 reached `main` this way while CI could not run | **Open** — owner: enable protection with required checks, or upgrade the plan for rulesets. |
| P1-1 | P1 | `test/system/account-deletion.system.test.ts`: drift guard had its own dual-key list (missing `therapist_reviews`); fixture wrote report `"x"` (violates `caregiver_outcome_reports_report_known`) | CI system-test red; deletion coverage incomplete | **Fixed** `d78f74d`: shared `DELETED_BY_CHILD_AND_THERAPIST`; valid report; new tests for reviews by child, by therapist, and cross-family isolation. System suite 94 pass locally. Deletion code unchanged. |
| P1-2 | P1 | `server/db.ts`, `auth-service/src/db.ts`: no pool `error` listener | Postgres ending an idle connection (57P01: restart, failover) **crashed the server** — observed live today | **Fixed** `4e0f34a`; red→green test on the real pool. |
| P1-3 | P1 | `scripts/drill-backup-restore.sh`: runner pg_dump 17 vs postgres:15 service (`SET transaction_timeout`) | Backup drill always red | **Fixed** in #291 `dae1ec5`; CI now uses pg_dump 15.20; local 3/3 PASS. Drill then stops on P0-1 in the PR merge ref. |
| P1-4 | P1 | `server/routes/registerAuthRoutes.ts` `POST /api/children` required only a session | A therapist could create (own) a child outside any caregiver link | **Fixed** `7960f72`; therapist 403 / caregiver 201 / anon 401; mutation-checked. |
| P1-5 | P1 | `shared/assessment/deterministicScoring.ts`: client domain scores kept for unanswered domains (or all, with no items); `computeSupportLevel` averaged 0 ("not assessed") | Any support level could be submitted; skipping a domain pushed a child toward Level 3 | **Fixed** `43dd1d1`: items only; 0 excluded; no items → 400 (monolith and assessment-service). |
| P1-6 | P1 | Zone-less timestamps (12 columns incl. `auth.*`): meaning depends on writer and reader | Wrong comparisons off-UTC (restore skip, session expiry, age checks) | **Fixed** #292 (restore) + `89de361` migration 089 (UTC read, re-runnable, down skips missing tables); guard system test; upgrade and fresh paths 96 pass. |
| P1-7 | P1 | `shared/behavior/patternDetection.ts` counted every `prompt_started` (one per prompt) against one `prompt_completed` per lesson | False `HIGH_PROMPT_DEPENDENCY` for children who finish multi-prompt lessons | **Fixed** `155ed52` (`blm-ruleset-10`): `promptIndex` on events, lesson unit, abstain on unclassified legacy events; multi-prompt / abandoned / interrupted / legacy tests. |
| P1-8 | P1 | Child tablet said "A grown-up has been notified" even when delivery threw | False assurance to a child | **Fixed** #295 (owner-approved wording; banned-copy rule). Not merged. |
| P1-9 | P1 | reCAPTCHA fail-open when the key was missing; v3 action unchecked; no captcha on reset mail | Abuse, sender reputation | **Fixed** #290 (merged). UI now shows load failures (`049b7a9`). |
| P2-1 | P2 | Lineage `displayed` = ids the page submitted at Apply | Not independent impression data | **Open**: needs a display event (route + table + deletion classification). |
| P2-2 | P2 | `aac-service/src/app.ts`, `assessment-service/src/app.ts` default to in-memory stores | Data loss on restart if the service flags are turned on | **Open**: keep `AAC_VIA_SERVICE` / `ASSESSMENT_VIA_SERVICE` off; deletion still refuses in AAC service mode (correct while data can live outside the monolith). |
| P2-3 | P2 | No service worker / precache | Web Talk cannot cold-start offline (V1 requirement) | **Open**: depends on Capacitor packaging (ADR-013) or a service worker; needs device tests. |
| P2-4 | P2 | `tablet_events.event_type` and ABC enums: no DB CHECK; ingest accepts any string | Types overstate guarantees | **Decision**: strict ingest would drop whole batches (Talk taps included) on client/server version skew. Memory storage now mirrors Postgres (`872e453`). |
| P2-5 | P2 | Dev server auto-starts a local Qwen launcher that installs a venv and downloads a model | Filled this machine's disk twice | **Open**: make it opt-in. |
| P2-6 | P2 | Port race in tests (`listen(0)` on all interfaces) | Flaky full runs | **Fixed** `a35cc87`; full suite 0 failures. |
| P2-7 | P2 | 1.72 MB main bundle | Load time on tablets | **Improved** `b36dce3`: 976 kB (−43%); child tablet stays in the main bundle. |
| P2-8 | P2 | Six source files over 800 lines (`shared/schema.ts` 2,377 …) | Maintainability | **Open**: splitting now conflicts with open PRs #295/#297 and this branch; do after they merge. |
| P2-9 | P2 | 28 `any` casts | Hidden type gaps | **Fixed** `2f4dacd` (0 left in non-test source). |
| P2-10 | P2 | Strategy registry reviewer names unbacked by records | Approval claims without evidence | **Owner decision** (records, or mark unreviewed; #298 makes CI flag auto-apply actions that lose backing). |
| P3-1 | P3 | 4 TODOs in Learn & Play scoring | — | Out of V1. |

## D. Changes on `audit/v1-readiness-fixes`

`f40cbc1` lineage (= #296) · `d78f74d` deletion system test · `7960f72` child creation role · `43dd1d1` assessment
scoring · `4e0f34a` pool error handler · `57a6cb3`, `155ed52`, `4eac35c` prompt dependency + ruleset 10 · `a35cc87` test
port race · `049b7a9` reCAPTCHA load failures · `2f4dacd`, `872e453` types / storage parity / case-10 event ·
`62a414c`, `89de361` migration 089 · `b36dce3` code splitting. Migration added: `089_timestamps_with_time_zone`
(+ down). New tests: create-child roles, pool error, RecaptchaV2, timestamps system test, prompt-dependency cases,
assessment refusal (monolith + service), therapist_reviews deletion.

Elsewhere today: #291 `dae1ec5` (drill pg version, pushed on owner's instruction).

## E. Test evidence

| Check | Where | Result |
|---|---|---|
| Unit suite (`vitest --exclude test/audit-probes/**`) | local, `audit/v1-readiness-fixes` before `b36dce3` | 5,906 passed, 16 skipped, **0 failed** |
| Client suites after code splitting | local, `b36dce3` | 695 passed |
| System suite (`vitest.system.config.ts`) | local PG 17: fresh (push + 089 migrations) and upgrade DB | 96 passed, 7 skipped, each |
| Backup/restore drill self-test | local PG 17 (#291 head) | 3/3 PASS |
| assessment-service tests | local | 9 passed |
| CI on #296 | GitHub Actions run on `f40cbc1` | CI success (check-and-test, migrate-image); deep: drills red only from base build / pg version |
| CI on `main` @ `5eef9d0` | GitHub Actions | CI red (check-and-test, migrate-image); deep red (4 jobs); Security green |
| Auth-service CI on audit branch | GitHub Actions `89de361` | success |

**Not run** (and why): Docker image build locally (Docker unavailable here; CI migrate-image covers it on #296);
voice inference (stopped the local model download when the disk filled); RAG against a real corpus (none cleared);
device, VoiceOver, Switch Control and zoom tests; load and latency tests; synthetics on today's code (last full run
2026-11-25: 40 pass, `voice_enrollment` blocked).

## F. V1 scope

Voice **is in V1**. RAG **is in V1** (evidence annotation only, off until a cleared corpus exists). Playtime and
Learn & Play are **not in V1** for now (flag off in production by default; code preserved).

## G. Release checklist

| Item | Pass/Fail | Evidence |
|---|---|---|
| `main` builds and starts | **Fail** | P0-1; fixed in #296, unmerged |
| Required checks enforced on `main` | **Fail** | P0-2 |
| CI green on `main` | **Fail** | run on `5eef9d0` |
| Production image builds | Pass on #296 only | migrate-image job |
| Migrations apply forward/back | Pass (local) | 089 up/down, fresh + upgrade |
| Deletion removes one family, keeps another | Pass (local system test) | P1-1 |
| Backup/restore drill | Pass local / pending CI | P1-3 |
| Deploy/rollback drill | **Fail** until `main` builds | CI log |
| BLM recommendations enabled in production | **Blocked** | no signoffs |
| Voice works on target devices | **Not verified** | — |
| Offline Talk cold start | **Fail** (web) | P2-3 |
| Verified sending domain | **Blocked** | sandbox sender (#291 adds the startup refusal) |
| Consent reviewed by counsel | **Blocked** | — |
| Staging environment with monitoring | **Absent** | — |

## H. External dependencies

- **Owner:** merge #296 first, then the fix PRs; enable branch protection; decide P2-4, P2-10; approve wording where noted.
- **Qualified BCBA:** sign BLM pairs and the evidence-map rows.
- **Legal:** consent mechanism (a caregiver acknowledgement is not verified parental consent), medical notice wording,
  data-processing disclosures, voice-data treatment.
- **Providers / infra:** a verified Mailgun domain with SPF/DKIM/DMARC; a hosted voice worker with model weights; staging
  and production environments (Postgres in UTC, Redis, observability stack).
- **Sources:** written permission for every RAG source; clinical tagging and evaluation scenarios.
- **Devices:** iPad (target) testing for Talk, offline relaunch, VoiceOver, Switch Control, zoom, audio playback.
