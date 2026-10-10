# AuXel V1: remaining work and roadblocks

_Status as of 2026-10-09. Source: the Phase 0 read-only investigation (evidence in
`docs/backlog/V1-1-*.md` and `V1-2-*.md`), against `origin/main` @ `a6e4ce5`._

This document lists what still has to be built, decided or verified before AuXel V1 can go to a
pilot and then the App Store. Each item names the problem, the evidence, the smallest safe fix,
and how we'll know it's done.

A passing unit suite is not release readiness. Nothing here is marked done without the evidence
named in its acceptance criteria.

## 1. Where things stand

| Area | Status | Evidence / note |
|---|---|---|
| Talk under the screen-time lock | **Partially verified** | V1-1: 5 unit tests (red on `a6e4ce5`), a mutation check, and the synthetic journey's steps all pass. No device check yet |
| Talk under other restricted states; core words | **Failed** | Break, Stop, More time and All done only work with Learn & Play on (§3, item R6) |
| Routine persistence | **Failed** | No table, storage or API. The routine lives in the URL |
| Routine data integrity | **Fixed, pending merge** | V1-2: Finish no longer posts trials or awards stars |
| Offline sync (trial outbox) | **Failed** | Queue never empties; replay never runs; failed trials are lost |
| Learn & Play trial persistence | **Failed (deferred)** | Server memory only; see the decision in §2 |
| Authorization / child isolation | **Partially verified** | Route tests exist. Open gap: voice-sample read in child mode doesn't pin the child |
| Privacy | **Failed / Blocked** | Assessment notes can go to OpenAI; no account deletion; no data-governance doc |
| Accessibility | **Unverified** | No axe or similar; `maximum-scale=1` blocks pinch-zoom |
| Error recovery | **Unverified** | No journey covers save failures or reconnects |
| Synthetic journeys | **Partially verified** | 26 pass on the SYN-1 branch; none cover routines; pre-existing console errors on `main` (§3, R15) |
| Device-level checks | **Unverified** | None done |
| Native iOS / App Store | **Blocked** | No native project exists |
| User validation | **Unverified** | No participants yet |
| Release control | **Failed** | Only one runtime flag; no registry, manifest or build-time exclusion |

**Readiness today:**
- **Engineering:** not ready.
- **Pilot:** not ready.
- **App Store:** blocked.
- **Commercial:** not assessed.

## 2. Decisions

### Already decided

| Topic | Decision |
|---|---|
| Screen-time counter | Keeps measuring all tablet time; caregiver copy says Talk stays available (V1-1, D-1) |
| Historical data | Left alone. Inspecting production or staging for routine-created ledger rows needs explicit authorization first |
| Routine completion | Records no skill trials, stars, world unlocks or rewards (V1-2) |
| Routine plan changes | Applied only at the child's next explicit tap, behind a neutral "Your plan was updated — ready?" card |
| Routine photos | In V1 at minimum surface: one strict upload path, a magic-byte check, server-built keys, client downscale only |
| Playtime routine (`/play/routine`) | Not retired; it stays on the dev line |
| Adaptation | No sequential RL in V1; a deterministic, versioned heuristic rule set instead |
| Routine placement | Caregiver Routines page in the dashboard below Analytics; child sees a routine panel inside Talk |
| Core words | Fix the existing Break, Stop, More time and All done controls; no new tiles |
| **Learn & Play trial persistence** | **Not required for V1. Can wait until after routines land.** Tablet Learn lessons write session logs and `PROMPT_COMPLETED` adaptive events, which are already stored in the database. Learn & Play trials come only from Playtime activities (`ActivityPlay`, `LocationEnvironment`), which `docs/v1_intel` excludes from V1. Since V1-2, routines don't write trials. Required only if Playtime activities ship |

### Still needed (each blocks the items named)

| # | Question | Conflict | Blocks |
|---|---|---|---|
| D1 | **Which document is the V1 scope authority?** | `docs/v1_intel` (untracked) defines V1 as the caregiver workflow (ABC logs, care plans, BLM, heuristic model, RAG) and doesn't mention routines. The execution plan defines V1 as Talk + persistent routines + interruptions | R7–R10, R12, R13 |
| D2 | **Learn without Playtime** | `docs/v1_intel` keeps "supported Learn" and excludes Playtime, but on the tablet they share one tab (`ChildTablet.tsx` `effectiveVisibleModes`). Excluding Playtime as it stands also removes Learn | R11 |
| D3 | **Crisis Engine** | `docs/v1_intel` excludes it; project rules keep safety capabilities unless a dependency and safety review approves removal. Crisis evaluation runs on every tablet event and ABC write | R14 |
| D4 | **RAG's role** | `docs/v1_intel`: RAG evidence is an input to the heuristic's recommendation choice. Execution plan: RAG is caregiver retrieval only and never feeds heuristics | R13 |
| D5 | **Release branch and PR flow** | No `v1` branch exists; `gh` isn't signed in on the dev machine, so PRs are opened from compare links | R1, R5 |
| D6 | **Autism Speaks content permission** | Their terms and access method must be confirmed before any ingestion | R13 |

## 3. Roadblocks and remaining work, in priority order

Each item is one reviewable PR unless noted. Every PR follows the house rules:
- the doc goes first, then a failing test, then the fix;
- one file per commit;
- the full unit suite and typecheck, plus system tests for database changes and synthetics for UI
  flows.

### R1. Merge V1-1 and V1-2
- **Branches (pushed, not merged):** `fix/v1-talk-under-screen-time-lock` and
  `fix/v1-routine-completion-no-skill-data`. Both apply cleanly to `a6e4ce5`.
- **Done when:** both are reviewed and merged, the full unit suite stays green, and the
  screen-time synthetic journey passes in CI once R15 lands.

### R2. Offline trial outbox (data loss)
- **Problem:** `client/src/lib/learn-and-play/offlineQueue.ts`:
  - never deletes a record;
  - `replayOutbox` has no caller;
  - a 404 counts as success;
  - any other failure stays queued forever.

  A real game trial that fails to send is silently lost, and device storage grows without
  bound.
- **Fix:**
  - delete only after a 2xx;
  - move 400/404 to a counted failed store, never dropping them silently;
  - keep 401 and 5xx for retry, pausing on 401 until sign-in;
  - replay on `online`, at start-up and when the app becomes visible, with a single-flight lock.

  The server already dedupes durably on the world ledger.
- **Done when:** tests cover successful replay and cleanup, transient failure, permanent
  failure, auth recovery, duplicate delivery, overlapping replay, reload and queue growth.
- **Note:** lower priority if Playtime doesn't ship in V1 (the queue only serves Playtime
  activities), but it's a defect on the dev line either way.

### R3. Assessment analysis sends caregiver notes to OpenAI
- **Problem:** `POST /api/assessment/analyze` (`server/routes/registerAssessmentRoutes.ts`
  ~l.291-348) sends scale answers and free text to `gpt-4o-mini` whenever `OPENAI_API_KEY` is
  set, and stores the summary. The only gate is whether the key exists.
- **Fix:** an explicit flag that defaults off in production; the deterministic summary when it's
  off; the decision recorded in the data-governance doc (R16).
- **Done when:** with the flag off, no outbound request is made (tested); the production default
  is off.

### R4. In-app account deletion (App Store requirement)
- **Problem:** accounts can be created, but there's no way to delete one. Apple requires in-app
  account deletion when account creation is offered.
- **Fix:** a caregiver-initiated deletion that cascades through child profiles, logs and
  object-store media (voice samples, routine photos), following the retention rules.
  - Doc and design review first.
  - Re-authentication and confirmation required.
- **Done when:** a system test proves every child-linked row and stored object is gone or
  anonymised per policy, and therapist links are revoked.

### R5. Minimal release control (`docs/v1_intel` Part II)
- **Problem:** the only runtime flag is `ENABLE_LEARN_AND_PLAY` (plus `VITE_*`). There's no
  feature registry, production defaults, manifest or build-time exclusion, so a V1 subset can't
  be shipped reliably.
- **Fix:**
  - a central feature registry (server and client) whose production defaults are explicitly off
    for unreleased features, and where missing or invalid configuration never enables anything;
  - a per-release manifest file;
  - route and navigation gating;
  - backend authorization kept independent of client visibility.
- **Done when:** one unreleased feature is shown to be unreachable (UI, deep link and API) and one
  approved feature is shown to be reachable, both end to end; the manifest is recorded with the
  build.

### R6. Core support words without Learn & Play (U3)
- **Problem:** FastSupportTray, header Break/Stop and NeutralStopOptions depend on the Learn &
  Play flag or on `/api/play-comm`, which returns 404 when it's off. NeutralStop's `close_app`
  goes to `/welcome`, which isn't child-safe.
- **Fix:** show the existing support row on Talk whatever the flag says; speak the word and log it
  through `onLearnerSupport`; neutral Stop options after Stop; `close_app` stays in child mode.
  Playtime surfaces stay gated.
- **Done when:** with the flag off, each word is visible, speaks and logs; no `/api/play-comm`
  call; with the flag on, behaviour is unchanged.

### R7. Routine persistence (U4); needs D1
- **Fix:**
  - a `routines` table (ordered steps as validated JSON, `version` column), migration 073;
  - `IStorage` with database and memory implementations and parity tests;
  - caregiver CRUD with `assertChildAccess`;
  - a child-mode read endpoint pinned to the session's child;
  - idempotent create (`clientRequestId`);
  - version-checked update, where a retry that already landed returns 200 and only a real
    concurrent edit returns 409;
  - `mediaId` ownership checked on write.
- **Done when:** a system test shows create → reopen with a fresh storage → edit → conflict →
  delete; cross-family and sibling access are refused.

### R8. Caregiver Routines page (U5); needs R7
- **Fix:**
  - `/dashboard/routines`, below Analytics, outside the Learn & Play gate;
  - starter templates;
  - add, remove and reorder steps with keyboard-accessible controls;
  - visible save state with Retry;
  - unsaved edits kept until saved;
  - a clear conflict message.
- **Done when:** create, save, reload, edit, a failed save then retry, and a conflict all pass in
  tests and in a synthetic journey.

### R9. Routine panel inside Talk (U6); needs R6 and R8
- **Fix:**
  - a pure state machine: no advance without a tap; Break pauses; Stop shows neutral options;
    More time extends the timer;
  - plan updates applied only at the next tap behind the "updated — ready?" card;
  - the step position kept safely on the device (losing it only restarts at a step and never
    creates a record);
  - a label-only fallback when a photo is missing.
- **Done when:** Talk works in every routine state; no trials, stars or success/failure labels;
  the interruption, reload and plan-change tests pass.

### R10. Routine photos (U7); needs R7
- **Fix:**
  - one upload path (base64 JSON, jpeg/png/webp, magic-byte check, 2 MB after decoding);
  - server-built keys under `routine-media/{childId}/`;
  - a `routine_media` index;
  - reads check child access and child-mode pinning;
  - client downscale only.
- **Done when:** a wrong type or forged bytes give 400, oversize gives 413, cross-family and
  sibling reads are refused, and the key ignores client input.
- **Also:** fix the voice-sample sibling read (same class of bug) in its own PR.

### R11. Split Learn from Playtime on the tablet; needs D2
- **Problem:** one "Playtime" tab holds both lessons and games.
- **Fix:** give lessons their own entry point that doesn't depend on Playtime, so Playtime can be
  excluded by release control (R5) without removing Learn.
- **Done when:** with Playtime disabled, lessons still work and Talk is unaffected.

### R12. Heuristic support model (U12); needs D1 and D4
- **Fix:** a small, versioned, deterministic rule set (`RULESET_VERSION`) with a rationale per
  rule, using only explicit inputs (caregiver configuration, recorded events and, per D4, BLM
  outputs and RAG evidence). Suggestions go to caregivers for accept/edit/dismiss; nothing is
  applied automatically to the child.
- **Done when:**
  - identical inputs give identical outputs (tested);
  - boundary and interruption tests pass;
  - guards prove no rule hides Talk, writes trials or imports an LLM;
  - "no recommendation" is a valid output.

### R13. Bounded RAG (U13); needs D1, D4 and D6
- **Fix:**
  - an ADR first;
  - a governed source registry (URL, date, permission status, reviewer, evidence quality,
    perspective);
  - Autism Speaks as one reviewed source, not the sole authority;
  - offline ingestion with provenance;
  - caregiver-only retrieval (refused in child mode);
  - structured evidence records (the `docs/v1_intel` §7.3 contract);
  - abstain when evidence is insufficient;
  - no identifying child data sent to any external model.

  Extractive retrieval (no LLM) comes first; any LLM summary needs separate provider and cost
  authorization.
- **Done when:**
  - grounded answers cite real passages;
  - unsupported questions abstain;
  - conflicting sources are shown;
  - a retrieval outage doesn't affect Talk or caregiver records;
  - RAG can't change rules, scores or the care plan.

### R14. Crisis banner without the Crisis Engine; needs D3
- **Fix:** if the Crisis Engine is excluded, define the banner's V1 data source or make it a
  manually triggered workflow, after a dependency and safety review of crisis evaluation on
  tablet events and ABC writes. The banner must not imply automated monitoring.
- **Done when:** the review is recorded and approved; the banner behaviour is tested; nothing
  safety-related is disabled without that approval.

### R15. Verification gaps (U8)
- **Merge SYN-1** (`test/synthetics-local-drift`). On `main`, every journey fails its
  console check on pre-login 401s.
- **Fix the 403** on `POST /api/voice-analytics/event` from child mode. It's pre-existing and
  seen in both the locked and unlocked Talk journeys.
- **Add synthetic journeys:**
  - routine create and reopen;
  - child run with Help, Break and Stop;
  - a caregiver change mid-run;
  - a save failure;
  - cross-family refusal;
  - going offline mid-routine;
  - the lock arriving during Playtime.
- **Add tablet viewports** (1024×768, 820×1180) and automated accessibility checks
  (`@axe-core/playwright`, a dev dependency).
- **Done when:** these journeys pass locally and in CI, with screenshots at both viewports.

### R16. Foundations: claims, advisors, data governance, accessibility (F0)
- **`docs/V1_PRODUCT_CLAIMS.md`:** what AuXel does and doesn't do; no clinical or "proven
  adaptive" claims. Review the "Diagnose" dashboard label.
- **Advisor plan:** several autistic, caregiver, AAC and clinical advisors; usability advice kept
  separate from clinical endorsement.
- **`docs/V1_DATA_GOVERNANCE.md`:** every data item (photos, observations, communication logs,
  voice samples, routines) with purpose, access, retention, consent and deletion. This feeds R3,
  R4, R10 and the App Store privacy disclosures.
- **`docs/V1_ACCESSIBILITY_REQUIREMENTS.md`:** target devices, VoiceOver, touch targets, text
  scaling. Includes removing `maximum-scale=1` from `client/index.html`.
- **Done when:** reviewed and approved by the named owners. A written document isn't a
  completed review.

### R17. Native iOS delivery (U11)
- **Problem:** no native project exists.
- **Known blockers to resolve in an architecture ADR first:**
  - the session cookie is `SameSite: lax`, which may not be sent from a bundled app's origin;
  - 25 client `fetch("/api…")` calls use relative paths;
  - browser speech inside the iOS WebView is unverified;
  - the photo picker needs a native capability;
  - offline cold start isn't supported.
- **Then:**
  - signed builds tested on real iPhones and iPads (install, upgrade, VoiceOver, text scaling,
    background/resume, network changes, expired sessions);
  - security, privacy and operations checks (secret and dependency scans, backup/restore drill,
    monitoring without child data, rollback, a support owner);
  - TestFlight, then App Store submission of the exact verified build.
- **Done when:** each step's evidence is recorded. App Store acceptance alone is not proof of
  safety or effectiveness.

### R18. Learn & Play trial persistence (deferred)
- **Problem:** trials live in a server memory map ("DEV / pre-migration store only") and vanish on
  restart.
- **When:** only if Playtime activities ship, after routines land.
- **Fix:** a Postgres trial table unique on (child, trial), replacing the map. Needed with R2 to
  make the outbox's dedupe durable.

## 4. Release stages

| Stage | Contents | Gate |
|---|---|---|
| 1. Evidence and foundations | Decisions D1–D6, R16 | Scope and data-use boundaries documented and approved |
| 2. Core V1 | R1–R11 (as scoped), then R12, then R13 | Engineering checks pass; every open defect classified |
| 3. Release qualification | R15, R17 (architecture, devices, security, operations) | No critical communication failure, child-data exposure, fabricated evidence or unrecoverable data loss |
| 4. Controlled pilot | Consented pilot with representative caregivers and, where appropriate, autistic and AAC users; the usability protocol actually run | Predefined usability and reliability criteria met |
| 5. App Store release | Submit the verified build; monitoring, support and recovery active | Documented release authorization |

## 5. Not authorized by this document

Each of these needs explicit approval:
- production or staging database inspection;
- historical data changes;
- deploys;
- App Store or TestFlight uploads;
- paid services, including any LLM provider;
- bulk ingestion of third-party content;
- deleting any existing feature code.
