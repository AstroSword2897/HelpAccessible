# AuXel – Architecture & Spectrum-Wide DisplAy

This document describes the intended application architecture and how the app is designed to support **people all over the autism spectrum**—different support levels, sensory needs, communication abilities, and caregiver involvement patterns. Design choices (complexity tiers, adaptive UI contracts, board pack selection, pace/choice presets, Quiet Mode overlays, and optional voice cloning) are meant to scale **down** for minimal-demand sessions and **up** for richer communication and Learn & Play surfaces without forking the codebase per profile.

**AuXel** is a single-package full-stack app (React client + Express API + shared isomorphic domain logic) with optional sidecars: Coqui XTTS **voice-service**, **aac-service** (:4002), **inference-service** (:4003), and an offline **mlplatform** training path. It is **not** a diagnostic tool; it complements clinicians via AAC communication, ABA-aligned assessment, caregiver analytics, a deterministic behavior recommendation loop, crisis alerts, instructional-safety gating, and a **partial** therapist view: linked therapists have **read** access on an expanding set of child-scoped APIs via [`assertChildAccess`](server/security/childAccess.ts) (behavior recommendations, crisis list/health, skill-assessment read, assessment analyze); **write** paths remain caregiver-owner only.

**Status (honest):** this is **not** a completed production system. Safe operating mode is a **closed household beta** after ops gates (backups, retention deletes, legal review). School/FERPA/clinic deploy is unauthorized until a named legal review is recorded in [`docs/INSTRUCTIONAL_SAFETY_DATA.md`](docs/INSTRUCTIONAL_SAFETY_DATA.md). The **AAC extraction stack** (aac-service, inference-service, `aac` schema dual-write, client cutover flags) is **merged to `main`** (PRs #117–#127, Aug 2026) but still in **dual-run** — do not drop `public.tablet_events` until [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md) soak criteria pass. Folder-level coupling notes: [`ARCHITECTURE_NOTES.md`](ARCHITECTURE_NOTES.md).

**V1 readiness (2026-12-20, flag count checked 2026-12-24):** no V1 feature is release-eligible yet. All 9 release-controlled flags (including `uiRefresh`) are `false` in [`release/v1.0.features.json`](release/v1.0.features.json), and none of the 48 ledger criteria is at its required evidence level. What blocks V1, and what is built, is under [V1 readiness and known gaps](#v1-readiness-and-known-gaps). Evidence: [`docs/architecture/V1_PRELIMINARY_AUDIT.md`](docs/architecture/V1_PRELIMINARY_AUDIT.md) (findings F-1 to F-23).

**V1 tracking:** every V1 task, its priority and its evidence live in one place, [`release/v1-execution-board.json`](release/v1-execution-board.json), rendered to [`docs/release/v1-execution-board.md`](docs/release/v1-execution-board.md) (`npm run render:release-control`, checked by `npm run check:evidence-ledger`). Board row ids (`D-1`…, `P5.8`) are cited below where a component changed for a V1 task.

## Table of contents

1. [Current Implementation Mapping](#current-implementation-mapping)
2. [Component Registry](#component-registry) (L1–L7 module contracts)
3. [Five Questions Method](#step-4--the-five-questions-method-answered-per-module)
4. [Display for People All Over the Spectrum](#display-for-people-all-over-the-spectrum)
5. [Platform overview](#platform-overview) (stack, degradation, flows, Redis, testing)
6. [V1 readiness and known gaps](#v1-readiness-and-known-gaps)

---

## Current Implementation Mapping

| Architecture component | Current implementation |
|------------------------|------------------------|
| **AAC Communication Boards** | Child Tablet → **Talk** tab → frequency-grouped dropdown (Daily Activities, Feelings, Conversational, Pain Scale, ICU, Mental Health, Simple, Alphabet/Spell). Boards render as **native tile grids** (`BoardTileGrid`: white cards + colored icon orbs; alphabet as silent letter keys + Message Bar Speak). Taps speak via TTS (board tiles) and log `communication_tap` enriched with `boardId`/`tileId`/`text`/`kind`, validated server-side via `shared/communicationBoards/`. A distress tile or a pain-scale message also logs **`distress_reported`** (board and tile only), so a hard moment the child reports is kept as its own record (D-42). Six core support words (Help, Break, Stop, No, More time, All done) are always on Talk. |
| **Voice cloning (Qwen3-TTS or XTTS)** | Caregiver Configuration → consent → multi-clip enrollment wizard → the voice microservice (Qwen3-TTS keeps one reference clip and its transcript; legacy Coqui XTTS keeps averaged latents); tablet Speak uses **server** TTS when enrolled (`enrollmentId`), else **browser** Web Speech, with browser fallback if the service is down. |
| **Pronunciation** | Layered prepare pipeline (normalize → Postgres exceptions → G2P → TTS). Server prepares on speak/stream; tablet may show Yes/Fix feedback; Configuration hosts overrides CRUD. |
| **Crisis — Child Safety Signal** | Mental Health board safety tiles → `POST /api/crisis/child-signal` → `child_safety_signal` crisis event + caregiver alert (tile kind resolved server-side from the registry, not the client). |
| **Task/Activity Interface** | Child Tablet → **Learn** (`LearnModePanel`, instructional learn-ladder candidates) and **Play** (galaxy from **skill-assessment** scores). Distinct from the Learn & Play skill-tree product (`/play/*`, `/dashboard/learn-and-play`), which is **off in production** unless `ENABLE_LEARN_AND_PLAY=1` / `VITE_ENABLE_LEARN_AND_PLAY=true`. |
| **Play-comm (My World = Playtime)** | Additive Learn & Play communication layer (same flags): Quiet Palette `PlayCommShell`, typed speech composer (no symbol tile-picker), **AAC shadow** row (`rankAacShadowSlots`, six slots), **Fast Support** tray, **Neutral Stop** options, client **Quiet Mode** overlay, and `help_me_say_more` suggestions. Spec “routes” are overlays on existing `/child` and `/play/*` — no greenfield Wouter tree. Never writes `behavior_events`; Quiet Mode never emits `SENSORY_OVERLOAD_DETECTED`; Stop never auto-navigates to `/support`. |
| **AAC boards & tablet events** | Child Tablet Talk packs from [`shared/communicationBoards/`](shared/communicationBoards/) (static fallback, always available offline) or **`aac-service`** (`GET /v1/boards`, dual-order response: `tilesDeterministic` + `tilesRanked`) when `VITE_AAC_VIA_SERVICE=1`. Taps ingest via monolith `POST /api/tablet/events` or aac-service `POST /v1/tablet-events` (idempotent on `Idempotency-Key` / `clientEventId`) during cutover; **`aac.tablet_events`** shadow when `AAC_SCHEMA_DUAL_WRITE=1`. Optional confidence-gated tile reorder via **`inference-service`** (`POST /v1/predict/tiles`) — aac-service applies reorder only when composite confidence ≥ threshold and preserves tier boundaries via pure `reorderTilesWithinTiers`. Monolith proxy: `registerAacProxyRoutes.ts` + `aacServiceClient.ts`. See ADRs [005](docs/adr/005-aac-inference-confidence.md)–[008](docs/adr/008-aac-schema-dual-write.md), [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md). |
| **Token/Reward Visualization** | Learn & Play **star jar** UI; durable balance via `lap_star_ledger` + `GET /api/learn-and-play/stars` when Postgres is configured (localStorage remains a client fallback). LAP **trials** are still in-memory until a dedicated trials migration ships. |
| **Manual Routine Builder** | UI exists under Learn & Play (`RoutineEditorPage`) but is **production-hidden** with the same flag; no durable routine store. |
| **Communication Module** | Session logs + `tablet_events` (and optional `aac.tablet_events` shadow) for AAC taps; play-comm speech/help paths; Fast Support writes `POST /api/play-comm/events/functional-support` (Postgres `048_play_comm.sql`). `POST /api/learn-and-play/functional-support-events` is 410. Profile/board settings unchanged (`enabledBoardIds`, `activeBoardId`, voice enrollment metadata). Offline tap queue in [`use-tablet-events.ts`](client/src/hooks/use-tablet-events.ts). |
| **Behavioral Learning Module** | Closed loop: ABC (`behavior_events`) + `tablet_events` → deterministic pipeline (10 pattern IDs) → ranked interventions → care-plan apply + intervention completion + outcomes + learner journey; crisis/adaptive side paths; Overview/AbcLog/CrisisBanner/AdaptiveExplainability. End-to-end map: [`docs/BEHAVIORAL_LEARNING.md`](docs/BEHAVIORAL_LEARNING.md); metrics gap: [`docs/OBSERVABILITY_BEHAVIOR.md`](docs/OBSERVABILITY_BEHAVIOR.md). |
| **Source evidence (RAG)** | Published-source passages annotate the BLM's recommendations with E1 (cited), E2 (caution) or E3 (nothing yet); they never select, order or gate an idea (ADR [015](docs/adr/015-rag-evidence-annotation.md)). Joined in the recommendations route handler, behind the `ragEvidence` flag (off in V1.0). Only approved tags on passages from sources with recorded permission are retrieved. See [Source Evidence (RAG)](#component-source-evidence-rag). |
| **Reward System Module** | Append-only `lap_star_ledger` (migration `062`); not a full token economy or routine-reward module. |
| **Instructional safety** | Engines **propose**; `shared/instructional-safety` `evaluate` then `commit` (only writer of applied `instructional_decisions`). Talk cannot be hidden; choice floor; CI blocks draft strategies on auto-apply paths. The 10 strategy registry rows are recorded as **`approved`** with named reviewers, but no review evidence backs those approvals (SAF-03, audit F-11), so they don't count as clinical review for V1. CI: `npm run check:instructional-all`. ADR 004. |
| **Analytics Module** | Session logs for Overview charts/logs; behavior patterns/outcomes APIs; privacy-safe **Voice Analytics** (`voice_usage_events` / `voice_system_events`) with collapsed Speak activity and time-to-first-audio latency; Adaptive Explainability (“why this changed”); instructional review-queue card on Overview. |
| **Caregiver controls** | Caregiver PIN to leave the locked tablet ("Forgot your PIN?" by email), per-child screen-time limits that restrict Playtime only (Talk stays), and the server-side child-mode lock. See [Parental Controls, PIN & Screen Time](#component-parental-controls-pin--screen-time). |
| **Data Layer** | PostgreSQL (or in-memory fallback **banned when `NODE_ENV=production`**); **`assessment`** schema (`item_bank` 3PL, `skill_assessments`, `skill_targets`, `skill_session_logs` — ADR [009](docs/adr/009-assessment-schema-extraction.md)); public app tables plus reserved **`aac`**, **`auth`**, and **`mlplatform`** schemas for dual-write windows. Core rows: `child_profiles`, `session_logs`, `tablet_events`, `behavior_events`, care plan / completions / outcomes, crisis_*, adaptive_*, instructional_*, therapist_* + `therapist_access_log`, play-comm tables, `lap_star_ledger`, outbox, voice_*, retention policies. Production boot requires `REDIS_URL` and `OBJECT_STORE_BUCKET` ([`redisPolicy`](server/security/redisPolicy.ts), [`objectStorePolicy`](server/security/objectStorePolicy.ts)). Behavior storage uses transactional replace/ingest, idempotent completion keys, and fail-closed AAC dual-write when shadow schema is present. Retention **live purge** is gated on legal sign-off — worker and schedule exist; execution remains unsigned ([`docs/BEHAVIOR_DATA_RETENTION_GATE.md`](docs/BEHAVIOR_DATA_RETENTION_GATE.md)). |
| **Domain events** | Transactional outbox on tap / ABC / crisis fire → Redis Streams relay when `REDIS_URL` is set ([docs/EVENTS.md](docs/EVENTS.md)). Local Redis: `docker compose up -d redis` ([docs/REDIS.md](docs/REDIS.md)). |
| **ML platform (offline + AAC baseline)** | Reserved `mlplatform` schema (migrations `036`–`038`); Python package with time-decayed communication features (`feature_pipeline.py`), HMAC `child_id_hash`, hierarchical backoff for sparse children, eval-gated tile baseline (`eval_tile_baseline.py`), and MLflow Staging promotion bars ([ADR 005](docs/adr/005-aac-inference-confidence.md)). Consumes `auxel:events` offline via Redis Streams; serves trained artifacts to **`inference-service`** (not inline in the Node request path). Training entrypoints: `train_tile_baseline.py`, `bootstrap_events_from_db.py`. See [docs/ML_PLATFORM.md](docs/ML_PLATFORM.md). |
| **Observability / HTTPS** | Opt-in OTEL → Collector → Prometheus/Tempo/Grafana; Caddy TLS edge. **`GET /health`** = liveness (no I/O). **`GET /ready`** = Postgres (if `DATABASE_URL`) + Redis PING (if `REDIS_URL`). Alertmanager default receiver is `ops-webhook` → placeholder `http://127.0.0.1:9097/alert-sink` (does not page a human until replaced). ([docs/OBSERVABILITY.md](docs/OBSERVABILITY.md)). |
| **Adaptive UI contract** | Event-sourced snapshots + audits; dual-write to `adaptive_events` + `adaptive_state_current`; `applyAdaptiveEvent` → instructional `commit` then `createAdaptiveStateTransition` (Postgres txn + `pg_advisory_xact_lock(childId)`). State uses `presentationPacePreset` / `sessionLoadScore` (v1 snapshots remap in `compat/v1State.ts`). Unique `eventId` on audits. Read model pairs audit only when `sequenceNumber` matches. |
| **Dashboard – Charts & Logs** | Overview (charts + recs with their sources + crisis banner + "From the tablet" requests + instructional review queue), Progress (plain weekly sentences), ABC Log, Logs, Configuration (profile + board packs + voice + pronunciation + complexity→pace/choices disclosure), Voice Analytics, Adaptive, Visit Packet, Diagnose, Account, Therapist. Learn & Play nav **hidden in production builds** unless `VITE_ENABLE_LEARN_AND_PLAY` is set. |

> **Note:** The mapping above is the product-facing sketch. The **as-built** system is layered L0–L8 and documented in [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd). The **Component Registry** below is the authoritative, module-by-module breakdown.

---

## Component Registry

Every module and component in the codebase, described with a uniform contract:
**Purpose · Inputs · Outputs · Owns · Does not own · Dependencies · Files**.
Layer labels (L1–L7) follow [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd). The example that seeded this template ("Behavior Intelligence Engine") appears in full under [L4 · Behavior Intelligence Domain](#l4--behavior-intelligence-domain).

---

### L1 · Client Tier — Child Experience

#### Component: Child Tablet
- **Purpose:** Full-screen child-facing AAC interface with Talk (communication board packs rendered as native phrase tiles), Learn (`LearnModePanel`: assessment prompts + instructional learn-ladder candidates), and Play (`PlayModePanel`: recognition game from **skill-assessment** scores) modes; the primary producer of the tablet/session event stream. Distinct from the Learn & Play skill-tree product below. When Learn & Play UI is enabled, header Break/Stop and the Play-mode tray share the play-comm **Fast Support** path (Stop → neutral options only).
- **Inputs:** Active `childId`, child profile (theme, complexity, board settings incl. `enabledBoardIds`/`activeBoardId`, voice enrollment / `ttsMode` / `defaultTone`), latest skill assessment, lesson prompts, the AAC board registry, the adaptive UI contract, and instructional-safety decisions (Talk must remain available).
- **Support level on a locked tablet (D-41):** a locked tablet is refused `GET /api/skill-assessment` by the child-mode gate, so the assessed level (1–3) comes with the adaptive state as `assessmentSupportLevel`, read through `useAdaptiveUiContract` (the tablet may read only the UI contract, enforced by `server/adaptiveBoundary.test.ts`). `supportLevelUi(baseline, runtime)` moves help at most one level up or down from it.
- **Outputs:** Rendered tablet UI; `session_logs` (legacy) and `tablet_events` (structured, queued on the device **per child** in `localStorage` under `auxel_tablet_event_queue_v2:<childId>`, delivered oldest first and kept until the server acknowledges them: 2xx deletes, 400/404/409/413/422 move to a counted failed store, 401/403/408/410/429/5xx/network keep and retry; an expired session pauses delivery and never leaves Talk — rules in `client/src/lib/tabletEventDelivery.ts`; `communication_tap` enriched with `boardId`/`tileId`/`text`/`kind`; `distress_reported` for a distress tile or a pain message, never for "No pain"; support requests `help_requested`/`break_requested`/`stop_requested`/`more_time_requested`; `regulation_enter_requested`/`regulation_exit_requested` around the calm break view); adaptive events (`SESSION_STARTED` once each time Talk opens for a child, `BREAK_REQUESTED` / `STOP_REQUESTED` as before); optional NeutralStopOptions overlay; child safety signals (`POST /api/crisis/child-signal`); TTS playback with per-source `uiActionId` telemetry (`boardTileTap`, `messageBarSpeak`, `painScaleCompose`); optional post-speak pronunciation Yes/Fix UI.
- **Talk controls (V1-6, [`docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md`](docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md)):**
  - **Tap gap:** one shared 2.5 s gap (`TALK_TAP_GAP_MS`, owner decision 2026-12-21) between presses of board tiles and support words. Letters, Space, Clear, Speak and the crisis tile never pass through it (`client/src/pages/child/tablet/talkTapGap.ts`, `useTalkTapGap.ts`).
  - **Spelling:** spelled letters go in lower case so a word is spoken as a word, and Space never adds a leading or double space (`client/src/lib/spelledMessage.ts`).
  - **"Stay quietly":** opens `QuietTimeScreen`, a silent, still screen that still offers Help, No and All done, plus "I'm ready". It records nothing new, since Stop already recorded `stop_requested`.
  - **Leaving the tablet:** needs the caregiver PIN (`PinExitModal`, with "Forgot your PIN?"). A screen-time lock is a banner above Talk, never a replacement for it (see Parental Controls, PIN & Screen Time).
- **Owns:** Mode state machine, active-board state, message buffer (spell/alphabet), lesson/game round logic, the `emitAdaptiveEvent`/`createLog`/`speakPhrase` helpers, voice-service warmup on server TTS, Stop → resting + draft flush + neutral options (never `setLocation("/support")` / forced `supportMode`), and the file-local `TabButton` sub-component.
- **Does not own:** Board tile data (registry), tile rendering (child board components), pattern analysis, adaptive policy evaluation, instructional `commit`, crisis firing, profile persistence, TTS synthesis backend, pronunciation override storage, play-comm draft IndexedDB schema (see Play-comm).
- **Dependencies:** `use-tablet-events`, `use-session-logs`, `use-child-profile`, `use-prompts`, `use-skill-assessment`, `use-adaptive-state`, `use-instructional-safety`, `use-active-child`, `use-child-safety-signal`, `voiceTts.ts`, `@shared/communicationBoard`, `@shared/communicationBoards`, child board components, `PronunciationFeedback`; when L&P UI on: `dispatchFastSupport`, `stopWorkflow`, `NeutralStopOptions`, `FastSupportTray` (via `PlayModePanel`).
- **Files:** `client/src/pages/child/ChildTablet.tsx`, `client/src/pages/child/tablet/LearnModePanel.tsx`, `client/src/pages/child/tablet/PlayModePanel.tsx`; Talk pieces in `client/src/pages/child/tablet/{TalkModePanel,TalkSupportRow,QuietTimeScreen,TabletLiveRegion,ProfileLoadNotice}.tsx`; My World in `MyWorldPanel.tsx` (off in V1)
- **Tests:** `client/src/pages/child/ChildTablet.tapGapStopSpell.test.tsx` — the tap gap, the Stop choices and spelling. `client/src/pages/child/ChildTablet.functional.test.tsx` — AAC tap → session log, Learn lock, crisis-before-TTS, mode URL sync, Talk tab/tiles remain when the adaptive contract is `MINIMAL_OVERLOAD`. `ChildTablet.headerFastSupport.test.tsx` — header Stop shows neutral options and does not leave `/child`. `ChildTablet.talkSupportWords.test.tsx` — the six support words, the calm break view, distress and pain reports ("No pain" is not one). `ChildTablet.adaptiveBaseline.test.tsx` — the assessed level is used although the assessment route is refused; `SESSION_STARTED` is sent once.

#### Component: Communication Intent Model (Learn/Play)
- **Purpose:** Data model, presets, and pure helpers for the four communication intents (need/distress/refusal/help) — icon presets, card copy, label/phrase resolution, assessment-aware ordering, and enabled/active board normalization. Used by the Play recognition game and shared board settings types (not the Talk tile packs).
- **Inputs:** `AssessmentDomainScores`, `CommunicationBoardSettings`, raw board config.
- **Outputs:** `COMMUNICATION_INTENTS`, `INTENT_TITLES`, icon/label/phrase resolvers, `orderIntentsForAssessment`, `aslUrlForIntent`, enabled/active board-id normalizers, voice settings normalization (`ttsMode`, `enrollmentId`, `defaultTone`).
- **Owns:** Intent copy/icon resolution, grid-ordering heuristic (lower domain score surfaces first), board enable/active normalization, voice-settings sanitize on profile save.
- **Does not own:** Board catalog/tiles (see AAC Board Registry), icon rendering (client `communicationIcons.tsx` / `aacTileIcons`), TTS invocation, persistence.
- **Dependencies:** `shared/schema.ts` (types only).
- **Files:** `shared/communicationBoard.ts`, `client/src/lib/communicationIcons.tsx`, `client/src/lib/aacTileIcons.tsx`

#### Component: AAC Board Registry
- **Purpose:** Shared source of truth for the communication board packs so the client render and the server ingest agree on exactly the same tiles — board catalog, frequency tiers, phrase data, per-tile metadata (`label`/`speak`/`kind`/`routeTo`), layouts (`tiles` / `spell` / `pain-composer`), and the server-side tap validator.
- **Inputs:** Board/tile identifiers, page index, `communication_tap` payloads, enabled-board settings.
- **Outputs:** `getAacBoard`/`getAacHotspot`, `boardsByFrequencyTier`, `communicationTapPayloadSchema`, `childSafetySignalBodySchema`, `validateTabletEventPayload`.
- **Owns:** Board membership, frequency-tier grouping (Most of the time / Sometimes / Once in a while), per-tile label/speak/kind, tile → `kind`/`routeTo` mapping, and ingest validation rules.
- **Does not own:** Rendering (child board components), crisis firing (crisis engine), event persistence.
- **Dependencies:** `zod`, `shared/schema.ts` (types only).
- **Files:** `shared/communicationBoards/{types,catalog,phrases,gridHotspots,registry,validateTabletEvent,index}.ts`
- **Note:** Legacy printable PNG board assets under `client/public/boards/` were removed; Talk uses native `BoardTileGrid` rendering from registry phrase/tile data.

#### Component: Child Board UI
- **Purpose:** Tablet-side rendering of the communication boards — the frequency-grouped board dropdown, native tile grids (phrase + alphabet keys with 3D orbs), the spell/compose message bar, and the pain-scale composer.
- **Inputs:** Active board, enabled boards, board tiles from the registry, tap handlers.
- **Outputs:** Rendered board surface; tile-tap callbacks (speak phrase + emit enriched `communication_tap`; alphabet letters buffer silently until Message Bar Speak; safety tiles → crisis signal).
- **Owns:** Board-selection UI, tile-grid layout/CSS classes (`.aac-icon-orb`, `.aac-letter-key`), compose-bar state, pain-scale selection state.
- **Does not own:** Board data/tiles (registry), event ingest, crisis logic (delegated to `use-child-safety-signal`), TTS orchestration.
- **Dependencies:** `@shared/communicationBoards`, `aacTileIcons`, hosted by `ChildTablet`.
- **Files:** `client/src/components/child/{BoardPicker,BoardTileGrid,MessageBar,PainScaleComposer,PronunciationFeedback}.tsx`

#### Component: Voice Enrollment Wizard
- **Purpose:** Guided multi-clip caregiver enrollment — record calibration phrases, gate clip quality (duration/RMS), preview playback, upload base64 clips, then pick default speaking tone.
- **Inputs:** `childId`, caregiver consent timestamp, optional existing enrollment metadata, initial tone.
- **Outputs:** `POST /api/communication/voice-enroll` payload (`clips`, optional `defaultTone`); `onEnrolled` / `onClose` callbacks to Configuration.
- **Owns:** Phrase list UI, `MediaRecorder` lifecycle (max ~15s), object-URL hygiene, aria-live status, RMS/silence rejection via `enrollmentClipQuality`.
- **Does not own:** Latent averaging / XTTS model load (voice-service), profile persistence (Configuration + enroll route), consent checkbox.
- **Dependencies:** `blobToBase64` (`audioStitch`), `assessEnrollmentClip`, `@shared/routes` (`voiceEnroll`), toast.
- **Files:** `client/src/components/voice/VoiceEnrollmentWizard.tsx`, `client/src/lib/enrollmentClipQuality.ts`, `client/src/lib/audioStitch.ts`

#### Component: Pronunciation UI
- **Purpose:** Caregiver surfaces for layered pronunciation — post-speak Yes/Fix on the tablet, and Configuration CRUD for child/global spoken overrides.
- **Inputs:** Display text + G2P tokens (tablet); child context + override list (dashboard).
- **Outputs:** Override create/update/delete mutations; dismissible feedback chip.
- **Owns:** Feedback prompt UX; overrides panel form state.
- **Does not own:** Prepare pipeline math, G2P engine, TTS.
- **Dependencies:** pronunciation override APIs in `@shared/routes`, hosted by Child Tablet / Configuration.
- **Files:** `client/src/components/child/PronunciationFeedback.tsx`, `client/src/components/child/PronunciationFeedback.test.tsx`, `client/src/components/voice/PronunciationOverridesPanel.tsx`

---

### L1 · Client Tier — Caregiver Dashboard

#### Component: Dashboard Shell
- **Purpose:** The caregiver dashboard layout frame (desktop sidebar + responsive mobile menu, "Launch Tablet" CTA). The menu shows "Progress" (`/dashboard/progress`), not "Adaptive Engine". Learn & Play nav is **omitted in production builds** unless `VITE_ENABLE_LEARN_AND_PLAY` is set (`isLearnAndPlayUiEnabled`).
- **Inputs:** `children` prop (page body); auth/DEV flags for conditional nav; Learn & Play UI flag.
- **Outputs:** Navigation chrome wrapping every `/dashboard/*` page.
- **Owns:** Nav link set, sidebar/mobile menu behavior, Learn & Play link gating.
- **Does not own:** Page content, auth guarding (delegated to `ProtectedRoute`), Learn & Play scoring.
- **Dependencies:** Wouter routing, `AppLogo`, `client/src/lib/learn-and-play/featureFlag.ts`.
- **Files:** `client/src/components/layout/DashboardLayout.tsx`
- **Tests:** `client/src/components/layout/DashboardLayout.nav.test.tsx` — nested path highlight (`isNavActive`); Learn & Play nav link present only when `isLearnAndPlayUiEnabled` is true.

#### Component: Overview Page
- **Purpose:** Dashboard landing — KPI cards, 7-day bar chart, top-requests pie, "From the tablet" (the child's support requests and hard-moment reports from the last 24 hours, newest first), learner-journey next steps, weekly action plan, behavior recommendations (`RecommendationCard`, each with its **Sources** area when evidence is on) with "Add to care plan"/"Done"/"Do this" actions, and an **instructional review-queue** card for human-gated apply rows. The "Getting started" checklist was removed (owner, 2026-10-28, D-43).
- **Inputs:** Active child; session logs for a 7-day window (`since` + up to 200 rows); SQL daily communication counts (`GET /api/session-logs/daily-counts`); assessment, behavior recommendations, learner journey, outcomes, adaptive state, instructional review queue.
- **Outputs:** Rendered dashboard; care-plan apply + intervention-complete + SOS mutations; crisis banner; review-queue display.
- **Owns:** SOS note state, derived chart/pie/action data, `whyText`.
- **Does not own:** Recommendation ranking, crisis detection, instructional `commit`, durable analytics aggregates.
- **Dependencies:** `use-session-logs` (`useSessionLogs`, `useSessionLogDailyCounts`), `use-child-profile`, `use-adaptive-state`, `use-skill-assessment`, `use-behavior-recommendations`, `use-learner-journey`, `use-behavior-phase3`, `use-crisis-events`, `use-instructional-safety`, `use-tablet-events-list` + `recentSupportRequests` (`client/src/lib/activityLogCopy.ts`), `CrisisBanner`, `RecommendationCard`, Recharts.
- **Files:** `client/src/pages/dashboard/Overview.tsx`, `client/src/components/behavior/RecommendationCard.tsx`, `client/src/components/guidance/*` (the "This week" section; see Caregiver Guidance, Outcome Reports & Therapist Reviews under L3), `client/src/components/instructional/ReviewQueueCard.tsx`
- **Chart behavior:** The 7-day Communication Frequency chart prefers SQL daily aggregates (`useSessionLogDailyCounts`). If aggregates are unavailable it falls back to bucketing the expanded 7-day log page (`limit: 200`, `since` = start of window) — not the default 50-row newest-only list. (Historical bug fixed in `a4c2d04`.)

#### Component: ABC Log Page
- **Purpose:** Antecedent–Behavior–Consequence quick-log form ("When did it happen?" keeps the true time, D-14); shows recent entries, detected patterns, and recommended interventions, each with the same **Sources** area as the Overview card (`RecommendationSources`) when evidence is on.
- **Inputs:** Active `childId`; form fields (A/B/C, severity, context tags, notes).
- **Outputs:** `behavior_events` writes; pattern + recommendation views; query invalidation.
- **Owns:** ABC form state, `QUICK_TAGS`.
- **Does not own:** Pattern detection, recommendation ranking.
- **Dependencies:** `use-behavior-events`, `use-behavior-patterns`, `use-behavior-recommendations`, `use-active-child`.
- **Files:** `client/src/pages/dashboard/AbcLog.tsx`

#### Component: Configuration Page
- **Purpose:** Child-profile editor — theme, complexity, interface type, sensory prefs, communication **board-pack** enablement, voice consent/enrollment (wizard), TTS mode/tone, pronunciation overrides, **instructional-support** fields (wait time, prompt fade, modalities to avoid) plus **pilot opt-in**, complexity→pace/choices disclosure, and inline assessment editing with adaptive-engine preview.
- **Inputs:** Active child profile (incl. `instructionalSupport` JSONB / `instructionalPilotOptIn`), latest assessment, adaptive state, voice-service health.
- **Outputs:** Profile updates, multi-clip voice enroll / sample delete, assessment submission, pronunciation override CRUD, voice-service warmup kick.
- **Owns:** Form state, enroll-wizard open/close, consent checkbox flow, instructional-support form fields.
- **Does not own:** Adaptive computation, instructional `evaluate`/`commit`, TTS synthesis, XTTS latent storage, MediaRecorder internals (wizard owns recording).
- **Dependencies:** `use-child-profile`, `use-adaptive-state`, `use-voice-sample-delete`, `use-skill-assessment`, `VoiceEnrollmentWizard`, `PronunciationOverridesPanel`, `@shared/communicationBoard`, `@shared/communicationBoards`, `@shared/instructional-safety/instructionalSupport`.
- **Files:** `client/src/pages/dashboard/Configuration.tsx`

#### Component: Child Progress Page
- **Purpose:** Shows a caregiver how their child is doing, in plain sentences, at `/dashboard/progress`. It replaces "Adaptive Engine" in the caregiver menu (owner decision 2026-10-27). It covers four areas: Talk use, hard moments, calm breaks, and asking for help, a break or more time. Each area has one sentence comparing this week with last, a one-line reason it matters, and a 4-week bar chart that backs the sentence up. **Hard moments** shows two sources side by side: the moments the caregiver logged (ABC), and the ones the child said on the tablet (`distress_reported`, D-42), as their own bars. It says it counts what was recorded, not everything that happened.
- **Inputs:** Active `childId`.
- **Outputs:** Read-only sentences and charts.
- **Owns:** Weekly bucketing of daily Talk counts, support requests and tablet hard-moment reports into the outcome weeks (`countByWeek`). The newest week ends at the moment of the request, so its end day (today) belongs to it; before D-46 every tablet count left today out.
- **Does not own:** Any number's source. The weeks and hard-moment and calm-break counts come from `GET /api/behavior/outcomes` (`frequencyTrend`, `regulationTrend`). Talk counts come from session-log daily counts. Support requests come from the tablet event list.
- **Dependencies:** `use-behavior-phase3` (`useBehaviorOutcomes`), `use-session-logs` (`useSessionLogDailyCounts`), `use-tablet-events-list`, `use-behavior-patterns` (most-used tag), `client/src/lib/activityLogCopy.ts` (the sentences), `recharts`.
- **Files:** `client/src/pages/dashboard/Progress.tsx`

#### Component: Adaptive Explainability Page
- **Not in the caregiver menu (owner decision 2026-10-27).** The page stays in the code and at `/dashboard/adaptive` for staff and debugging. Caregivers see the Child Progress Page instead.
- **Purpose:** Transparency view into the adaptive engine — current landscape, **session load** (`sessionLoadScore`), choice count, UI contract, deterministic policy trace, recent event history, and **committed instructional decisions** (not raw vectors). Does not name cognitive constructs (`presentationPacePreset` is the pace field; CI bans construct names).
- **Inputs:** Active `childId`.
- **Outputs:** Read-only metric cards, contract grid, policy trace, event history list, instructional-decision list.
- **Owns:** Local `MetricCard`/`InfoRow` sub-components.
- **Does not own:** Adaptive state derivation, instructional `commit` (read-only).
- **Dependencies:** `use-adaptive-state` (state + history), `use-instructional-safety`, `use-active-child`.
- **Files:** `client/src/pages/dashboard/AdaptiveExplainability.tsx`

#### Component: Diagnose Page
- **Purpose:** Care-navigation hub — assessment snapshot as visit prep, per-child checklist (localStorage), external evidence-based links. **Not** a diagnostic tool.
- **Inputs:** Active `childId`, latest assessment.
- **Outputs:** Prep checklist UI, external links, disclaimers.
- **Owns:** Checklist state (`auxel_diagnose_checklist_v1:{childId}`).
- **Does not own:** Recommendations, clinical decisions.
- **Dependencies:** `use-active-child`, `use-skill-assessment`.
- **Files:** `client/src/pages/dashboard/Diagnose.tsx`

#### Component: Logs Page
- **Purpose:** Paginated session-log table (communication, lesson, game events) with pass/fail badges.
- **Inputs:** Active `childId`, page offset.
- **Outputs:** Paginated table view.
- **Owns:** Page state, range/pagination helpers (PAGE_SIZE 50).
- **Does not own:** Log creation, analytics computation.
- **Dependencies:** `use-session-logs`, `use-active-child`.
- **Files:** `client/src/pages/dashboard/Logs.tsx`

#### Component: Visit Packet Page
- **Purpose:** Printable clinician-handoff document aggregating profile, assessment (+ AI summary), recent logs, and ABC pattern summary.
- **Inputs:** Active child profile, session logs, assessment, behavior patterns/events.
- **Outputs:** Print-optimized page (`@media print`), print-to-PDF.
- **Owns:** Log-partitioning memos.
- **Does not own:** Data computation (read-only aggregation).
- **Dependencies:** `use-child-profile`, `use-session-logs`, `use-skill-assessment`, `use-behavior-patterns`, `use-behavior-events`.
- **Files:** `client/src/pages/dashboard/VisitPacket.tsx`

#### Component: Voice Analytics Page
- **Purpose:** Privacy-safe TTS telemetry dashboard — enrollment status, request/success/fallback counts, latency p50/p95, provider split, and a collapsed Speak activity table. No raw audio/text exposed.
- **Inputs:** Active `childId`, page offset.
- **Outputs:** KPI cards, Speak activity rows (request+result paired), system-health panel.
- **Owns:** Page/pagination state; client-side `collapseVoiceEvents` pairing; humanized `uiActionId` / failure-code labels; latency shown as **time-to-first-audio**.
- **Does not own:** Telemetry collection, TTS synthesis.
- **Dependencies:** `use-voice-analytics`, `use-active-child`, `humanizeVoiceUiAction` (`voiceTts.ts`).
- **Files:** `client/src/pages/dashboard/VoiceAnalytics.tsx`

#### Component: Account Page
- **Purpose:** Account management — display name, password change, add child profiles, invite therapist by email (with expiry), list/revoke invites, sign out, and **delete the account** (password re-entered; see Account Deletion under L3).
- **Inputs:** `user`, `children`, active `childId`.
- **Outputs:** Profile/password/children mutations; therapist invite create (`expiresInDays` 1–30, default 3); invite revoke.
- **Owns:** Section form state.
- **Does not own:** Auth session logic; invite token hashing; link enforcement on therapist routes (server).
- **Dependencies:** `use-auth`, `use-active-child`, direct `fetch` to auth/children/therapist invite endpoints.
- **Files:** `client/src/pages/dashboard/Account.tsx`

#### Component: Therapist Dashboard Page
- **Purpose:** Read-only therapist view — adherence %, active patterns, care plan for a linked child; JSON clinical-packet export.
- **Inputs:** Linked children, selected child id.
- **Outputs:** Summary cards, blob export download.
- **Owns:** Selection state, export handler.
- **Does not own:** Access-control enforcement (server-side), summary computation.
- **Dependencies:** `use-auth`, direct `fetch` to `/api/therapist/children/:id/summary` + export.
- **Files:** `client/src/pages/dashboard/TherapistDashboard.tsx`

#### Component: Therapist Accept Page
- **Purpose:** Invite-acceptance flow — validates a 48-char hex token (24 random bytes), rejects expired invites, and creates/links a therapist account.
- **Inputs:** `?token=` query param, account fields.
- **Outputs:** Therapist account creation, redirect to therapist dashboard.
- **Owns:** Form state, token guard.
- **Does not own:** Invite issuance/validation logic (server).
- **Dependencies:** `AuthShell`, direct `fetch` to `/api/therapist/invites/accept`.
- **Files:** `client/src/pages/dashboard/TherapistAccept.tsx`

#### Component: Crisis Banner
- **Purpose:** Renders the most important open crisis event as a color-coded alert with Acknowledge / Resolve / Escalate actions, and lists the others under "N more alerts" so a critical alert is never hidden behind a newer one (D-4; the server orders by severity, then person-raised, then newest). Every alert carries "AuXel is not an emergency or monitoring service." and never tells anyone to call 911; a pattern alert names its pattern in plain words (owner decision 2026-10-27). Renders nothing when no open events.
- **Inputs:** `childId` prop.
- **Outputs:** Alert UI, crisis-transition mutations.
- **Owns:** Confirm-flow sub-UI state.
- **Does not own:** Crisis detection, delivery, event storage.
- **Dependencies:** `use-crisis-events` (polling + transitions), `@shared/behavior/crisisCopy` (`CRISIS_EMERGENCY_LINE`), `@shared/behavior/crisisDeliveryCopy`.
- **Files:** `client/src/components/CrisisBanner.tsx`

#### Component: Learn & Play UI (skill-tree product)
- **Purpose:** Optional second product surface — caregiver Learn & Play dashboard, child `/play/*` galaxy, routine editor/runtime, “why this” disclosure, and (when UI flag on) the play-comm shell overlays. **Off in production** unless `ENABLE_LEARN_AND_PLAY=1` (API) and `VITE_ENABLE_LEARN_AND_PLAY=true` (UI). Mock CCF snapshots (`mockSnapshotsForChild`) are **test-only**; app/server imports fail `check:lap-mock-imports`. Not a durable reward/routine module.
- **Inputs:** Feature flags; child id; Learn & Play taxonomy/scoring from `shared/learn-and-play/` (empty L1 defaults when no real snapshots).
- **Outputs:** Skill-tree / activity / routine UI; play-comm chrome when enabled; API 404 `{ code: "FEATURE_DISABLED" }` when the server flag is off.
- **Owns:** Feature-gated routes; star balance from API + `lap_star_ledger` when Postgres is set (localStorage fallback in UI); hosts `PlayLayout` / `PlayCommShell` for `/play/*`.
- **Does not own:** Tablet Learn/Play assessment modes (`LearnModePanel` / `PlayModePanel`) as a product replacement, instructional `commit`, Postgres skill-tree persistence, behavior pipeline ranking.
- **Dependencies:** `isLearnAndPlayUiEnabled`, `WhyThisDrawer`, `recommendationDisclosure`, `registerLearnAndPlayRoutes`, play-comm modules below.
- **Files:** `client/src/pages/learn-and-play/*`, `client/src/pages/dashboard/CaregiverLearnPlay.tsx`, `client/src/components/learn-and-play/WhyThisDrawer.tsx`, `client/src/components/learn-and-play/PlayLayout.tsx`, `client/src/lib/recommendationDisclosure.ts`, `server/routes/registerLearnAndPlayRoutes.ts`
- **Tests:** `client/src/lib/learn-and-play/featureFlag.test.ts` (production hide / explicit enable); `LearnAndPlayUnavailable.test.tsx` (feature-off copy; Play variant has no dashboard sidebar); `registerLearnAndPlayRoutes.test.ts` (production `FEATURE_DISABLED`).

#### Component: Play-comm (My World = Playtime)
- **Purpose:** Additive communication enhancement under Learn & Play: typed speech composer (symbol tile-picker removed per [ADR 006](docs/adr/006-play-comm-compose-removal.md)), **AAC shadow** row (`rankAacShadowSlots`, six slots from `shared/learn-and-play/play-comm/aac-shadow/`), Fast Support tray (mapped ids → existing `onLearnerSupport`; new ids → `functional_support_events` only), Neutral Stop choices, and client-controlled **Quiet Mode** (CSS-variable overlay). Locked invariants: additive only — never `storage.createBehaviorEvent`, never read `behavior_events` / pattern IDs for context selection, never emit `SENSORY_OVERLOAD_DETECTED` from Quiet Mode, never force `/support` on Stop, Talk/speech remain available under Quiet and support contexts. Scoring / inference / adaptive-state vector fields are forbidden on every play-comm payload; the identifier list is owned by `shared/learn-and-play/play-comm/bannedFields.ts` and enforced by `check:play-comm-banned-fields` (not duplicated here, so the lists cannot drift). Server twin: `server/play-comm/shadowRank.ts` re-exports the shared pure ranker — golden test `aac-shadow/ranking.golden.test.ts` asserts client/server identity.
- **Inputs:** Feature flags (`VITE_ENABLE_LEARN_AND_PLAY` + server `ENABLE_LEARN_AND_PLAY`); `childId` + session id (`getOrCreateLapSessionId`); adaptive UI contract (merged max-restrictive with Quiet via `mergeQuietModeWithAdaptive`); explicit child/partner context selection only for functional-support plans (`SafetyPolicyViolation` otherwise); optional inference canary for shadow symbols (future — shadow row today uses deterministic `rankAacShadowSlots`).
- **Outputs:** Speech composer + **AacShadowRow** UI; Quiet CSS vars on `.lap-play-layout`; Fast Support / Neutral Stop UX; `POST /api/play-comm/events/functional-support` (Postgres; not `behavior_events`). LAP `POST /api/learn-and-play/functional-support-events` is 410. IndexedDB draft store for composer text (`usePlayCommDraft`, real IndexedDB in tests via `fake-indexeddb`).
- **Owns:** `shared/learn-and-play/play-comm/*` contracts (Quiet engine, **aac-shadow** catalog/ranking, functional-support defaults/contexts/plans, `help_me_say_more`, repair actions, banned-field guards); tray/stop/quiet controllers, Quiet Palette chrome (`PlayCommShell`).
- **Does not own:** AAC board registry (Talk tab), adaptive policy evaluation, crisis firing, instructional `commit`, behavior recommendation ranking, greenfield Wouter routes that replace `/child` or `/play/*`, Core40 compose drawer (removed).
- **Dependencies:** `isLearnAndPlayUiEnabled` / `isLearnAndPlayEnabled`, adaptive UI contract hooks, existing `onLearnerSupport` signature on the tablet, `dispatchFastSupport` / `stopWorkflow`.
- **Files:** `shared/learn-and-play/play-comm/**`; `client/src/components/learn-and-play/play-comm/*`; `client/src/lib/learn-and-play/play-comm/*`; `client/src/hooks/learn-and-play/usePlayCommDraft.ts`, `useQuietModeController.ts`, `useAacShadow.ts`; `PlayLayout.tsx` / `PlayCommShell.tsx`; tablet wiring in `ChildTablet.tsx` / `PlayModePanel.tsx`; `server/play-comm/shadowRank.ts`; route hook in `registerPlayCommRoutes.ts`.
- **Tests:** `aac-shadow/ranking.golden.test.ts` (client/server same function ref); `stopWorkflow.test.ts` (`STOP_DOES_NOT_FORCE_WORKFLOW`); `dispatchFastSupport.test.ts`; `quietModePersist.test.ts` (`QUIET_MODE_EXACT_RESTORE`); `mergeQuietModeWithAdaptive.test.ts`; `ChildTablet.headerFastSupport.test.tsx`; CI `check:play-comm-banned-fields`.

---

### L1 · Client Tier — Auth, Onboarding & Marketing

#### Component: Auth Pages
- **Purpose:** Sign-in, sign-up, and two password-recovery variants (OTP 3-step flow and link-based reset), all with reCAPTCHA protection.
- **Inputs:** Form fields; `?reset=`, `?token=`, `?email=`, `?debugMail=` query params.
- **Outputs:** Session creation / password reset; redirects to dashboard or `/login?reset=success`.
- **Owns:** Form + step-machine state, recaptcha token acquisition, resend cooldown.
- **Does not own:** Session/token issuance (server), recaptcha verification (server).
- **Dependencies:** `use-auth`, `recaptcha.ts`, `RecaptchaV2`, `AuthShell`, `@shared/routes` (`authApi`), `@shared/passwordReset`.
- **Files:** `client/src/pages/Login.tsx`, `client/src/pages/Signup.tsx`, `client/src/pages/ForgotPassword.tsx`, `client/src/pages/ResetPassword.tsx`

#### Component: Onboarding Page
- **Purpose:** Post-signup guided setup — confirm caregiver name, create/name a child profile, consent, then route onward. Sets the onboarding-complete flag.
- **Inputs:** `?setup=1`, auth user/children, active child profile.
- **Outputs:** Child profile + profile update mutations; `localStorage auxel_onboarding_complete_v1`.
- **Owns:** Setup form state, `ensureChildProfile`/`finishSetup` logic.
- **Does not own:** Auth, profile persistence backend.
- **Dependencies:** `use-auth`, `use-active-child`, `use-child-profile`, `authApi`.
- **Files:** `client/src/pages/Onboarding.tsx`

#### Component: Home Page
- **Purpose:** Auth-aware landing/marketing page with setup-status CTAs.
- **Inputs:** `useAuth` state, onboarding flag.
- **Outputs:** Hero + navigation CTAs.
- **Owns:** `canOpenDashboard` derivation.
- **Does not own:** Auth logic.
- **Dependencies:** `use-auth`, `AppLogo`, Framer Motion.
- **Files:** `client/src/pages/Home.tsx`, `client/src/pages/not-found.tsx`

#### Component: Skill Assessment Page
- **Purpose:** Multi-step caregiver-administered assessment across 6 ABA domains; computes support tier + recommended complexity; optional AI narrative.
- **Inputs:** Active child, existing profile, questionnaire answers.
- **Outputs:** Assessment submission, optional AI analysis, "apply to profile" action.
- **Owns:** Assessment state machine, local scoring helpers.
- **Does not own:** Persistence, AI summarization backend, complexity application enforcement.
- **Dependencies:** `use-skill-assessment` (submit + analyze), `use-child-profile`, `use-active-child`.
- **Files:** `client/src/pages/assessment/SkillAssessment.tsx`

---

### L1 · Client Tier — Shared Components, Lib & Router

#### Component: App Router & Theme Sync
- **Purpose:** Mounts the app, wires providers (QueryClient, Tooltip, Toaster, Polka), maps Wouter routes → pages, and applies per-child theme classes to `<html>`.
- **Inputs:** Active child + profile (for theme); route path.
- **Outputs:** Rendered route tree, theme CSS classes.
- **Owns:** Route table, `ThemeSync`.
- **Does not own:** Page logic, auth guarding.
- **Dependencies:** Wouter, TanStack Query, `use-active-child`, `use-child-profile`.
- **Files:** `client/src/App.tsx`, `client/src/main.tsx`

#### Component: Protected Route Guard
- **Purpose:** Redirects unauthenticated users to `/login`; role-routes therapists to `/dashboard/therapist`; enforces onboarding/`no-child` → `/welcome` for caregivers.
- **Inputs:** `useAuth` state, current location, onboarding flag.
- **Outputs:** Rendered child or redirect.
- **Owns:** Redirect decision logic.
- **Does not own:** Session validation (server).
- **Dependencies:** `use-auth`, Wouter `useLocation`.
- **Files:** `client/src/components/ProtectedRoute.tsx`

#### Component: Presentational Components & Design System
- **Purpose:** Branding, auth layout, decorative background, reCAPTCHA widget, and the vendored shadcn/ui + Radix primitive library.
- **Inputs:** Component-specific props.
- **Outputs:** Reusable UI elements.
- **Owns:** Logo variants, auth two-column shell, parallax dot field, reCAPTCHA v2 loader, ~50 UI primitives.
- **Does not own:** Business/data logic.
- **Dependencies:** Radix UI, `cn` (`utils.ts`), Framer Motion.
- **Files:** `client/src/components/AppLogo.tsx`, `AuthShell.tsx`, `PolkaBackground.tsx`, `RecaptchaV2.tsx`, `client/src/components/ui/*`

#### Component: UI Refresh, Readability & Medical Notice
- **Purpose:** The shared look across caregiver and child screens, and the notice shown beside anything clinical-adjacent.
- **UI refresh ([`docs/UI_REFRESH.md`](docs/UI_REFRESH.md)):** a compile-time flag (`uiRefresh`, read through `shared/featureRegistry.ts` by `client/src/lib/uiRefreshFlag.ts`), `false` in V1.0. Its components are `client/src/components/refresh/{TalkTile,SectionHeader,EmptyState,ProgressSteps,Mascot}.tsx`.
- **Readability rules:** enforced by `client/src/theme.readability.test.ts`:
  - no faded text (`text-foreground/NN`, `text-muted-foreground/NN`);
  - supporting text uses the `type-support` class;
  - files on the test's finished list may not use small-text paragraphs.
- **Medical notice ([`docs/legal/MEDICAL_NOTICE_AND_DELETION.md`](docs/legal/MEDICAL_NOTICE_AND_DELETION.md)):** `MedicalNotice` has two variants. `full` is the page footer and the onboarding note; `component` is one line beside a clinical-adjacent component, such as the "This week" guidance. The copy lives in `shared/legal/medicalNotice.ts`.
- **Files:** `client/src/lib/uiRefreshFlag.ts`, `client/src/components/refresh/*`, `client/src/components/legal/MedicalNotice.tsx`, `shared/legal/medicalNotice.ts`, `client/src/theme.readability.test.ts`, `client/src/components/ErrorBoundary.tsx`

#### Component: Client Lib (fetch, query, utils, TTS)
- **Purpose:** Cross-cutting client utilities — typed fetch with 401 policy, singleton QueryClient, class-name helper, reCAPTCHA v3 loader, and the tablet TTS orchestrator (browser Web Speech vs server XTTS stream/buffer).
- **Inputs:** Requests, class values, TTS text + mode + optional `uiActionId` / emotion.
- **Outputs:** `apiFetch`/`ApiError`, `queryClient`/`apiRequest`/`getQueryFn`, `cn`, `getRecaptchaToken`, `speakCommunicationPhrase`, `warmVoiceService`, `fetchSpeakableText`, `humanizeVoiceUiAction`.
- **Owns:** 401 redirect/throw policy, query defaults (`staleTime: Infinity`), server/browser TTS routing + non-blocking telemetry, **time-to-first-audio** latency measurement, local-first prepare for browser speak, voice-service warmup helper.
- **Does not own:** TTS synthesis (proxied to voice service), pronunciation exception storage, API contracts (`@shared/routes`).
- **Dependencies:** `@shared/routes`, `@shared/pronunciation/prepareSpeakableText` (local fallback), TanStack Query, Web Speech API, `grecaptcha`.
- **Files:** `client/src/lib/apiFetch.ts`, `queryClient.ts`, `utils.ts`, `recaptcha.ts`, `voiceTts.ts`, `prepareSpeakableText.ts`, `enrollmentClipQuality.ts`, `audioStitch.ts`

#### Component: Client Data-Access Hooks
- **Purpose:** TanStack Query hooks that bind React UI to the typed API — reads, mutations, query-key invalidation, polling, and offline queueing.
- **Inputs:** `childId`, request params, mutation payloads.
- **Outputs:** Query/mutation results keyed per resource (see table below).
- **Owns:** Query keys, cache invalidation, optimistic updates (profile), 60s crisis polling, 2s tablet-event flush queue, active-child localStorage tracking, instructional decision/review-queue queries.
- **Does not own:** Server business logic, API contract definitions.
- **Dependencies:** `@shared/routes`, `apiFetch`/`queryClient`, `localStorage`.
- **Files:** `client/src/hooks/use-active-child.ts`, `use-adaptive-state.ts`, `use-auth.ts`, `use-behavior-events.ts`, `use-behavior-patterns.ts`, `use-behavior-phase3.ts`, `use-behavior-recommendations.ts`, `use-child-profile.ts`, `use-child-safety-signal.ts`, `use-crisis-events.ts`, `use-instructional-safety.ts`, `use-learner-journey.ts`, `use-mobile.tsx`, `use-prompts.ts`, `use-session-logs.ts`, `use-skill-assessment.ts`, `use-tablet-events.ts`, `use-tablet-events-list.ts`, `use-toast.ts`, `use-tts.ts`, `use-voice-analytics.ts`, `use-voice-sample-delete.ts`, `use-voice-sample-upload.ts`

---

### L2 · API Gateway — Express

#### Component: Route Registrar (Core API)
- **Purpose:** Orchestrates registration of all core HTTP handlers — auth, children, session logs, tablet/behavior events, patterns, recommendations, care plan, prompts, assessment, voice, adaptive, email/webhooks, **Learn & Play** (feature-gated), **instructional safety** — with auth + ownership checks. Handlers live in domain registrars under `server/routes/`; `server/routes.ts` is the thin orchestrator. Also registers **`GET /health`** (liveness, no I/O) and **`GET /ready`** (Postgres if `DATABASE_URL`, Redis PING if `REDIS_URL`).
- **Inputs:** HTTP requests (validated via `@shared/routes` Zod contracts).
- **Outputs:** JSON responses; side effects into storage, adaptive engine, instructional `commit`, and crisis evaluation on ingest.
- **Owns:** Request routing composition, shared `sessionMiddleware` + `/api` rate limit, `/health` + `/ready`, `/api` JSON-404 fallback, wiring order of domain registrars + Phase 4.
- **Does not own:** Business computation (delegated to services), contract definitions, board-pack data (registry), XTTS model, readiness SQL (delegated to `readinessHandler`).
- **Dependencies:** `@shared/routes`, `@shared/communicationBoards` (ingest validation), `storage`, `auth`, `security/*`, `adaptiveEngine`, `behaviorPhase3`, `crisisEngine`, `registerPhase4Routes`, `registerLearnAndPlayRoutes`, `registerInstructionalSafetyRoutes`, `voiceTtsProxy`, `voiceSamples`, `voiceTelemetry`, `pronunciation/*`, mail modules, `readiness`.
- **Files:** `server/routes.ts` (orchestrator); `server/routes/httpContext.ts`; `server/readiness.ts`; `server/routes/register{Auth,ChildMode,ChildProfile,ParentalControls,Voice,Adaptive,AacProxy,SessionTablet,Behavior,RuleEffectiveness,EvidenceFeedback,OutcomeReport,TherapistReview,Assessment,AssessmentProxy,Mail,PlaytimeSession,PlaytimeSettings,LearnAndPlay,PlaytimeWorldState,PlayComm,InstructionalSafety,Synthetic}Routes.ts`; `server/registerPhase4Routes.ts` (therapist + crisis, incl. `POST /api/crisis/child-signal`)
- **Order (checked 2026-12-24, `server/routes.ts`):** `/health` and `/ready` → `sessionMiddleware` → `/api` rate limit → `childModeGate` → the domain registrars in the order above (`registerParentalPinResetRoutes` is registered from inside `registerParentalControlsRoutes`) → Phase 4 → the two `/api` JSON 404 fallbacks. `registerAssessmentProxyRoutes` replaces `registerAssessmentRoutes` only when `ASSESSMENT_VIA_SERVICE` is on and `ASSESSMENT_SERVICE_URL` is set. The `server/routes/*TestHarness.ts` and `playtimeSyntheticActor.ts` files are test helpers that tests import; the server never registers them.

#### Component: Server Bootstrap
- **Purpose:** Constructs the Express app + HTTP server, wires Helmet + JSON body capture + request logging, registers routes/static/Vite, and starts crons (session cleanup, 6-hour crisis sweep, failed-email retry, outbox relay). Production **exits** without `https://` `PUBLIC_APP_URL`, `DATABASE_URL` (`assertStoragePolicy`), and `RECAPTCHA_SECRET_KEY`.
- **Inputs:** Env config, `NODE_ENV`, `PORT`, optional `JSON_BODY_LIMIT`, `REDIS_URL`, `VOICE_TTS_SERVICE_URL`.
- **Outputs:** Running HTTP server (prod bind `127.0.0.1` by default); startup diagnostics (Database, Mailgun, Redis/event bus, outbox schema presence, Voice TTS URL, Object store, Observability, Transport, `PUBLIC_APP_URL`); scheduled crons + outbox relay handle.
- **Owns:** Middleware order, path-aware JSON body limit (100kb default; raised only on `/api/communication/voice-enroll` and `/api/communication/voice-sample`, about 104 MB). On those two paths the session is resolved **before** the body is read: without a valid session the request gets 401 and its body is never buffered or parsed (sweep B-8; `server/security/bodyParsers.ts`). Sanitized 5xx bodies (`clientErrorMessage` → `"Internal Server Error"`), cron scheduling guard (`__auxelCronsStarted`).
- **Does not own:** Route handlers, storage, relay publish logic (delegated to `outboxRelay`).
- **Dependencies:** `routes`, `static`/`vite`, `sessionStore`, `storage`, `registerPhase4Routes` (`runCrisisSweep`), `crisisAlerts`, `events/outboxRelay`, `startupDiagnostics`, `security/jsonBodyLimit`, `security/clientErrorMessage`.
- **Files:** `server/index.ts`, `server/log.ts`, `server/startupDiagnostics.ts`
- **Start-up checks (checked 2026-12-24):** before listening, `server/index.ts` runs these in order; any failure logs a fatal line and exits 1.

  | Check | Refuses to start when | Applies |
  |-------|-----------------------|---------|
  | `assertTransportPolicy` (`server/security/transportPolicy.ts`, `cookieSecure.ts`) | `PUBLIC_APP_URL` is missing or not `https://` (outside production, `ALLOW_INSECURE_PUBLIC_URL=1` allows `http://`); in production also when Secure cookies are turned off | Always |
  | `assertStoragePolicy` | Memory storage would be used | Production |
  | `assertRedisPolicy` (`server/security/redisPolicy.ts`) | `REDIS_URL` is unset | Production |
  | `assertObjectStorePolicy` | `OBJECT_STORE_BUCKET` is unset | Production |
  | `assertDatabaseTlsPolicy` (`server/security/databaseTlsPolicy.ts`; rules in `shared/databaseTlsPolicy.ts`, shared with auth-service) | The database URL lacks `sslmode=verify-full` to a named host, or repeats `sslmode` or `host` | Production |
  | `assertProductionTransportPolicy` (`shared/service-auth/transportPolicy.ts`) | A non-database route that carries data or credentials lacks verified TLS | Production |
  | `assertVoiceServicePolicy` | `VOICE_TTS_SERVICE_URL` is set without `VOICE_SERVICE_TOKEN` | Production |
  | `assertCaptchaPolicy` (`server/auth.ts`) | `RECAPTCHA_SECRET_KEY` is unset | Production, or `REQUIRE_CAPTCHA=1` |
  | `assertMailDeliverabilityPolicy` (`server/mailDeliverabilityPolicy.ts`, [`docs/MAIL_DELIVERABILITY.md`](docs/MAIL_DELIVERABILITY.md)) | Mail is configured with a Mailgun sandbox domain or links to a local host | Production |
  | `assertAuthVerifyViaServicePolicy`, `assertAacViaServicePolicy`, `assertAssessmentViaServicePolicy` | The sidecar's flag is on without its URL or service token | Whenever the flag is on |
  | `assertTelemetryHashPolicy` (`server/observability/telemetryIds.ts`) | No `TELEMETRY_HASH_SECRET` (or `SESSION_SECRET`), or it is the public default key or too short | Outside development and test |
  | `assertSyntheticsPolicy` (`server/synthetics/config.ts`, after the database status is known) | `SYNTHETICS_ENABLED` is on without a shared secret of at least 16 characters, or without a caregiver PIN | Whenever synthetics are on |
- **Error handler:** `createApiErrorHandler` (`server/http/apiErrorHandler.ts`) is mounted after the routes. An error keeps its own status only when it is 400–599 (anything else is a 500), and the handler logs body-parser codes, not the parser's message or body. The request log's `response_preview` is an allowlist of top-level field names and a few server-set values (`code`, `accepted`, `deduped`, `schemaVersion`), so names, Talk words and emails never reach the log (`server/http/responseLogPreview.ts`).
- **Local voice in development:** `startLocalQwenVoice` (`server/localQwenVoice.ts`) starts or reuses a local Qwen3-TTS worker beside the app without blocking start-up. It is skipped outside development, with `VOICE_AUTO_START_QWEN=0`, when an external voice service is configured, and when the bind is beyond loopback without `VOICE_SERVICE_TOKEN`.

#### Component: Static / Vite Serving
- **Purpose:** Serves the built SPA in production and the Vite dev middleware (HMR) in development.
- **Inputs:** Express app, HTTP server.
- **Outputs:** Static asset + SPA fallback handling.
- **Owns:** SPA fallback registration (after `/api` + `/health` + `/ready`).
- **Does not own:** API routing.
- **Dependencies:** Express, Vite.
- **Files:** `server/static.ts`, `server/vite.ts`

---

### L3 · Application Services — server/

#### Component: Behavior Phase-3 Service
- **Purpose:** Loads events, builds the recommendation engine context (adherence/cooldown), and produces `BehaviorRecommendations` for the API.
- **Inputs:** `storage`, `childId`, window options.
- **Outputs:** `loadBehaviorRecommendations`, `buildRecommendationEngineContext`, `severityCountsFromAbcEvents`.
- **Owns:** Server-side orchestration of the recommendations read path and engine-context assembly.
- **Does not own:** Pattern detection / ranking (delegated to `shared/behavior`), persistence.
- **Dependencies:** `storage`, `shared/behavior/recommendations`, `behaviorPipelineCache`.
- **Files:** `server/behaviorPhase3.ts`; HTTP surface `server/routes/registerBehaviorRoutes.ts`; persistence helpers `server/storage/{db,memory}/behavior.ts`

#### Component: Behavior Pipeline Cache
- **Purpose:** Optional Redis-keyed cache of pipeline results keyed by `(childId, max(occurredAt))`, with invalidation on new events.
- **Inputs:** `PipelineInput`, cache keys.
- **Outputs:** `runBehaviorPipelineCached`, get/set/invalidate, `pipelineResultToRecommendations`.
- **Owns:** Cache key derivation, TTL, invalidation.
- **Does not own:** Pipeline computation (`shared/behavior/engine`).
- **Dependencies:** `shared/behavior/engine`, Redis (optional), `sessionStore`.
- **Files:** `server/behaviorPipelineCache.ts`

#### Component: Behavior Audit Service (Care-Plan Binding)
- **Purpose:** Applies ranked recommendations to the care plan with idempotency + audit (Phase 3 closed-loop write path).
- **Inputs:** Recommendations, `childId`, idempotency key.
- **Outputs:** `applyRecommendationsWithAudit`, idempotency-key helpers.
- **Owns:** Idempotency memory, audit-event emission.
- **Does not own:** Patch derivation (`carePlanPatch.ts`), storage internals.
- **Dependencies:** `storage`, `shared/behavior/carePlanPatch`.
- **Files:** `server/behaviorAuditService.ts`

#### Component: Learner Journey Engine (server adapter)
- **Purpose:** Loads skill targets/sessions/profile and delegates to the shared learner-journey builder for the `/api/behavior/journey` endpoint.
- **Inputs:** `storage`, `childId`, window options.
- **Outputs:** `assessLearnerJourney` → `LearnerJourneyResult`.
- **Owns:** Row → domain-type mapping.
- **Does not own:** Journey computation (`shared/behavior/journey`).
- **Dependencies:** `storage`, `shared/behavior/journey`.
- **Files:** `server/journeyEngine.ts`

#### Component: Adaptive Engine (server adapter)
- **Purpose:** Loads/persists adaptive snapshots and applies events by replaying through the shared adaptive reducer/policy/landscape/uiContract chain, then **instructional-safety `commit`** for gated landscape/support decisions.
- **Inputs:** `storage`, `childId`, `AdaptiveEventEnvelope`, child `instructionalPilotOptIn` / support caps.
- **Outputs:** `getAdaptiveReadModel`, `applyAdaptiveEvent` (state + UI contract + audit); persisted `instructional_decisions` only via `commit`.
- **Owns:** Read-model assembly (only trusts an audit when its `sequenceNumber` matches the latest snapshot; otherwise recomputes `uiContract` from state); apply path that delegates sequence allocation + dual insert to `storage.createAdaptiveStateTransition`; calling `commit` for gated adaptive views.
- **Does not own:** Reducer/policy/landscape logic (`shared/adaptive`); lock/txn mechanics (storage); `evaluate` permission math (shared instructional-safety).
- **Dependencies:** `storage`, `shared/adaptive/*`, `shared/instructional-safety` (`commit`).
- **Files:** `server/adaptiveEngine.ts`
- **Tests:** `server/adaptiveEngine.test.ts` — after `SENSORY_OVERLOAD_DETECTED`, `listInstructionalDecisions` is non-empty, `communicationAlwaysAvailable` is true, and `visibleModes` includes `"communicate"`; plus idempotency / replay / concurrent apply.
- **Concurrency:** Same-child concurrent applies serialize via Postgres `pg_advisory_xact_lock` (or Memory per-child queue). Duplicate `eventId` → idempotent replay (`applied: false`). ABC ingest logs adaptive failures (`console.error`) without failing the ABC write.
- **Read route (D-41):** `GET /api/adaptive/state` returns the read model plus `assessmentSupportLevel` (the latest assessment's 1–3, or null, never a made-up default), so a locked tablet gets its baseline without the assessment route. Test: `server/routes/registerAdaptiveRoutes.supportLevel.test.ts`.
- **Only recent ABC moments drive the live tablet:** an ABC entry sends its sensory signal only when the moment happened in the last 60 minutes (`LIVE_ADAPTIVE_WINDOW_MS`, `server/routes/registerBehaviorRoutes.ts`). Older entries still count for patterns and the BLM.

#### Component: Instructional Safety Adapter
- **Purpose:** HTTP + storage adapter for instructional decisions and the human review queue. Engines **propose**; this adapter never writes `applied: true` except by calling shared `commit()`. Crisis/SOS stay **outside** `evaluate`.
- **Inputs:** Authenticated `childId` (caregiver owner via `assertOwnsChild`); decision/review payloads from `@shared/routes`.
- **Outputs:** List/get instructional decisions; review-queue rows; 403 for non-owners (therapists included).
- **Owns:** Route wiring (`registerInstructionalSafetyRoutes`), storage CRUD in `server/storage/{db,memory}/instructionalSafety.ts`.
- **Does not own:** `evaluate`/`commit` logic, strategy registry authorship, crisis firing.
- **Dependencies:** `storage`, `shared/instructional-safety`, `assertOwnsChild`.
- **Files:** `server/routes/registerInstructionalSafetyRoutes.ts`, `server/storage/db/instructionalSafety.ts`, `server/storage/memory/instructionalSafety.ts`, `server/storage/instructionalSafetyFlags.ts`

#### Component: Crisis Engine
- **Purpose:** Evaluates crisis triggers (pattern threshold, recommendation neglect, caregiver SOS, **child safety signal**), applies suppression cooldowns, and persists fired crisis events.
- **Inputs:** `storage`, `childId`, evaluation source, signal snapshots (incl. child safety-tile taps).
- **Outputs:** `evaluateCrisisTriggers`, `persistNewCrisisTriggers`, `runCrisisEvaluationForChild`, `SUPPRESSION_AFTER_RESOLUTION`.
- **Owns:** Trigger firing rules (incl. `child_safety_signal` with its own suppression window), post-resolution suppression windows.
- **Does not own:** Alert delivery (`crisisAlerts`), copy (`shared/behavior/crisisCopy`), route wiring.
- **Dependencies:** `storage`, `phase4StorageCore`, `shared/behavior/crisisCopy`, `shared/schema`.
- **Files:** `server/crisisEngine.ts`

#### Component: Crisis Alert Delivery
- **Purpose:** Delivers crisis alerts by email with retry/backoff and tracks per-recipient delivery status; retries failed emails on cron. Before each retry it re-checks that the recipient still has access to the child (an expired or revoked therapist link ends as `failed_permanent`, D-9), and a failed attempt records the provider's reason with addresses masked (MAIL-1).
- **Inputs:** `CrisisEvent`, `storage`.
- **Outputs:** `deliverCrisisAlert`, `retryFailedCrisisEmails`, retry constants.
- **Owns:** Retry schedule (`[0, 60s, 5m, 30m]`), delivery-record updates.
- **Does not own:** Crisis detection, email transport internals.
- **Dependencies:** `crisisEmail`, `storage`, `phase4StorageCore`.
- **Files:** `server/crisisAlerts.ts`, `server/crisisEmail.ts`

#### Component: Phase 4 Middleware & Storage Core (Therapist/Crisis)
- **Purpose:** Role-based access middleware (caregiver/therapist) and the Drizzle data-access functions for therapist invites/links and crisis events/deliveries/suppression.
- **Inputs:** Requests (roles), DB handle, therapist/crisis records.
- **Outputs:** `requireCaregiver`/`requireTherapist`/`assertTherapistAccessToChild`; `db*` therapist + crisis functions; `sessionRole`.
- **Owns:** Therapist authorization checks, Phase-4 SQL access.
- **Does not own:** Higher-level crisis logic, route composition.
- **Dependencies:** `db`, `shared/schema`.
- **Files:** `server/phase4Middleware.ts`, `server/phase4StorageCore.ts`
- **Access rules:** `assertTherapistAccessToChild` requires an **active** link. Read paths increasingly use [`assertChildAccess`](server/security/childAccess.ts) (caregiver owner **or** active therapist link); therapist reads are appended to `therapist_access_log`. Caregiver revoke: `DELETE /api/therapist/invites/:inviteId` (invite + matching link). Invites use `expiresAt` (`expiresInDays` 1–30, default 3); accept marks late tokens `expired`.

#### Component: Therapist Auth
- **Purpose:** Generates and verifies hashed therapist invite tokens.
- **Inputs:** Raw/stored token.
- **Outputs:** `generateInviteToken`, `verifyInviteToken`.
- **Owns:** Invite token hashing (`randomBytes(24)` → 48-char hex).
- **Does not own:** Invite persistence, expiry/revoke lifecycle (routes + storage).
- **Dependencies:** `crypto`.
- **Files:** `server/therapistAuth.ts`

#### Component: Voice TTS Proxy & Telemetry
- **Purpose:** Proxies **multi-clip** enrollment and TTS synthesis (buffered + streaming) to the Coqui XTTS microservice; persists at most **one object-store reference sample per child** (fallback `speaker_wav`); warms the model; records privacy-safe voice telemetry.
- **Inputs:** Enroll clip buffers (wizard multi-clip), TTS request bodies, voice sample buffers, telemetry events, warmup requests.
- **Outputs:** `proxyVoiceEnroll` → averaged enrollment id on the voice-service (stored server-only in `voice_enrollments`; VERIFY-2); `proxyVoiceSynthesis(Stream)`; `warmVoiceService`; `storeVoiceSample`/`getVoiceSample`/`deleteVoiceSample`; telemetry recorders + serializers; health probe.
- **Owns:** Proxy multipart framing, sample object-store keys (`voice-samples/{childId}.*`), telemetry consent gating (`canCollectChildVoiceTelemetry`), enrollment → profile voice fields (`enrollmentStatus`, `ttsMode: server`, optional `defaultTone`, `enrollmentClipCount`).
- **Does not own:** Actual synthesis / latent math (voice-service), UI.
- **Dependencies:** `VOICE_TTS_SERVICE_URL`, `objectStore`, `storage`, `shared/schema`.
- **Files:** `server/voiceTtsProxy.ts`, `server/voiceSamples.ts`, `server/voiceTelemetry.ts`
- **Clarify:** “One reference clip” means the object-store sample, **not** single-phrase enrollment. Enrollment is multi-clip → one averaged latent (server-only enrollment id, exchanged per speak request for a single-use handle) — see [`docs/VOICE.md`](docs/VOICE.md).

#### Component: AAC Service Proxy (monolith cutover adapter)
- **Purpose:** When `AAC_VIA_SERVICE=1`, forwards board fetch and tablet-event ingest to the aac-service sidecar while preserving monolith auth (`assertOwnsChild`, session cookie). Lets the client use either direct aac-service URLs (`VITE_AAC_VIA_SERVICE`) or same-origin proxy paths during staged cutover.
- **Inputs:** Authenticated requests with `childId`; board query params (`prevTileId`, enabled boards); tablet-event payloads with optional `Idempotency-Key`.
- **Outputs:** Proxied `GET /v1/boards` responses (dual-order tiles); proxied `POST/GET /v1/tablet-events`; error mapping when aac-service is unreachable (client falls back to static registry for boards).
- **Owns:** HTTP client wiring in `aacServiceClient.ts`, route registration in `registerAacProxyRoutes.ts`, env flag gating.
- **Does not own:** Board catalog seeding (shared registry + aac-service store), inference reorder (aac-service), dual-write to `aac.tablet_events` (behavior storage when `AAC_SCHEMA_DUAL_WRITE=1`).
- **Dependencies:** `AAC_SERVICE_URL`, aac-service OpenAPI shapes, `@shared/aac-service` Zod parsers.
- **Files:** `server/aacServiceClient.ts`, `server/routes/registerAacProxyRoutes.ts`, `client/src/lib/aac/viaService.ts`, `client/src/hooks/use-aac-boards.ts`

#### Component: Pronunciation Prepare Service
- **Purpose:** Authoritative speakable-text preparation for TTS — load child/global overrides from Postgres, apply the shared layered pipeline (normalize → exceptions → G2P → passthrough), and expose CRUD for caregiver overrides.
- **Inputs:** Raw display text, `childId`; override create/update/delete payloads.
- **Outputs:** `{ speakable, g2pTokens, passthroughTokens, overrideCount }`; override rows for Configuration.
- **Owns:** DB-backed exception maps, G2P adapter wiring, prepare-for-child orchestration used by `/api/voice/prepare-speakable` and speak/stream routes.
- **Does not own:** TTS synthesis, tablet Yes/Fix UI, seed catalog authorship (`shared/pronunciation/seedExceptions`).
- **Dependencies:** `storage` / Drizzle `pronunciation_overrides`, `shared/pronunciation/*`, optional G2P backend.
- **Files:** `server/pronunciation/{prepareForChild,store,g2p}.ts`, `shared/pronunciation/{prepareSpeakableText,seedExceptions,types}.ts`, `migrations/030_pronunciation_overrides.sql`

#### Component: Auth & Session Services
- **Purpose:** Password hashing + reCAPTCHA verification, and the runtime session store (Redis-backed when `REDIS_URL` set, else DB/hashed-token). Production **requires** `RECAPTCHA_SECRET_KEY` (`REQUIRE_CAPTCHA=0` ignored).
- **Inputs:** Passwords, recaptcha tokens, session snapshots.
- **Outputs:** `hashPassword`/`verifyPassword`, `verifyRecaptchaV2/V3`, `getRuntimeSessionStore`.
- **Owns:** argon2id hashing (`security/password.ts`), legacy scrypt verify + upgrade-on-login, session lifecycle abstraction.
- **Does not own:** Route wiring.
- **Dependencies:** `crypto`, Redis (optional), `db`.
- **Files:** `server/auth.ts`, `server/sessionStore.ts`, `server/security/password.ts`

#### Component: Security Middleware
- **Purpose:** Auth/ownership middleware, rate limiting (global + auth + OTP), and token/OTP hashing utilities.
- **Inputs:** Requests, tokens, email addresses.
- **Outputs:** `requireAuth`/`assertOwnsChild`/`assertChildAccess`, `apiRateLimit`/`authRateLimit`/`rateLimit`, `checkOtpSendRateLimit`, `generateToken`/`hashToken`/`generatePasswordResetOtp`.
- **Owns:** Rate-limit windows (300/min API, 10/15min auth, 3/10min OTP), IDOR ownership assertion for caregivers, therapist read helper with audit logging.
- **Does not own:** Business logic, session storage. Tablet ingest, instructional writes, and ABC create remain caregiver-write; therapist write → 403. Rollout of `assertChildAccess` on additional read routes is ongoing — do not assume every `childId` route allows therapists yet.
- **Dependencies:** Express, `crypto`.
- **Files:** `server/security/authMiddleware.ts`, `rateLimit.ts`, `otpSendRateLimit.ts`, `token.ts`, `password.ts`

#### Component: Child-Mode Gate (locked tablet)
- **Purpose:** While a session is in child mode (the tablet handed to the child), only an explicit allowlist of API routes can be reached, and only for the one pinned child.
- **Inputs:** `req.childMode` (`active`, pinned `childId`), method and path, `childId` in the query, body or path.
- **Outputs:** `next()`, or `403 CHILD_MODE_LOCKED` (counted by `recordChildModeBlocked`).
- **Owns:** `CHILD_MODE_ALLOWED_ROUTES` (fail-closed: a new route is blocked until listed); pinning (AUTHZ-1 F-6): a read naming a stale or sibling child is rewritten to the pinned child on copies of the query/body; a write naming another child is refused; a sibling id in the path is refused; the child safety signal is pinned, never refused, so a child's alert always goes through.
- **Does not own:** Per-route ownership checks (`assertOwnsChild` / `assertChildAccess` still run), the PIN to leave child mode (`POST /api/child-mode/exit`).
- **Consequence for features:** data a locked tablet needs must come through an allowlisted route. Example: the assessed support level travels on `GET /api/adaptive/state` because `GET /api/skill-assessment` is not allowlisted.
- **Files:** `server/security/childModeGate.ts` (mounted globally in `server/routes.ts`)

#### Component: Email & Mail Ingestion
- **Purpose:** Outbound transactional email (password reset, invites, crisis) with multi-provider fallback, plus inbound Mailgun webhook ingestion, stored-message sync, and object-store persistence of raw MIME.
- **Inputs:** Recipients + templates; Mailgun webhooks + stored messages.
- **Outputs:** `sendPasswordResetEmail`/`sendPasswordResetOtpEmail`, Mailgun send/verify/list/retrieve, `syncThirdPartyTestInbox`/`ingestThirdPartyWebhook`/`getThirdPartyMessageDetail`.
- **Owns:** Provider selection (Mailgun → SMTP → Resend → none), webhook signature verification, inbound normalization.
- **Does not own:** DB schema, object-store backend.
- **Dependencies:** Mailgun/SMTP/Resend, `objectStore`, `db`, `appUrl`.
- **Files:** `server/passwordResetEmail.ts`, `server/mailgun.ts`, `server/mail/service.ts`, `server/mail/providers/mailgunAdapter.ts`, `server/mail/providerTypes.ts`, `server/crisisEmail.ts`, `server/appUrl.ts`

#### Component: Object Store
- **Purpose:** S3/R2-style blob storage abstraction (raw inbound mail, normalized payloads, attachments, voice samples) with a local-filesystem fallback.
- **Inputs:** Object keys + buffers.
- **Outputs:** `getObjectStore` → put/get/list interface.
- **Owns:** Backend selection (`OBJECT_STORE_BUCKET` vs `uploads/object-store/`).
- **Does not own:** What is stored (callers decide).
- **Dependencies:** AWS SDK / filesystem.
- **Files:** `server/objectStore.ts`

#### Component: Temporary Emergency Account (removed)
- **Purpose:** Formerly a non-production seed account (`server/temporaryEmergencyAccount.ts`). **Deleted** — do not restore a backdoor user. Local access is signup/login (captcha skipped only when `NODE_ENV !== "production"` and keys are unset).
- **Files:** none (removed)

#### Component: Transactional Outbox & Domain Events
- **Purpose:** Reliably publish domain-significant writes to Redis Streams without coupling API latency to stream consumers — producers insert `outbox_events` in the same Postgres transaction as the domain row; a background relay claims unpublished rows and `XADD`s JSON envelopes.
- **Inputs:** Domain writes that emit envelopes (`communication_tap`, ABC create, crisis fire); relay env (`OUTBOX_RELAY_INTERVAL_MS`, `OUTBOX_RELAY_BATCH_SIZE`, `OUTBOX_MAX_ATTEMPTS`, `REDIS_URL`, `REDIS_PREFIX`).
- **Outputs:** Unpublished → published `outbox_events` rows; stream entries on `{prefix}:events` (default `auxel:events`) with a single `json` field; no-op relay when Redis is absent.
- **Owns:** Envelope builders, claim/`FOR UPDATE SKIP LOCKED` batch processing, relay tick/shutdown, stream publish helper, Zod event schemas (`communication_tap.logged.v1`, `behavior_event.created.v1`, `crisis.fired.v1`).
- **Does not own:** In-process adaptive/crisis side effects (still dual-path on the API until Phase 6 stream consumers); consumer business logic.
- **Dependencies:** `storage` (`processUnpublishedOutboxBatch`, outbox insert helpers), `ioredis`, `@shared/events/*`.
- **Files:** `server/events/outboxRelay.ts`, `outboxEnvelopes.ts`, `redisClient.ts`; `shared/events/{schemas,publish,consume,keys,index}.ts`; [`docs/EVENTS.md`](docs/EVENTS.md)
- **Consumer contract:** At-least-once — dedupe on `envelope.eventId` before side effects.

#### Component: Feature Registry & Release Manifest
- **Purpose:** One declaration of every release-controlled feature (Learn & Play and its Playtime sub-flags, assessment AI analysis, source evidence `ragEvidence` / `RAG_EVIDENCE`) and how its flag is read, so what the release manifest reports is what the code does.
- **Inputs:** Environment values (`1`/`true`/`yes` on, `0`/`false`/`no` off, anything else off), the production/development distinction, the approved values in `release/v1.0.features.json`.
- **Outputs:** `isFeatureEnabled(id, env, side)` / `resolveFeature` (server and client); `npm run release:manifest [-- --expect <file>]`, which fails when the build's defaults differ from the approved values.
- **Owns:** The list of release-controlled features, parsing, parent/child nesting (a sub-flag is off when its parent is), production defaults (all off).
- **Does not own:** Feature behaviour, per-child settings, assessment gates (`GATE_VERDICT`).
- **Dependencies:** none beyond `process.env` / `import.meta.env`.
- **Files:** `shared/featureRegistry.ts`, `shared/releaseManifest.ts`, `scripts/release-manifest.ts`, `release/v1.0.features.json`
- **Tests:** `shared/featureRegistry.test.ts`; `shared/featureRegistry.wiring.test.ts` (fails when a registered feature is read around the registry, or never read through it).
- **V1.0 values (checked 2026-12-24):** 9 flags, all `false`: `learnAndPlay` and its five sub-flags `lapThemeResolver`, `lapCaregiverOverride`, `lapKidOnboarding`, `lapIllustratedWorld` and `lapGameFeel`; `assessmentAiAnalysis`; `ragEvidence`; `uiRefresh`. Talk, crisis, caregiver and therapist tools, the BLM and the safety gate are always on and not listed.

#### Component: Release Control & V1 Validation Registry
- **Purpose:** One place each for what V1 must prove, what has been proved, and what is left to do, all checked in CI so they can't drift from the code.
- **Files and checks:**

  | File | What it holds | Check / render |
  |------|---------------|----------------|
  | `release/v1-validation-registry.json` (owner-only) | One entry per V1 feature (28 entries) tied to the spec sections and amendments in `docs/v1_intel`; spec sections and amendments with no entry must be listed as such | `npm run check:v1-registry` validates it against the spec, the release flags, the V1.0 manifest, the evidence ledger, the test gates and the files on disk; `npm run render:v1-registry` writes `docs/release/V1_VALIDATION_STATUS.md` (status is derived, never stored) |
  | `release/v1-evidence-ledger.json` | 48 criteria, each with its required evidence level, best passing evidence and plan items | `npm run check:evidence-ledger` (with `RELEASE_CANDIDATE_SHA`, it also requires passing, unexpired evidence at that commit); `npm run render:release-control` writes `docs/release/v1-evidence-ledger.md` |
  | `release/v1-execution-board.json` | Every V1 task, its priority and evidence | Same commands; renders `docs/release/v1-execution-board.md` |
  | `release/test-gates.json` | 36 release gates across ten areas (reliability, security, performance, function, BLM, accessibility, privacy, operations, usability, retention), each with a test type and a criterion; thresholds stay "proposed" until the owner confirms them ([`docs/TEST_REQUIREMENTS.md`](docs/TEST_REQUIREMENTS.md)) | Read by `check:v1-registry` |
  | `release/blm-signoffs.json`, `release/blm-wall-exceptions.json` (owner-only) | BCBA-signed BLM pairs; approved changes to walled BLM paths | See BLM Sign-off & Server Safety Gate |

- **CI drift guard:** the CI job re-renders each Markdown file and fails on `git diff --exit-code`, so a JSON edit without a re-render fails.
- **Related checks:** `npm run check:conformance` (conformance matrix), `check:blm-evidence`, `blm:signoff-packet` (prepares the BCBA packet; it never signs), `check:metric-labels` (every metric is in `docs/observability/metric-registry.json` with fixed labels).
- **Files:** `scripts/v1-registry.ts`, `scripts/release-control.ts`, `scripts/release-manifest.ts`, `scripts/check-conformance-matrix.ts`, `scripts/check-metric-labels.ts`, `release/*`

#### Component: Account Deletion
- **Purpose:** In-app deletion of a caregiver's account, their children's data and every stored object, so nothing child-linked remains.
- **Inputs:** `DELETE /api/auth/account` with the password again; the table list in `server/accountDeletion/childDataTables.ts`.
- **Outputs:** One transaction that deletes the account's rows and records each stored object (voice samples, mail blobs) in `pending_object_deletions`; sessions revoked before and after; objects then deleted (10 s limit each), failures left for the hourly sweeper (never-tried and least-recently-tried first, one sweep at a time); one `account_deleted` log line (user id, pending count).
- **Owns:** Deletion order and the failure rules.
- **Does not own:** Backups, logs, the email provider's records, the Redis event stream and voice-service embeddings (not covered yet).
- **Dependencies:** `storage` (`getAccountDeletionPlan`, `deleteAccountData`, pending-deletion methods), the session store, the object store.
- **Files:** `server/accountDeletion/deleteAccount.ts`, `server/accountDeletion/pendingObjectDeletions.ts`, `server/accountDeletion/childDataTables.ts`, `server/storage/db/accountDeletion.ts`, `server/storage/memory/accountDeletion.ts`
- **Tests:** `server/accountDeletion/*.test.ts`; `test/system/account-deletion.system.test.ts` (Postgres: one family removed and another intact, atomicity, and a drift guard that fails when a table is not classified).

#### Component: Object Store
- **Purpose:** Blob storage for voice samples and mail (`getObjectStore()`): S3-compatible when `OBJECT_STORE_BUCKET` is set, local files otherwise.
- **Inputs:** Object keys and bodies. **Outputs:** put/get/delete/metadata.
- **Owns:** Key containment (a key must resolve inside the local root; a path-escaping key is refused), local files `0600` in a `0700` root, S3 timeouts (5 s connect, 10 s request, thrown rather than logged).
- **Does not own:** Encryption at rest (host or bucket), which objects exist (callers; account deletion records them).
- **Files:** `server/objectStore.ts`, `server/security/objectStorePolicy.ts` (production refuses to start without a bucket)

#### Component: Graceful Shutdown & Readiness
- **Purpose:** SIGTERM/SIGINT stop the process in order without cutting requests: stop recurring jobs, report not ready, stop accepting, let in-flight requests finish (`SHUTDOWN_DRAIN_TIMEOUT_MS`), then stop the outbox relay, OpenTelemetry and the Postgres pool.
- **Owns:** The ordered steps, the drain bound, the draining state behind `/ready` (503 `{status:"draining"}`). `/health` is liveness only.
- **Files:** `server/gracefulShutdown.ts`, `server/readiness.ts`, `server/index.ts`

#### Component: Source Evidence (RAG)
- **Purpose:** Shows caregivers what published sources say about each idea the BLM recommended, without ever changing which ideas are recommended (ADR [015](docs/adr/015-rag-evidence-annotation.md); RAG-1, RAG-2; board rows P5.6/P5.8, D-44, D-45).
- **Inputs:** The BLM's ranked interventions (`interventionId` + `triggeredByPatterns`); the evidence index; the `ragEvidence` flag.
- **Outputs:** An optional top-level `evidence` field on `GET /api/behavior/recommendations`: `{ rulesetVersion: "rag-annotate-1", byIntervention: { [id]: { rule: "E1"|"E2"|"E3", records ≤ 3, cautions } } }`. Absent when the flag is off or anything fails; every other field is byte-for-byte the BLM's.
- **Owns:**
  - **Retrieval** (`server/rag/retrieve.ts`): the query is built only from BLM ids and the fixed `RETRIEVAL_VOCABULARY`, never child data or free text; 300 ms budget; a timeout or error returns null (never a partial map); `evidenceForRecommendations` adds E1–E3.
  - **Indexes** (`server/rag/evidenceIndex.ts`): `PostgresEvidenceIndex` (full-text `rag_chunks.tsv` + approved `rag_chunk_tags`, sources `granted` and not past `review_due`, deterministic order: tag rank, text rank, evidence id) and `MemoryEvidenceIndex` with the same rules; `defaultEvidenceIndex()` picks Postgres when there is a database, else an empty corpus (all E3).
  - **Annotation** (`shared/rag/annotate.ts`, pure): E1 cited passages, E2 adds "Review this with a clinician before using it" plus each passage's limitations, E3 "No published source in AuXel's library covers this yet."
  - **Ingestion** (`server/rag/ingest.ts`, offline CLI only, `npm run rag:ingest -- register|ingest|approve-tag|reject-tag|proposed`): splits a permitted source by heading, proposes tags; a named person must approve each tag before it can be retrieved.
  - **Caregiver feedback + weights** (`POST /api/behavior/evidence-feedback`, `runEvidenceWeightsJob`): 404 `FEATURE_DISABLED` while RAG is off; the daily weights job is scheduled only with RAG on (`scheduleEvidenceWeightsJob`, D-21); weights are shadow-only.
- **Does not own:** Recommendation selection, ranking, eligibility or gating (the BLM and the gate). `shared/behavior/**` may not import RAG (guard test); the join happens in the route handler (`server/routes/registerBehaviorRoutes.ts`, injectable `BehaviorRouteDeps` for tests).
- **UI:** `RecommendationSources` in `client/src/components/behavior/RecommendationCard.tsx`, used by the Overview card and the ABC Log list: a "Sources" region set apart from the idea; excerpt ≤ 280 characters; only `http(s)` URLs become links; nothing renders without evidence, so with RAG off the cards are unchanged.
- **Content rule:** no source is ingested without recorded written permission (`rag_sources.permission_status = 'granted'` with a `permission_ref`). Autism Speaks content waits for `P5.permission`; source text is never hard-coded.
- **Files:** `server/rag/*`, `shared/rag/*`, `migrations/081_rag.sql`
- **Tests:** `server/rag/rag.test.ts`; `server/routes/registerBehaviorRoutes.evidence.test.ts` (flag off/on, E1/E2/E3, failing or unopenable index, client schema keeps `evidence`); `test/system/rag-evidence-index.system.test.ts` (the Postgres query itself; added after a SQL syntax error made every Postgres search fail silently); `RecommendationCard.test.tsx`, `AbcLog.test.tsx`.

#### Component: Parental Controls, PIN & Screen Time
- **Purpose:** The caregiver PIN that keeps a locked tablet locked, "Forgot your PIN?" by email (PIN-1, [`docs/backlog/PIN-1-forgot-pin-email-reset.md`](docs/backlog/PIN-1-forgot-pin-email-reset.md)), and per-child screen-time limits.
- **Inputs:** `GET/PATCH /api/parental-controls`, `PUT /api/parental-controls/pin`, `POST /api/parental-controls/pin/verify`, `POST /api/parental-controls/pin/forgot`, `POST /api/parental-controls/pin/reset`, `POST /api/parental-controls/usage` (whole-minute ticks), `GET /api/parental-controls/usage/status`, `POST /api/parental-controls/usage/grant`; `POST /api/child-mode/enter|exit`, `GET /api/child-mode/status`.
- **Outputs:** `pinIsSet` / `pinLockEnabled` (never the hash); the screen-time status and lock reason (`daily_limit` or `outside_window`); the child-mode lock for this session.
- **Owns:**
  - **The PIN:** one `parental_controls` row per caregiver, hashed with the password hasher. 5 wrong tries lock it (`PARENTAL_PIN_MAX_FAILED_ATTEMPTS`); verify is limited to 5 a minute, forgot and reset to 10 a minute.
  - **The reset code:** the server decides when "Forgot your PIN?" is offered (after three wrong tries or a lockout). The code goes to the account's own address only, is stored as a SHA-256 hash, lasts 2 minutes, allows 5 tries and works once (migration `092`). The email carries no PIN and no child name (`server/parentalPinResetEmail.ts`).
  - **The child-mode lock:** keyed by the hashed session token in `child_mode_locks`. Therapists can't enter child mode, and leaving it needs the PIN.
  - **Screen time:** settings on `child_profiles.screen_time_settings`, usage in `child_screen_time_usage` (one row per child per day), curfew windows that can wrap midnight. A start equal to the end means no limit. It uses server wall-clock time: no per-family time zone exists yet. The caregiver can grant +15 minutes after the PIN (`SCREEN_TIME_GRANT_MINUTES`).
- **Does not own:** Which API routes a locked tablet reaches (Child-Mode Gate). Talk: a screen-time lock restricts Playtime only, and `ScreenTimeLockedScreen` is a banner above the Talk board ("Talk is still here."), never a replacement for it.
- **Files:** `shared/parentalControls.ts`; `server/routes/registerParentalControlsRoutes.ts`, `registerParentalPinResetRoutes.ts`, `registerChildModeRoutes.ts`; `server/parentalPinResetEmail.ts`; `server/storage/{db,memory}/parentalControls.ts`, `server/storage/{db,memory}/childModeLocks.ts`; client `client/src/hooks/use-parental-controls.ts`, `use-pin-entry.ts`, `use-screen-time.ts`, `use-child-mode.ts`; `client/src/pages/child/tablet/{PinExitModal,PinEntryPad,ForgotPinPanel,ScreenTimeLockedScreen}.tsx`; `client/src/components/ChildModeLockedScreen.tsx`.

#### Component: BLM Sign-off & Server Safety Gate
- **Purpose:** The server re-decides every BLM recommendation for the real child before a caregiver sees it or applies it (C-2 F2). The pipeline itself stays pure and cacheable.
- **Inputs:** The BLM's ranked interventions and their rule ids (`${patternId}→${interventionId}`); the child's context, built from server state only (`instructionalContextForChild`: live operator flags, the child's adaptive choice cap, pilot opt-in); `release/blm-signoffs.json`.
- **Outputs:** One `InstructionalSafetyDecision` per intervention (`gateDecisionFor`). The refusal reason is one of these:
  - `unsigned_rule`: the pair has no sign-off, in production with `BLM_REQUIRE_SIGNOFF=1`;
  - `feature_off`: the idea needs a feature this release has off (`START_SHORT_LEARN_LESSON` while Learn & Play is off, A-13);
  - the instructional-safety reasons.
- **Owns:**
  - **Sign-off rules:** a sign-off counts only for the rule-set version it names, at strength Strong or Moderate. An unknown field in the file makes the whole file invalid, so nothing counts as signed (D-11). For now (owner, 2026-12-24) sign-off is not required: unsigned pairs stay eligible everywhere, labelled "Not yet checked by a behavior specialist". With `BLM_REQUIRE_SIGNOFF=1`, production refuses them again.
  - **The order:** the gate runs `evaluate`, then sign-off, then feature availability.
  - **Pipeline limits:** `server/behaviorSafetyFlags.ts`: the window loader mode (`BEHAVIOR_WINDOW_LOADER`: legacy, shadow or active; staging defaults to shadow) and event caps (default 8,000, hard cap 15,000).
- **Does not own:** What the BLM selects (walled `shared/behavior/**`), who may sign (owner-only files under CODEOWNERS), the walled-path exceptions in `release/blm-wall-exceptions.json` (a walled BLM path may change only when an entry lists it for the current `RULESET_VERSION` in `shared/behavior/rulesetVersion.ts` and the owner has filled `approvedBy`).
- **Files:** `server/behaviorGate.ts`, `server/instructionalContext.ts`, `server/behavior/signedPairs.ts`, `server/behavior/featureAvailability.ts`, `server/behaviorSafetyFlags.ts`, `release/blm-signoffs.json`, `release/blm-wall-exceptions.json`
- **Tests:** `server/behavior/signedPairs.test.ts`, `signedPairs.override.test.ts`, `featureAvailability.test.ts`.

#### Component: Rule Effectiveness (operator only)
- **Purpose:** A daily batch that records how each live BLM rule did, for review ([`docs/behavior/RULE_EFFECTIVENESS.md`](docs/behavior/RULE_EFFECTIVENESS.md)). It never feeds the BLM, the gate or the client.
- **Inputs:** Care-plan items, completions, outcome snapshots and high-severity ABC events.
- **Outputs:** Closed cohort weeks, written once, plus review flags. `GET /api/behavior/rule-effectiveness` returns closed weeks and the current trailing windows, with small cells withheld.
- **Owns:** The batch takes a transaction advisory lock and only inserts, so overlapping runs can't double-count a week. The route is authorised by `x-auxel-operator-token` = `OPERATOR_API_TOKEN` (constant-time compare), never by a family session. Without the token, or with a wrong one, it answers 404 as if absent, and it takes no parameters, so answers can't be compared to single out a family.
- **Files:** `server/behavior/ruleEffectivenessJob.ts`, `shared/behavior/ruleEffectiveness.ts`, `server/routes/registerRuleEffectivenessRoutes.ts`, `server/storage/{db,memory}/ruleEffectiveness.ts`

#### Component: Caregiver Guidance, Outcome Reports & Therapist Reviews
- **Purpose:** The Overview's single "This week" section, the caregiver's own report on each idea, and a structured review channel with the linked therapist ([`docs/behavior/CAREGIVER_GUIDANCE.md`](docs/behavior/CAREGIVER_GUIDANCE.md), [`docs/behavior/REPORTING_AND_REVIEW.md`](docs/behavior/REPORTING_AND_REVIEW.md), ADR [019](docs/adr/019-feedback-contract-and-ownership.md)).
- **Guidance:** four parts, always in this order: "What we've seen", "In your plan", "Needs review", "What to do next" (`GUIDANCE_PARTS`).
  - A plan item moves to "Needs review" when the BLM marks it stalled, or when the caregiver's latest report is "Didn't help", "Not a fit" or "Needs support".
  - "What to do next" shows only ideas not already in the plan, so each idea appears once.
  - Placement is pure (`client/src/lib/caregiverGuidance.ts`), and the section carries the medical notice.
- **Outcome reports:** `POST /api/behavior/outcome-reports` records "Tried it", "Helped", "Didn't help", "Not a fit" or "Needs support". `GET` returns the window, plus the newest report per idea and plan item at any age.
  - A report that names a plan item must name this child's item for the same idea (`server/routes/planItemCheck.ts`: 403 for another child's item, 422 for another idea).
  - A report about an item that a plan replace removed carries `previousPlan` and shows only as a suggestion (D1, [`docs/backlog/D1-previous-plan-report-suggestions.md`](docs/backlog/D1-previous-plan-report-suggestions.md)).
  - A report is not a completion: no cooldown, no adaptive effect, no pipeline-cache change.
- **Therapist reviews:**
  - **Caregiver:** `POST /api/behavior/reviews/requests` (no free text; an identical open request is returned instead of a second), `GET /api/behavior/reviews`, `POST /api/behavior/reviews/:id/decision` (Agree / Not now / Let's discuss, on a reviewed row only, else 409).
  - **Therapist** (active, unexpired link): `GET/POST /api/therapist/children/:childId/reviews`.
  - Nothing here writes the care plan or the child's settings; the caregiver makes any change.
- **Isolation:** no BLM, crisis or rule-effectiveness module reads reports or reviews (`outcomeReportIsolation.test.ts`).
- **Files:** `server/routes/registerOutcomeReportRoutes.ts`, `registerTherapistReviewRoutes.ts`, `planItemCheck.ts`; `shared/behavior/feedbackContract.ts`; `server/storage/{db,memory}/outcomeReports.ts`, `therapistReviews.ts`; client `client/src/components/guidance/*`, `client/src/components/review/{ReviewCard,TherapistReviewPanel}.tsx`, `client/src/hooks/use-outcome-reports.ts`, `use-therapist-reviews.ts`, `use-guidance-actions.ts`, `client/src/components/metrics/MetricSource.tsx` (the source, window and counting rule beside a number).

#### Component: Playtime server (off in V1)
- **Purpose:** Server side of Playtime (My World): caregiver settings for which worlds and domains are allowed, the play session lifecycle, and world progress.
- **Inputs:** `/api/playtime/settings` (+ `/child-view`), `/api/playtime/session/{start,activate,heartbeat,end,status}`, `/api/playtime/world-state/*`.
- **Owns:** Every route answers 404 `FEATURE_DISABLED` while `learnAndPlay` is off, which is the V1.0 value.
  - **Settings:** read one way only (`loadPlaytimeSettings`): `null` means all allowed, `[]` means nothing. A stored list in which every id is unknown fails closed and is counted.
  - **World progress:** written in one place only (`worldProgressLedger.ts`), which takes exactly a child and a catalog item, so no score or correctness flag can be passed in.
- **Files:** `server/routes/registerPlaytime{Session,Settings,WorldState}Routes.ts`, `server/playtime/*`, `server/storage/{db,memory}/playtime*.ts`, `server/lapThemeFlags.ts`, `server/learnAndPlayEnabled.ts`; CI `check:playtime-*` scripts.

#### Component: Synthetic Monitoring
- **Purpose:** Scheduled browser journeys against staging that check the real app works, using a reserved pool of synthetic accounts ([`docs/MAPS_SYNTHETIC_TESTING.md`](docs/MAPS_SYNTHETIC_TESTING.md), [`docs/backlog/SYN-2-synthetic-personas.md`](docs/backlog/SYN-2-synthetic-personas.md)).
- **Inputs:** `SYNTHETICS_ENABLED`, `SYNTHETICS_SHARED_SECRET`, the caregiver PIN for synthetic accounts; `/internal/synthetics/{provision,lease,release,reset-new-caregivers,sweep}` (POST) and `/internal/synthetics/leases` (GET).
- **Owns:**
  - **The account pool:** 13 leased accounts (4 per caregiver persona and one therapist), plus disposable accounts that a journey deletes, plus fresh sign-ups on the reserved domain `synthetic.auxel.test` (`shared/synthetics/*`).
  - **Captcha and rate limits:** a request skips them only when it carries the secret **and** acts for a synthetic account. With a session, that's the signed-in account; without one, the email in the body. A body email never overrides a session (sweep B-5, `syntheticRequestBypassesCaptcha` in `server/synthetics/guard.ts`).
- **Runs:** `.github/workflows/synthetics.yml` (every 15 minutes, hourly at :07, daily at 08:30 UTC); 43 journey files under `test/synthetics/catalog/`; `npm run test:synthetics`.
- **Files:** `server/routes/registerSyntheticRoutes.ts`, `server/synthetics/*`, `server/storage/{db,memory}/synthetics.ts`, `shared/synthetics/*`, `test/synthetics/*`

#### Component: Not-yet-wired Infrastructure
- **Purpose:** Implemented but currently bypassed helpers — prompt cache and session-log write-behind batcher.
- **Inputs:** Prompt loader / session-log inserts.
- **Outputs:** `getCachedPrompts`/`invalidatePromptCache`; `startLogBatcher`/`enqueueLog`/`drainLogs`.
- **Owns:** Cache/queue mechanics.
- **Does not own:** Live request path (prompts + logs currently go straight to storage).
- **Dependencies:** `storage`, `shared/schema`.
- **Files:** `server/cache/promptCache.ts`, `server/queue/logBatcher.ts`

---

### L4 · Behavior Intelligence Domain

This is the domain the seed template ("Behavior Intelligence Engine") describes. In this codebase the engine is decomposed into focused, deterministic (no-LLM) modules under `shared/behavior/`, with server adapters under `server/behavior*.ts` / `journeyEngine.ts` / `crisis*.ts` and storage in `server/storage/{db,memory}/behavior.ts`. Product closed-loop map (events → patterns → care plan → outcomes → crisis/adaptive): [`docs/BEHAVIORAL_LEARNING.md`](docs/BEHAVIORAL_LEARNING.md). Observability (infra metrics vs learning-effectiveness gap): [`docs/OBSERVABILITY_BEHAVIOR.md`](docs/OBSERVABILITY_BEHAVIOR.md). Evidence citations: [`docs/behavior-evidence-map.md`](docs/behavior-evidence-map.md).

#### Component: Behavior Intelligence Engine (Pipeline)
- **Purpose:** Analyzes historical events to identify behavioral patterns and produce ranked, evidence-tagged intervention recommendations. Orchestrates B1 windowing → B2 pattern matching → B3 scoring → B4 inference → B6 recommendations → B7 outcome/adverse feedback.
- **Inputs:** `childId`, `behavior_events` (ABC), `tablet_events`, `windowDays`, engine context (adherence/cooldown), optional outcome context, learner profile, skill state.
- **Outputs:** `PipelineResult` / `BehaviorRecommendations` — detected patterns, confidence scores, ranked recommendations, suppressions, trace, `engineTrace`, `metricsDigest`.
- **Owns:** Pipeline sequencing, stage timing, golden-master subset.
- **Does not own:** User profiles, crisis decisions, persistence, API transport.
- **Dependencies:** `patternDetection`, `matchers/registry`, `scorePatterns`, `inferenceEngine`, `interventionRules`, `outcomeCalibration`, `evidenceMeta`.
- **Files:** `shared/behavior/engine/pipeline.ts`, `engine/types.ts`, `engine/index.ts`, `recommendations.ts`, `analytics/analyze.ts`, `shared/behaviorPatterns.ts`

#### Component: Pattern Taxonomy
- **Purpose:** The versioned source of truth for the 10 stable pattern IDs, severities, `DetectedPattern` schema, category metadata, and legacy-alias migration.
- **Inputs:** None (schema/constants).
- **Outputs:** `behaviorPatternIdSchema`, `detectedPatternSchema`, `PATTERN_TAXONOMY_META`, `normalizePatternId`, `LEGACY_PATTERN_ID_ALIASES`.
- **Owns:** Pattern-ID membership, severity enum, category labels.
- **Does not own:** Detection logic, confidence.
- **Dependencies:** `zod`.
- **Files:** `shared/behavior/patternTaxonomy.ts`

#### Component: Pattern Detection & Matchers
- **Purpose:** Computes raw metrics from events and fires the pattern heuristics (A→B correlation, severity rising/easing, context-tag load, low recovery, prompt dependency, engagement gap/steady, regulation requests), capped at 10.
- **Inputs:** ABC + tablet events, `windowDays`, config.
- **Outputs:** `computePatternMetrics`, `detectBehaviorPatterns`, `patternsToLegacyInsights`; registry matchers (`abCorrelation`, `severityRising`, `lowRecoveryRate`, `engagementGap`) + `detectPatternsWithRegistry`.
- **Owns:** Per-pattern fire rules, confidence-from-count, recovery stats.
- **Does not own:** Taxonomy (imported), conflict rules (`conflicts.ts`), windowing (`windowing.ts`).
- **Dependencies:** `patternTaxonomy`, `analytics/config`, `conflicts`, `normalize`, `recoveryConfidence`, `severityScope`, `windowing`, `shared/schema`.
- **Files:** `shared/behavior/patternDetection.ts`, `engine/matchers/registry.ts`, `matchers/types.ts`, `matchers/abCorrelation.ts`, `matchers/severityRising.ts`, `matchers/lowRecoveryRate.ts`, `matchers/engagementGap.ts`

#### Component: Intervention Catalog & Rules
- **Purpose:** The 10-item intervention catalog (copy + deep links) and the pattern→intervention map with the priority/suppression engine (cooldown, contraindication, pattern guards, dedup/merge).
- **Inputs:** `DetectedPattern[]`, engine context, `maxRecommendations`.
- **Outputs:** `INTERVENTION_CATALOG`, `PATTERN_INTERVENTION_MAP`, `evaluateInterventionRecommendations` → `{ recommendations, suppressed, trace }`.
- **Owns:** Priority formulas, cooldown/contraindication/blocked-by-pattern gates, merge logic.
- **Does not own:** Pattern detection, care-plan writes.
- **Dependencies:** `patternTaxonomy`, `zod`.
- **Files:** `shared/behavior/interventionCatalog.ts`, `interventionRules.ts`

#### Component: Inference Engine
- **Purpose:** Rule-based clinical inference layer (R1–R7; R5–R7 gated) that surfaces higher-level narratives from patterns + learner context.
- **Inputs:** `InferenceContext` (insights, metrics, config, learner profile, skill state, prompt-level distribution).
- **Outputs:** `INFERENCE_RULES`, `generateInferences` (max 4), `computePromptLevelDistribution`, `enableInferenceRulesPhase4b`.
- **Owns:** Inference rule logic + priority-zero surfacing.
- **Does not own:** Pattern detection, ranking, profile storage.
- **Dependencies:** `patternDetection`, `analytics/config`, `analytics/types`, `journey/types`, `journey/skillState`.
- **Files:** `shared/behavior/inferenceEngine.ts`

#### Component: Care-Plan Patch
- **Purpose:** Converts ranked recommendations into deterministic care-plan patch items (append vs skip) with a stable digest — the automated, non-destructive write path.
- **Inputs:** `RankedIntervention[]`, existing care-plan snapshot, patch options.
- **Outputs:** `carePlanPatchFromRecommendations` → `Result<CarePlanPatchResult, PatchError>`, `GOAL_TEXT_TEMPLATES`, `toCarePlanItemSnapshot`.
- **Owns:** Goal-text templates, existing-item cooldown, patch digest, rank validation.
- **Does not own:** DB writes, ranking, catalog copy.
- **Dependencies:** `interventionRules`, `interventionCatalog`, `primitives`.
- **Files:** `shared/behavior/carePlanPatch.ts`

#### Component: Outcome & Adherence Analytics
- **Purpose:** Computes 7-day caregiver adherence, weekly ABC frequency trend (regression slope), and weekly regulation trend; plus engine outcome calibration/adverse detection.
- **Inputs:** Completion records, ranked interventions, event slices.
- **Outputs:** `computeAdherence7d`, `computeFrequencyTrend`, `computeRegulationTrend`; `applyOutcomeFeedbackToPattern`, `detectPossibleAdverse`, `scorePatterns`.
- **Owns:** Adherence math, bucketing, trend thresholds, confidence boost/cap.
- **Does not own:** Detection, ranking, care-plan writes.
- **Dependencies:** `interventionRules`, `interventionCatalog`, `primitives`, `evidenceMeta`, `patternTaxonomy`.
- **Files:** `shared/behavior/outcomes.ts`, `engine/outcomeCalibration.ts`, `engine/scorePatterns.ts`, `analytics/analyze.ts`

#### Component: Evidence Metadata & Conflict Resolution
- **Purpose:** Maps every pattern/intervention to a citation + evidence level for BCBA transparency, and resolves mutually exclusive pattern pairs before results are returned.
- **Inputs:** Pattern/intervention IDs; detected pattern list.
- **Outputs:** `PATTERN_EVIDENCE_META`, `INTERVENTION_EVIDENCE_META`; `CONFLICTING_INSIGHT_PAIRS`, `resolveConflictingPatterns`.
- **Owns:** Citation keys, evidence levels, conflict-winner rationale.
- **Does not own:** Detection, ranking.
- **Dependencies:** `patternTaxonomy`, `interventionCatalog`, `engine/types`.
- **Files:** `shared/behavior/engine/evidenceMeta.ts`, `shared/behavior/conflicts.ts`

#### Component: Learner Journey Domain
- **Purpose:** Computes per-skill state from session logs, evaluates the 4 progression gates, classifies function hypotheses, and generates personalized feedback + next steps + milestones.
- **Inputs:** Skill targets, skill session logs, learner profile, inferences, window.
- **Outputs:** `buildLearnerJourneyResult` → `LearnerJourneyResult`; `computeSkillStateMap`, `evaluateAllProgressionGates`, `deriveFunctionHypothesis`, `generatePersonalizedFeedback`.
- **Owns:** Skill-phase derivation, gate rules, function-hypothesis rules (always `confirmed: false`), next-step selection.
- **Does not own:** Pattern detection, persistence, profile authoring.
- **Dependencies:** `analytics`, `patternDetection`, `shared/schema`.
- **Files:** `shared/behavior/journey/index.ts`, `journey/types.ts`, `skillState.ts`, `progression.ts`, `functionHypothesis.ts`, `feedback.ts`

#### Component: Behavior Support Kernel (windowing, scope, normalization, confidence, primitives)
- **Purpose:** Shared low-level building blocks used across detection — time-window math, event severity scoping, string/timestamp normalization, recovery-confidence rating, and `Result`/date primitives.
- **Inputs:** Events, timestamps, raw strings, recovery context.
- **Outputs:** `computeWindowBounds`/`partitionEventsByWindow`; `eventInSeverityScope`; `normalizeTag`/`toMs`; `deriveRecoveryConfidence`; `ok`/`err`/`addDays`/`toISODate`.
- **Owns:** B1 window definition, scope eligibility, normalization contracts, confidence rules.
- **Does not own:** Pattern logic.
- **Dependencies:** `analytics/config`, `shared/schema`, `normalize`.
- **Files:** `shared/behavior/windowing.ts`, `severityScope.ts`, `normalize.ts`, `recoveryConfidence.ts`, `primitives.ts`, `analytics/config.ts`, `analytics/types.ts`, `analytics/index.ts`, `analytics/skippedEventSchema.ts`

#### Component: Behavior API Schemas & Crisis Copy
- **Purpose:** Wire-contract Zod schemas for Phase 3 (apply/complete/outcomes) and Phase 4 (therapist/crisis) endpoints, plus human-readable crisis banner + delivery copy.
- **Inputs:** API request/response bodies; crisis trigger/severity + delivery summary.
- **Outputs:** Phase 3/4 schemas + version constants; `crisisEventTitle`/`Description`, `CRISIS_EMERGENCY_LINE` ("AuXel is not an emergency or monitoring service."; never "call 911"), pattern alerts that name each pattern with `patternPlainName` from `patternTaxonomy` (never ids or clinical labels), `crisisDeliveryStatusLine` ("Email: not sent" when no email was queued, never "sending…"), `crisisSosToastCopy`.
- **Owns:** Behavior/crisis wire shapes and copy strings.
- **Does not own:** Business logic, delivery, detection.
- **Dependencies:** `zod`, `shared/schema`, `interventionCatalog`, `patternTaxonomy` (`patternPlainName`).
- **Files:** `shared/behavior/phase3Schemas.ts`, `phase4Schemas.ts`, `crisisCopy.ts`, `crisisDeliveryCopy.ts`

---

### L4 · Adaptive Domain (parallel track — not the recommendation audit)

#### Component: Adaptive Engine (Event-Sourced UI Adaptation)
- **Purpose:** Deterministically maps a child's event stream into a UI contract for the tablet — landscape, density, sensory intensity, allowed actions — via a reducer → policy → landscape → contract chain. **What the tablet uses today (checked 2026-10-28):** `visibleModes` (which tabs show), `transitionGate` (ask before a mode switch), and, on Talk, a **support level**: `supportLevelUi(assessed baseline, runtime)` reads `interactionDensity`, `singleFocus`, `transitionGate` and the session metrics, and moves help at most one level from the baseline (#260; fixed to move both ways on 2026-10-28, D-41). `maxSimultaneousChoices` is still not applied on Talk (only Learn and My World read it; board row D-34, owner decision).
**Help must be able to come back down (2026-10-28):** sensory load settles on events that show the child settling (calm-break exit −0.30, a new session −0.30, a successful communication −0.05, per channel, clamped); a child's own words (`COMMUNICATION_SUCCEEDED`, `VOICE_PLAYBACK_REQUESTED`) no longer raise `sessionDemand`; silence changes nothing (no timer). A new sensory signal raises help again. Details: [docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md). State uses `presentationPacePreset` / `sessionLoadScore` (v1 snapshots remap in `compat/v1State.ts`). **Not** reinforcement learning; **not** the behavior recommendation audit trail. Landscape apply is a **candidate** until instructional `evaluate`/`commit`.
- **Inputs:** Baseline (from profile), adaptive event envelopes (13 types), compiled policy engine.
- **Outputs:** `AdaptiveStateVector`, `AdaptivePolicyEvaluation`, landscape id, `DerivedUiContract`, snapshots + audit entries.
- **Owns:** State delta mutations, 8 policy rules, 5 landscapes with safety overrides, UI contract derivation (`communicate` always available), deterministic replay, LLM advisory-only guard. Policies must not read `interactionTolerance` (CI grep).
- **Does not own:** Behavior patterns/recommendations, crisis decisions, instructional permission (`evaluate`/`commit`), persistence backend (server adapter owns that).
- **Dependencies:** `constants`, `model`, `guards`, `zod` (self-contained domain).
- **Files:** `shared/adaptive/reducer.ts`, `policies.ts`, `landscapes.ts`, `uiContract.ts`, `model.ts`, `events.ts`, `constants.ts`, `snapshots.ts`, `guards.ts`, `replay.ts`, `llm.ts`, `supportLevelUi.ts`
- **Golden:** `server/__golden__/adaptive-ui-contract.golden.json` (18 cases; `communicate` visible in all). Regenerate only after review: `UPDATE_ADAPTIVE_GOLDEN=1 npx vitest run server/adaptiveEngine.golden.test.ts`.

---

### L4 · Instructional Safety Domain (gate — not a third engine)

Engines propose. `evaluate()` is the only permission check (always returns `applied: false`). `commit()` is the only writer of `applied: true`, UI apply, and `instructional_decisions`. Crisis/SOS stay outside `evaluate`. Do **not** reuse `adaptive_events` as a permission log (see ADR 004). Registry rows remain `draft` until dual reviewers. Pilot/halt: [`docs/INSTRUCTIONAL_SAFETY_PILOT.md`](docs/INSTRUCTIONAL_SAFETY_PILOT.md), [`docs/runbooks/instructional-pilot-halt.md`](docs/runbooks/instructional-pilot-halt.md).

#### Component: Instructional Safety Gate
- **Purpose:** Shared permission + explanation layer so adaptive landscapes and learner-support actions cannot auto-apply without the gate. Talk cannot be hidden; choice floor is enforced; banned explanation strings and ML inner-state labels are denylisted.
- **Inputs:** Candidate (`source`, `actionId`, evidence); child context (pilot opt-in, support caps); strategy registry.
- **Outputs:** `evaluate` → ungated decision (`applied: false`); `commit` → persisted row + apply side effect; learn-ladder candidates for tablet Learn; review-queue items when human review is required.
- **Owns:** Candidate schema, `evaluate`/`commit`, strategy IDs + draft registry, evidence tiers, banned explanations, ML target-label denylist, learn ladder, instructional-support JSON shape, safety-critical action IDs.
- **Does not own:** HTTP, crisis evaluation, adaptive reducer, behavior ranking, durable writes except through the storage callbacks passed into `commit`.
- **Dependencies:** `zod`; storage interface only at `commit` time.
- **Files:** `shared/instructional-safety/{evaluate,commit,candidate,decision,gate,strategyRegistry,strategyIds,strategyMaps,learnLadder,explanations,bannedExplanation,mlTargetLabels,safetyCriticalIds,instructionalSupport,instructionalDecisions,learnerSupportActions,masteryPolicy,evidenceTiers,context,index}.ts`, `compat/v1State.ts`
- **CI:** `npm run check:instructional-all` (decision-boundary writer, strategy registry, ML labels, no permission-log name collision with `adaptive_events`, no banned pace/load identifiers, no interaction-tolerance policies).

---

### L5–L6 · Shared Contracts & Data

#### Component: API Contract Layer
- **Purpose:** The single typed source of truth for every endpoint — method, path, Zod input/query/response — shared by client and server.
- **Inputs:** Zod schemas from `schema` + domain modules.
- **Outputs:** `api` + `authApi` objects, inline voice/adaptive/email schemas, `buildUrl`, derived TS types.
- **Owns:** Path strings, HTTP methods, request/response shapes.
- **Does not own:** Handlers, DB queries, business logic.
- **Dependencies:** `schema`, `adaptive/*`, `behaviorPatterns`, `behavior/recommendations`, `behavior/phase3Schemas`, `behavior/journey/types`, `instructional-safety` (decision/review shapes).
- **Files:** `shared/routes.ts`

#### Component: Database Schema (Drizzle + Zod)
- **Purpose:** Defines the PostgreSQL tables, their constraints/indexes, insert schemas, enums, and inferred types. Count on 2026-12-24: 87 table declarations (77 in `shared/schema.ts`, 6 in the `assessment` schema in `shared/assessmentSchema.ts`, 4 shadow tables in the `auth` schema in `shared/authSchema.ts`), plus the `aac` and `mlplatform` schemas that exist only in SQL migrations. This document is not a complete inventory.
- **Migrations (2026-12-24):** 92 up files through `092_parental_pin_reset_code.sql` (two files share 069, audit F-2, already guarded) and 23 `_down.sql` files. `npm run check:migration-numbers` requires a down file for every migration from 075 on. `npm run db:migrate` applies them (`scripts/migrate.sh`); `db:migrate:status` lists what is applied.
- **Schema parity (D5, audit F-24):** migration `090` restores 55 constraints and refuses an existing constraint whose definition differs. `shared/schemaConstraintParity.test.ts` reads 090's list and checks that each constraint is also declared in the Drizzle schema under the same name, so `db:push` creates it and never drops it. `test/system/restored-constraints.system.test.ts` checks them on Postgres.
- **Inputs:** None (declarations).
- **Outputs:** Drizzle tables (users, sessions, child_profiles incl. `instructional_support` JSONB + `instructional_pilot_opt_in`, session_logs, prompts, **`assessment` schema** skill tables + `item_bank`, tablet_events, behavior_events, care plan / completions / outcomes, therapist_invites/links, `therapist_access_log`, crisis_* tables, adaptive snapshots/audit/`adaptive_events`/`adaptive_state_current`, **instructional_decisions**, **instructional_review_queue**, play-comm tables, `lap_star_ledger`, mail_*/email_* tables, learner_profile, pronunciation_overrides, voice_usage_events, voice_system_events, **outbox_events**, **data_retention_policies**, …); insert schemas; enum schemas; domain types.
- **Owns:** The entire relational schema and derived types, incl. the `child_safety_signal` crisis trigger type, the `communicationBoard` settings shape (`enabledBoardIds`, `activeBoardId`, voice enrollment fields), privacy-safe voice telemetry event types, outbox payload shapes, unique `(childId, sequenceNumber)` on adaptive snapshots, unique `eventId` on adaptive audits / outbox rows, and the instructional permission log (distinct from `adaptive_events`; see ADR 004).
- **Does not own:** Business logic, routing, retention *live execution* (unsigned until legal gate — scripts and runbook exist).
- **Dependencies:** `drizzle-orm`, `drizzle-zod`, `zod`, `adaptive/snapshots`.
- **Files:** `shared/schema.ts`, `shared/assessmentSchema.ts`, `drizzle.config.ts`, `migrations/*.sql`
- **Notable migrations:** `031_outbox_events.sql`, `032_outbox_claimed_at.sql`, `033_adaptive_audit_event_id_unique.sql`, `043_instructional_decisions.sql`, `044_instructional_support.sql`, `045_instructional_review_queue.sql`, `046_instructional_pilot_opt_in.sql` — apply on existing DBs that predate these tables/indexes.

#### Component: Storage Abstraction
- **Purpose:** The `IStorage` interface with `DatabaseStorage` (Postgres/Drizzle) and `MemoryStorage` (in-memory, **dev/CI only**) implementations at parity — the sole data-access boundary for services, including transactional outbox inserts co-committed with domain rows, atomic adaptive state transitions, and instructional decision/review-queue writes. **`assertStoragePolicy` refuses MemoryStorage when `NODE_ENV=production`.**
- **Inputs:** Domain entities and query params.
- **Outputs:** `IStorage`, `DatabaseStorage`, `MemoryStorage`, `createStorage`, `resetStorageForTests`, `assertStoragePolicy`; outbox claim/publish helpers; `createAdaptiveStateTransition`.
- **Owns:** All CRUD + list/window queries, idempotent event ingest, care-plan replace/append, outbox write + `processUnpublishedOutboxBatch`, adaptive snapshot/audit uniqueness + locked transition, instructional-safety persistence.
- **Does not own:** Business computation, HTTP, schema definitions, Redis `XADD` (relay owns publish), instructional `evaluate` (shared).
- **Dependencies:** `db`, `shared/schema`, `phase4StorageCore`, `events/outboxEnvelopes`.
- **Files:** `server/storage.ts` (re-export); `server/storage/{index,types,helpers,DatabaseStorage,MemoryStorage}.ts`; `server/storage/db/*`; `server/storage/memory/*`; `server/db.ts`
- **Parity:** `server/storageParity.test.ts` and `server/adaptiveStorageParity.test.ts` (skipped without `DATABASE_URL`) keep Memory vs Postgres behavior aligned — including uniqueness that used to be Postgres-only.

#### Component: Shared Config & Constants
- **Purpose:** UI/profile validation + normalization helpers (themes, complexity, support levels, domain scores) and the password-reset OTP TTL constants.
- **Inputs:** Raw profile/config values.
- **Outputs:** `THEMES`/`INTERFACE_TYPES`/`SUPPORT_LEVELS`/`DOMAIN_KEYS`, validators/normalizers, `computeRecommendedComplexityFromSupportLevel`, `PASSWORD_RESET_OTP_MINUTES/_TTL_MS`.
- **Owns:** Profile validation rules, OTP TTL.
- **Does not own:** Persistence, routing, UI rendering.
- **Dependencies:** `schema` (types only).
- **Files:** `shared/config.ts`, `shared/passwordReset.ts`

---

### L7 · External Services & Tooling

#### Invariant: internal service boundary
No internal service that handles child-scoped data is reachable without an authenticated, authorized boundary. Every child-data request takes this path: browser → monolith session → child authorization (`assertChildAccess`) → service token (`X-Auxel-Service-Token`) → service. Services trust the `childId` they are given, so they must only ever hear from the monolith (or, for inference-service, from aac-service).
- **Fail closed at boot:** aac-service (`AAC_SERVICE_TOKEN`), assessment-service (`ASSESSMENT_SERVICE_TOKEN`) and inference-service (`INFERENCE_SERVICE_TOKEN`) refuse to start without their token (min 16 chars). The only exception is local development with `AUXEL_ALLOW_UNAUTHENTICATED_SERVICES=1` **and** a loopback bind **and** not production. Rule: `shared/service-auth/policy.ts`; Python mirror: `inference-service/service_auth.py`.
- **Callers fail closed too:** the monolith refuses to boot with `AAC_VIA_SERVICE` / `ASSESSMENT_VIA_SERVICE` on and no token; aac-service refuses to boot with `AAC_INFERENCE_ENABLED` on and no `INFERENCE_SERVICE_TOKEN`.
- **The edge never routes to a service:** `/api/aac/*` and similar paths must reach the monolith proxy, not the sidecar.

#### Component: Voice Service (Coqui XTTS microservice)
- **Purpose:** External Python/FastAPI microservice performing neural voice cloning and TTS — multi-clip enroll (average speaker latents → `.pt`), buffered `/synthesize`, streamed `/synthesize/stream` (AUX1 frames), `/health`, and `/warmup`.
- **Inputs:** Multipart speaker clips (enroll); text + single-use `enrollment_handle` or `speaker_wav` + optional prosody/emotion (synthesize); `X-Auxel-Service-Token` (`VOICE_SERVICE_TOKEN`) on every route but `/health`/`/metrics`; env `VOICE_DEVICE` (`auto`|`cuda`|`mps`|`cpu`), `COQUI_TOS_AGREED`, `XTTS_MODEL`, embed cache dirs.
- **Outputs:** `{ enrollment_id }` JSON (enroll), `{ handle, expires_in }` (`/enrollments/handle`); WAV / AUX1-framed WAV chunks; health/warmup JSON (`device`, `model_loaded`, MPS/CUDA flags).
- **Owns:** XTTS model load (lazy + warmup), latent extraction/averaging, embed disk cache under `cache/embeddings/`, PyTorch device selection (CUDA → MPS → CPU), trusted `torch.load` compat for Coqui checkpoints.
- **Does not own:** App auth, child profile, telemetry storage, pronunciation exceptions (Node prepares text before proxy).
- **Dependencies:** Coqui TTS XTTS v2, PyTorch, `transformers==4.40.2` (Coqui import compat), FastAPI/Uvicorn; start via `scripts/start-voice-service.sh`.
- **Files:** `voice-service/main.py`, `voice-service/requirements.txt`, `voice-service/README.md`, `scripts/start-voice-service.sh`
- **Ops note:** Node must set `VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080`. First model load can take tens of seconds; Configuration/tablet call `/api/voice/warmup` so Speak is not a cold start.
- **Second runtime: Qwen3-TTS (checked 2026-12-24).** `voice-service/qwen_main.py` is the runtime [`voice-service/README.md`](voice-service/README.md) recommends across platforms, on the same port and service-token contract.
  - **Model:** MLX on Apple Silicon (`mlx-community/Qwen3-TTS-12Hz-1.7B-Base-8bit`), PyTorch elsewhere (1.7B with a GPU, 0.6B on CPU). `QWEN_TTS_MODEL` overrides it, and `voice-service/model_selection.py` is the one place the choice is made. The published checkpoints are used as-is; nothing trains them.
  - **Enrollment:** XTTS enrollment ids don't resolve in Qwen, so a child's voice is re-enrolled once. Qwen keeps one bounded reference WAV and its transcript, not the generated speech. `main.py` (XTTS) stays as the legacy runtime and rollback path.
  - **Running it:** `npm run voice:install` prepares it, and in development the server starts or reuses it (see Server Bootstrap). The container image is `voice-service/Dockerfile.qwen`.
- **Node side:**
  - **Limits:** the per-call time limits on voice-service calls, and the readers that enforce them, live in `server/voiceUpstream.ts` (VOICE-1, [`docs/backlog/VOICE-1-proxy-hardening.md`](docs/backlog/VOICE-1-proxy-hardening.md); values proposed until measured in staging).
  - **Auto-start credentials:** `server/voiceServiceRuntimeConfig.ts` supplies them without rewriting the loaded environment.
  - **Enrollment ids:** `server/voiceEnrollmentId.ts` checks their format (64 lowercase hex). They stay server-only (VERIFY-2).

#### Component: AAC Service (boards + tablet events microservice)
- **Purpose:** Own AAC board catalog responses and tablet-event ingest/list during service extraction — `GET /v1/boards` returns **dual-order** tiles (`tilesDeterministic` from registry/catalog + `tilesRanked` after optional inference reorder), idempotent `POST /v1/tablet-events` (header `Idempotency-Key`), `GET /v1/tablet-events` for caregiver/debug listing. Runs as Express on **:4002** (compose profile `aac`); Caddy can route `/aac/*` in dev.
- **Inputs:** Session verify (via monolith/gateway cookie or Bearer), `childId`, `prevTileId`, board settings; inference responses when `AAC_INFERENCE_ENABLED=1` and circuit breaker closed.
- **Outputs:** Board payloads with `catalogVersion` (bump on catalog soft-delete); ranked tiles when confidence ≥ threshold; ingest dedupe on `client_event_id`; OpenAPI v1 freeze + Spectral lint (`npm run aac:openapi:lint`).
- **Owns:** `aac-service/src/*` (store, boards route, tabletEvents route, inference client, circuit breaker), Vitest unit tests under `aac-service/tests/`.
- **Does not own:** Monolith auth cookie issuance, voice TTS, behavior pipeline, crisis eval; **`public.tablet_events`** remains source during dual-run until decommission ([docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md)).
- **Dependencies:** `@shared/aac-service` (Zod + `reorderTilesWithinTiers`), `shared/communicationBoards` (seed parity), inference-service client, Postgres `aac` schema when dual-write on; monolith cutover via `VITE_AAC_VIA_SERVICE` + `AAC_VIA_SERVICE`.
- **Files:** `aac-service/`, `server/aacServiceClient.ts`, `server/routes/registerAacProxyRoutes.ts`, `client/src/hooks/use-aac-boards.ts`, `client/src/lib/aac/viaService.ts`, [ADR 008](docs/adr/008-aac-schema-dual-write.md)
- **Tests:** `npm test -- aac-service`; contracts under `contracts/http/aac/`.

#### Component: Auth Service (session verify, extraction)
- **Purpose:** Read-only session verification during the auth extraction: `POST /v1/session/verify`, plus `/health` and `/ready`. Session **writes** (login, logout, cookie issuance) stay on the monolith; there is no second write path ([`auth-service/README.md`](auth-service/README.md), ADRs [002](docs/adr/002-auth-schema-dual-write.md), [003](docs/adr/003-auth-service-verify-reader.md), [004](docs/adr/004-auth-service-write-owner.md)).
- **Inputs:** A session token from the monolith, with `x-auxel-service-token` = `AUTH_SERVICE_TOKEN`. It reads Redis (`{REDIS_PREFIX}:session:{sha256(token)}`) when `REDIS_URL` is set, otherwise `auth.sessions` joined with `auth.users`.
- **Monolith side:**
  - **The flag:** `AUTH_VERIFY_VIA_SERVICE`, default off, refused at boot without `AUTH_SERVICE_URL` and the token (`server/authVerifyPolicy.ts`).
  - **The client:** `server/authServiceClient.ts`: 2 s total, no retries, never logs tokens or cookies.
  - **The shadow `auth` schema:** written fail-closed for `users`, `sessions`, `therapist_invites` and `therapist_child_links` (`server/storage/db/authDualWrite.ts`, `shared/authSchema.ts`, columns shared through `shared/identityTableColumns.ts`).
- **Listens on:** `127.0.0.1:4001` by default.
- **Checks:** `npm run check:auth-schema-drift`, `check:auth-dual-write-consistency`, `auth:openapi:lint`, `auth:isolation`; `.github/workflows/auth-service-ci.yml`.
- **Files:** `auth-service/`, `server/authServiceClient.ts`, `server/authVerifyPolicy.ts`, `server/storage/db/authDualWrite.ts`, `shared/authSchema.ts`, `shared/auth-service/`

#### Component: Assessment Service (extraction)
- **Purpose:** The skill-assessment API as a separate process: `GET /v1/skill-assessments/latest`, `POST /v1/skill-assessments`, `POST /v1/assessment/analyze`, `GET /v1/assessment/item-bank`. Listens on port 4004 by default.
- **Monolith side:**
  - **The proxy:** with `ASSESSMENT_VIA_SERVICE` on and `ASSESSMENT_SERVICE_URL` set, `registerAssessmentProxyRoutes` replaces the in-process assessment routes and forwards with a 2 s timeout (`server/assessmentServiceClient.ts`). It is off by default, and the token is required whenever it is on.
  - **Shadow scoring:** after an assessment commits, the monolith runs Rasch PCM scoring and stores the result for comparison only; the estimate is never sent to the client (`server/assessment/shadowScoring.ts`, ADR [010](docs/adr/010-assessment-psychometrics-shadow.md)).
  - **The `assessment.completed.v1` consumer:** `server/assessment/assessmentCompletedConsumer.ts` is a stub that only acknowledges the event.
- **Checks:** `npm run check:assessment-parity`, `check:assessment-service-parity`, `check:assessment-blm` (the assessment work leaves the BLM untouched); `.github/workflows/assessment-service-ci.yml`.
- **Files:** `assessment-service/`, `server/assessmentServiceClient.ts`, `server/routes/registerAssessmentProxyRoutes.ts`, `server/assessment/*`, `shared/assessmentSchema.ts`

#### Component: Inference Service (tile/symbol prediction microservice)
- **Purpose:** Serve frequency + Markov baseline predictions for AAC tile ranking and (optional) play-comm shadow symbols — multi-version model store, composite confidence ([ADR 005](docs/adr/005-aac-inference-confidence.md)), in-process response cache with catalog-version invalidation, strict candidate validation (never invent tile ids outside the request set).
- **Inputs:** `POST /v1/predict/tiles` / `predict/symbols` with HMAC `child_id_hash`, `boardId`, `candidateTileIds`, optional `prevTileId` / `modelVersion`; feature rows from `mlplatform` schema (migration `051` reader role `auxel_inf_svc`).
- **Outputs:** `rankedTileIds` / `rankedSymbolIds`, `confidence`, `modelVersion`, `fallbackReason` when below threshold; `/health` liveness, `/ready` checks model + feature-store reachability, `/metrics` Prometheus text.
- **Owns:** `inference-service/main.py`, `model_store.py`, `cache.py`, OpenAPI + Spectral lint; pytest suite (`npm run inference:test` → `scripts/run-inference-pytest.sh`).
- **Does not own:** Board catalog, tier boundaries (aac-service enforces tier integrity via `reorderTilesWithinTiers`), training (mlplatform offline), instructional or behavior paths.
- **Dependencies:** mlplatform feature tables / JSON artifacts, migration `051_inference_service_reader.sql`, [ADR 005](docs/adr/005-aac-inference-confidence.md), [ADR 007](docs/adr/007-inference-service-reader.md).
- **Files:** `inference-service/`, `shared/inference-service/schemas.ts`, `.github/workflows/inference-service-ci.yml`

#### Component: Local Redis (Docker companion)
- **Purpose:** Dev-stage Redis for sessions + outbox → Streams without a cloud account. Documented hosting path: Docker (today) → Upstash (beta) → ElastiCache (scale).
- **Inputs:** `REDIS_URL=redis://localhost:6379`, optional `REDIS_PREFIX=auxel`.
- **Outputs:** Reachable Redis on host port 6379; AOF-backed volume `auxel_redis_data`.
- **Owns:** Compose service definition only — not application logic.
- **Does not own:** Managed production Redis; schema; outbox table.
- **Dependencies:** Docker Desktop / Docker Engine.
- **Files:** `docker-compose.yml` (`redis` service, container `auxel-redis`); [`docs/REDIS.md`](docs/REDIS.md)
- **Ops note:** `docker compose up -d redis`. Do not self-host Redis on a random VPS for production.

#### Component: Observability + local HTTPS (Docker companions)
- **Purpose:** Opt-in OpenTelemetry (traces/metrics/logs) via Collector → Prometheus/Tempo/Loki/Grafana; Caddy TLS termination; Alertmanager for local rule evaluation.
- **Inputs:** `OTEL_EXPORTER_OTLP_ENDPOINT` (enable SDK), `PUBLIC_APP_URL=https://…` / `COOKIE_SECURE` for Secure cookies; `LOG_LEVEL` for pino.
- **Outputs:** OTLP ingest on 4317/4318; Grafana on 3001; Loki on 3100; HTTPS app via Caddy :443; structured JSON logs on stdout (OTLP → Loki when enabled).
- **Owns:** Compose services + `deploy/observability/*`, `deploy/caddy/Caddyfile`, `server/instrumentation.ts`, `server/observability/metrics.ts`, `server/log.ts`, `server/requestContext.ts`.
- **Does not own:** Crisis clinical decisions; consumer-side DLQ/lag (deferred — Phase 6); Promtail/`LOG_FILE` dual-write (rejected).
- **Dependencies:** Docker; optional mkcert (`scripts/gen-dev-certs.sh`).
- **Files:** [`docs/OBSERVABILITY.md`](docs/OBSERVABILITY.md), `docker-compose.yml`
- **Ops note:** Telemetry off unless OTEL endpoint set; exporter failures must not crash the API. `redis.publisher_up` is outbox relay client health only — not cluster-wide Redis. Restrict Grafana/Tempo/Loki access in any shared environment.

#### Component: Build, Scripts & Test Harness
- **Purpose:** Production bundler, operator scripts, and the Vitest test pyramid (unit → property → functional → stress → k6 load).
- **Inputs:** Source tree, env, session cookies (load tests).
- **Outputs:** `dist/` bundle; behavior-outcome dashboard; test results.
- **Owns:** Build config, stress/load configs, MSW setup.
- **Does not own:** Runtime app behavior.
- **Dependencies:** esbuild/Vite, Vitest, MSW, k6.
- **Files:** `script/build.ts`, `scripts/behavior-outcome-dashboard.ts`, `scripts/export-behavior-samples.ts`, `test/*`, `vite.config.ts`, `vitest.config.ts`, `vitest.stress.config.ts`
- **Relevant suites:** `server/routing.test.ts` (`GET /health` liveness JSON, `/ready` checks, `/api` JSON 404); `server/adaptiveEngine.test.ts` (overload → `instructional_decisions` + Talk stays; idempotency, sequence match, concurrent apply); `server/storage.outbox*.test.ts`; `server/events/outboxRelay.test.ts`; `server/startupDiagnostics.test.ts`; `test/system/behavior-closed-loop.system.test.ts`; `shared/behavior/engine/pipeline*.test.ts`; `shared/instructional-safety/*.test.ts`; `scripts/ci-instructional-all.sh`. Production-gate map: [`docs/TESTING.md`](docs/TESTING.md#production-gate-tests-contract--functional).

---

## Step 4 — The "Five Questions" Method (Answered per Module)

For every file/module we answer five questions. If all five cannot be answered, the module is not understood — and neither will the next contributor understand it.

1. **Why does this exist?** — the single reason it is in the codebase.
2. **Who calls it?** — entry points, other modules, schedulers.
3. **What does it call?** — its own dependencies.
4. **What does it own?** — ideally exactly one responsibility.
5. **What happens if it fails?** — the explicit failure behavior, never implicit.

The answers below are grouped by the same layers as the Component Registry above.

---

### L1 · Client Tier

#### Child Tablet — `client/src/pages/child/ChildTablet.tsx`
1. **Why:** Give the child a full-screen AAC surface (Talk board packs / Learn / Play) and emit every interaction as an event. Learn/Play here are assessment-driven tablet modes, not the Learn & Play skill-tree product. When L&P UI is on, Break/Stop share the play-comm Fast Support path so Stop never forces a support workflow.
2. **Called by:** Router at `/child` (behind `ProtectedRoute`).
3. **Calls:** `use-tablet-events`, `use-session-logs`, `use-child-profile`, `use-prompts`, `use-skill-assessment`, `use-adaptive-state`, `use-instructional-safety`, `use-child-safety-signal`, `voiceTts.ts` (incl. warmup), `@shared/communicationBoard`, `@shared/communicationBoards`, `LearnModePanel` / `PlayModePanel`, child board components, `PronunciationFeedback`; when L&P UI on: `dispatchFastSupport`, `applyStopRequested` / `resolveNeutralStopOption`, `NeutralStopOptions`.
4. **Owns:** The child-facing interaction UI, active-board/message-buffer state, its mode/lesson/game state machine, and Stop → resting + neutral options (never auto `/support`).
5. **Fails:** Tablet-event flush failures are queued in `localStorage` and retried; server TTS failure falls back to browser speech; a missing adaptive contract renders safe defaults (communication always available; Talk cannot be hidden).

#### Learn & Play UI (skill-tree) — `client/src/pages/learn-and-play/*`, `CaregiverLearnPlay.tsx`
1. **Why:** Optional skill-tree / routine surface for pilots; must not ship as a production default.
2. **Called by:** Router at `/play/*` and `/dashboard/learn-and-play` when `VITE_ENABLE_LEARN_AND_PLAY` is set; nav omitted otherwise.
3. **Calls:** Learn & Play APIs (`registerLearnAndPlayRoutes`), `WhyThisDrawer`, `shared/learn-and-play` scoring (no `mockSnapshotsForChild` in app code), `PlayLayout` / play-comm shell when UI flag on.
4. **Owns:** Feature-gated presentation; star balance from API/`lap_star_ledger` when Postgres is configured.
5. **Fails:** Production without flags → UI hidden + API 404 `FEATURE_DISABLED`; missing snapshots → empty L1 defaults, not mock trees.

#### Play-comm (My World = Playtime) — `shared/learn-and-play/play-comm/*`, `client/.../play-comm/*`
1. **Why:** Add compose / Core 40 / Fast Support / Quiet Mode without coupling to behavior scoring or crisis sensory overload.
2. **Called by:** `PlayLayout` / `PlayCommShell` on `/play/*`; `ChildTablet` / `PlayModePanel` when L&P UI enabled.
3. **Calls:** IndexedDB draft store; Quiet Mode persist + merge with adaptive UI contract; `dispatchFastSupport` → `onLearnerSupport` or `POST /api/play-comm/events/functional-support`; `stopWorkflow` for Stop outcomes; Core 40 catalog / `help_me_say_more`.
4. **Owns:** Play-comm schemas, banned-field guards, Quiet reversible allowlist, tray/stop/quiet UI, draft keying `draft:{childId}:{sessionId}`.
5. **Fails:** Feature flag off → chrome hidden; IndexedDB unavailable → in-memory draft fallback; invalid functional-support POST → 400; Quiet restore uses exact baseline snapshot.

#### Communication Intent Model (Learn/Play) — `shared/communicationBoard.ts`, `client/src/lib/communicationIcons.tsx`
1. **Why:** Provide one deterministic definition of the four communication intents, copy, icons, assessment-aware ordering, and enabled/active board normalization (used by Play + Configuration).
2. **Called by:** Child Tablet (Play), Configuration page.
3. **Calls:** `shared/schema.ts` (types); Lucide (icons).
4. **Owns:** Intent copy/icon resolution + ordering + board enable/active normalization.
5. **Fails:** Pure functions; malformed board config is normalized to safe defaults rather than throwing.

#### AAC Board Registry — `shared/communicationBoards/*`
1. **Why:** Be the single source of truth for the communication board packs so the client renders and the server accepts exactly the same tiles.
2. **Called by:** Child Tablet + child board components (render), `registerSessionTabletRoutes.ts` (ingest validation), `registerPhase4Routes.ts` (safety-tile resolution).
3. **Calls:** `zod`, `shared/schema.ts` (types).
4. **Owns:** Board catalog, frequency tiers, phrase/tile data, per-tile label/speak/kind, tile→kind/route mapping, and `communication_tap` validation.
5. **Fails:** An unknown board/tile or a tile whose `text`/`kind` disagrees with the registry is rejected at ingest (400) — mismatched or spoofed taps never persist.

#### Child Board UI — `client/src/components/child/{BoardPicker,BoardTileGrid,MessageBar,PainScaleComposer,PronunciationFeedback}.tsx`
1. **Why:** Render the communication boards on the tablet as native tile grids (plus spell/compose bar, pain-scale composer, post-speak pronunciation feedback).
2. **Called by:** Child Tablet.
3. **Calls:** `@shared/communicationBoards`, `aacTileIcons`, pronunciation override APIs (feedback).
4. **Owns:** Board-selection UI, tile-grid presentation, compose/pain-scale state, feedback chip UX.
5. **Fails:** A safety-signal POST failure is toasted without blocking communication; pronunciation feedback is optional and dismissible.

#### Voice Enrollment Wizard — `client/src/components/voice/VoiceEnrollmentWizard.tsx`
1. **Why:** Collect enough clean reference speech for XTTS enrollment without blocking Configuration’s form model.
2. **Called by:** Configuration page (modal).
3. **Calls:** `getUserMedia`/`MediaRecorder`, `assessEnrollmentClip`, `POST /api/communication/voice-enroll`, optional tone preview via speak API.
4. **Owns:** Recording UX, quality gate, clip object URLs, tone-step UI.
5. **Fails:** Mic/device errors toast and leave prior clips intact; HTTP 413/upstream errors surface as enroll failure without clearing local takes until the caregiver closes.

#### Pronunciation UI — `PronunciationFeedback.tsx`, `PronunciationOverridesPanel.tsx`
1. **Why:** Let caregivers confirm or correct how words are spoken without editing raw TTS pipelines.
2. **Called by:** Child Tablet (feedback), Configuration (panel).
3. **Calls:** Pronunciation-override list/create/delete APIs.
4. **Owns:** Feedback prompt + overrides form presentation.
5. **Fails:** API errors toast; speak still proceeds even if Fix is skipped.

#### Caregiver Dashboard Pages — `client/src/pages/dashboard/*`
1. **Why:** Give caregivers the "what happened / what to do next" surfaces (Overview incl. instructional review queue, ABC Log, Configuration incl. instructional-support + pace/choices disclosure, Adaptive Explainability, Diagnose, Logs, Visit Packet, Voice Analytics, Account, Therapist). Learn & Play dashboard pages are production-hidden unless the UI flag is on.
2. **Called by:** Router under `/dashboard/*` (behind `ProtectedRoute` + `DashboardLayout`).
3. **Calls:** Their respective data hooks (`use-behavior-*`, `use-session-logs`, `use-child-profile`, `use-crisis-events`, `use-voice-analytics`, `use-learner-journey`, `use-adaptive-state`, `use-instructional-safety`) and `CrisisBanner`.
4. **Owns:** Presentation + local form/UI state only (no business rules; `commit` stays on the server).
5. **Fails:** Query errors surface as empty/error states; write mutations toast on failure and leave server state unchanged.

#### Auth / Onboarding / Marketing Pages — `client/src/pages/{Home,Login,Signup,ForgotPassword,ResetPassword,Onboarding,not-found}.tsx`, `assessment/SkillAssessment.tsx`
1. **Why:** Account entry, guided setup, and the skill assessment that drives complexity/ordering.
2. **Called by:** Router (public: auth/marketing; protected: onboarding, assessment).
3. **Calls:** `use-auth`, `recaptcha.ts`/`RecaptchaV2`, `AuthShell`, `authApi`, `use-skill-assessment`.
4. **Owns:** Their own form/step-machine state and the onboarding-complete flag.
5. **Fails:** Validation/auth errors render inline; AI assessment analysis failure falls back to a deterministic summary; missing recaptcha in **non-production** allows requests; **production** boot exits without `RECAPTCHA_SECRET_KEY` and signup/login fail closed.

#### Router, Guard & Presentational Layer — `client/src/App.tsx`, `components/ProtectedRoute.tsx`, `components/{AppLogo,AuthShell,PolkaBackground,RecaptchaV2}.tsx`, `components/ui/*`, `components/layout/DashboardLayout.tsx`
1. **Why:** Compose routes/providers, guard access, and supply reusable chrome + the shadcn/ui primitive set.
2. **Called by:** `main.tsx` (App); every page (guard, layout, primitives).
3. **Calls:** Wouter, TanStack Query, `use-auth`, `use-child-profile` (ThemeSync), Radix UI, `cn`.
4. **Owns:** Route table, redirect/role logic, theme classes, design-system primitives.
5. **Fails:** Unauthenticated → redirect to `/login`; onboarding-incomplete → `/welcome`; unknown route → `NotFound`.

#### Client Lib — `client/src/lib/{apiFetch,queryClient,utils,recaptcha,voiceTts,prepareSpeakableText,enrollmentClipQuality,audioStitch}.ts`
1. **Why:** Cross-cutting client plumbing: typed fetch, query defaults, class merging, reCAPTCHA v3, tablet TTS routing, enrollment clip helpers.
2. **Called by:** All hooks and pages; Child Tablet / Configuration for voice.
3. **Calls:** `@shared/routes`, shared pronunciation helpers, TanStack Query, Web Speech API, `grecaptcha`, voice-speak/enroll/warmup endpoints.
4. **Owns:** 401 redirect/throw policy, query defaults, server↔browser TTS routing, fire-and-forget telemetry, TTFA latency, clip quality checks.
5. **Fails:** 401 → redirect or typed `ApiError`; server TTS failure → browser fallback with `fallback_used` telemetry; missing recaptcha key → token is `undefined` (request still allowed **only** in non-production); enroll quality reject asks for re-record.

#### Client Data-Access Hooks — `client/src/hooks/use-*.ts`
1. **Why:** Bind React UI to the typed API with caching, invalidation, polling, and offline queueing.
2. **Called by:** Pages/components listed in the registry.
3. **Calls:** `@shared/routes`, `apiFetch`/`queryClient`, `localStorage`.
4. **Owns:** Query keys, cache invalidation, optimistic profile updates, 60s crisis polling, 2s tablet-event flush, active-child tracking, instructional decision/review-queue reads.
5. **Fails:** Read errors expose `error`/empty data; mutation errors roll back optimistic state; the tablet queue persists and retries on interval / `online` / `visibilitychange`.

---

### L2 · API Gateway

#### Core Route Registrar — `server/routes.ts` + `server/routes/*`
1. **Why:** Turn HTTP requests into validated, authorized calls into the services, and enforce the `/api` + `/health` + `/ready` routing contract.
2. **Called by:** `server/index.ts` (`registerRoutes`).
3. **Calls:** Domain registrars under `server/routes/` (auth, child profile, voice, adaptive, session/tablet, behavior, assessment, mail, Learn & Play, instructional safety), then `registerPhase4Routes`; shared `httpContext` / rate limit / session middleware; `readinessHandler`.
4. **Owns:** Registrar composition, auth/ownership wiring entry points, `/health` + `/ready` + JSON-404 fallback.
5. **Fails:** Zod validation → 400; auth/ownership failure → 401/403; unmatched `/api` → JSON 404 (never SPA HTML); handler 5xx → generic `"Internal Server Error"` (no stack in the body).

#### Phase 4 Route Registrar — `server/registerPhase4Routes.ts`
1. **Why:** Register therapist + crisis endpoints and expose the crisis evaluation/sweep entry points.
2. **Called by:** `server/routes.ts` (routes) and `server/index.ts` (`runCrisisSweep` cron).
3. **Calls:** `storage`, `crisisEngine`, `crisisAlerts`, `crisisEmail`, `therapistAuth`, `phase4Middleware`, `behaviorPhase3`, `appUrl`.
4. **Owns:** Therapist/crisis HTTP surface and the `runCrisisEvaluationForChildWithDelivery`/`runCrisisSweep` orchestration.
5. **Fails:** SOS awaits delivery before responding with `deliverySummary`; sweep failures per child are caught so one child never blocks the batch.

#### Bootstrap & Serving — `server/index.ts`, `server/{static,vite,log,startupDiagnostics}.ts`
1. **Why:** Build the Express app/server, wire logging + serving, run startup diagnostics, and start crons + outbox relay.
2. **Called by:** Process entry (`npm run dev` / `dist/index.cjs`).
3. **Calls:** `routes`, `static`/`vite`, `sessionStore`, `storage`, `registerPhase4Routes` (`runCrisisSweep`), `crisisAlerts` (`retryFailedCrisisEmails`), `events/outboxRelay`, `startupDiagnostics`.
4. **Owns:** Middleware order, SPA fallback, cron scheduling guard (`__auxelCronsStarted`), capability logging (DB / Mailgun / Redis / outbox schema / voice URL / object store).
5. **Fails:** Production missing `PUBLIC_APP_URL` (https), `DATABASE_URL`, or `RECAPTCHA_SECRET_KEY` → process exits; production without `DATABASE_URL` never falls back to MemoryStorage (`assertStoragePolicy`); cron/relay errors are isolated and logged, not fatal; missing `outbox_events` is reported at boot so schema drift is visible. `/ready` returns non-200 when Postgres/Redis probes fail.

---

### L3 · Application Services

#### Behavior Phase-3 Service — `server/behaviorPhase3.ts`
1. **Why:** Assemble the recommendations read path (events → engine context → recommendations) for the API.
2. **Called by:** `registerBehaviorRoutes.ts` (recommendations/outcomes), `registerPhase4Routes.ts` (therapist summary).
3. **Calls:** `storage`, `shared/behavior/recommendations`, `behaviorPipelineCache`.
4. **Owns:** Server orchestration of recommendations + engine-context (adherence/cooldown) assembly.
5. **Fails:** On compute error the endpoint returns an error; empty event history yields empty patterns/recommendations, not a crash.

#### Behavior Pipeline Cache — `server/behaviorPipelineCache.ts`
1. **Why:** Soft-cache `PipelineResult` in Redis by `(childId, maxOccurredAtMs)` to cut recomputation cost.
2. **Called by:** `behaviorPhase3` recommendations read path.
3. **Calls:** Redis (optional), `runBehaviorPipeline` on miss.
4. **Owns:** TTL cache only — **not** source of truth. Recommendations are always derived from SoT inputs; see [docs/adr/003-behavior-recommendations-derived.md](docs/adr/003-behavior-recommendations-derived.md).
5. **Fails:** Redis errors degrade to in-process recompute.

#### Behavior Audit Service — `server/behaviorAuditService.ts`
1. **Why:** Apply ranked recommendations to the care plan non-destructively, with idempotency + audit (Phase-3 write path).
2. **Called by:** `registerBehaviorRoutes.ts` (`POST /api/care-plan/apply-recommendations`).
3. **Calls:** `storage`, `shared/behavior/carePlanPatch`.
4. **Owns:** Idempotency-key tracking + audit-event emission for care-plan patches.
5. **Fails:** Duplicate idempotency key → no-op returning the prior result; patch error (`Result.err`) → 4xx, care plan unchanged.

#### Learner Journey Engine — `server/journeyEngine.ts`
1. **Why:** Load skill targets/sessions/profile and delegate to the shared journey builder for `/api/behavior/journey`.
2. **Called by:** `registerBehaviorRoutes.ts` (`assessLearnerJourney`).
3. **Calls:** `storage`, `shared/behavior/journey`.
4. **Owns:** Row→domain-type mapping only.
5. **Fails:** Missing learner profile → journey computed without Phase-4b inferences (never throws).

#### Adaptive Engine (server adapter) — `server/adaptiveEngine.ts`
1. **Why:** Persist/replay adaptive snapshots and derive the UI contract from events, then persist gated instructional decisions via `commit`.
2. **Called by:** `registerAdaptiveRoutes.ts` (`/api/adaptive/*`); ABC ingest in `registerBehaviorRoutes.ts`; Child Tablet indirectly via `use-adaptive-state`.
3. **Calls:** `storage.createAdaptiveStateTransition`, `shared/adaptive/*`, `shared/instructional-safety` `commit`.
4. **Owns:** Read-model pairing rules + apply orchestration (reduce/policy/landscape inside the storage-locked transition) + instructional persist of gated views.
5. **Fails:** ABC path logs adaptive errors and still returns 201 for the ABC write; duplicate `eventId` returns the prior snapshot/audit; concurrent same-child applies serialize under the advisory lock / Memory queue; mismatched audit/snapshot sequences recompute UI instead of serving a stale contract; `commit` failures must not invent `applied: true` outside `commit.ts`.

#### Instructional Safety Adapter — `server/routes/registerInstructionalSafetyRoutes.ts`
1. **Why:** Expose caregiver-owned reads of instructional decisions and the review queue without a second apply path.
2. **Called by:** `server/routes.ts`; Overview / Adaptive Explainability via `use-instructional-safety`.
3. **Calls:** `storage` instructional helpers, `assertOwnsChild`.
4. **Owns:** HTTP surface only.
5. **Fails:** Non-owner (including linked therapist) → 403; missing child → 404.

#### Crisis Engine — `server/crisisEngine.ts`
1. **Why:** Decide *when* data crosses a safety threshold warranting a caregiver alert, deterministically and with suppression.
2. **Called by:** `registerPhase4Routes.ts` — SOS route, child-signal route (`POST /api/crisis/child-signal`), `runCrisisEvaluationForChildWithDelivery`, and the sweep.
3. **Calls:** `storage`, `phase4StorageCore`, `shared/behavior/crisisCopy`, `shared/schema`.
4. **Owns:** Trigger firing rules (pattern threshold, recommendation neglect, SOS, child safety signal) + post-resolution suppression windows.
5. **Fails:** Evaluation runs best-effort on ingest (`.catch(() => {})`) so a crisis-eval error never blocks event ingestion; suppression prevents duplicate alerts.

#### Crisis Alert Delivery — `server/crisisAlerts.ts`, `server/crisisEmail.ts`
1. **Why:** Deliver fired crisis alerts by email with retry, and track delivery status.
2. **Called by:** `registerPhase4Routes.ts` (`deliverCrisisAlert`), `index.ts` cron (`retryFailedCrisisEmails`).
3. **Calls:** `crisisEmail` → `sendTransactionalEmail` in `passwordResetEmail` (Mailgun, then SMTP, then Resend; E2E-007), `storage`, `phase4StorageCore`.
4. **Owns:** Retry schedule `[0, 60s, 5m, 30m]` and per-recipient delivery records.
5. **Fails:** Each attempt records failure with the provider's reason (addresses masked); exhausted attempts are flagged and picked up by the failed-email retry cron, which drops recipients who no longer have access to the child.

#### Phase 4 Middleware & Storage Core — `server/phase4Middleware.ts`, `server/phase4StorageCore.ts`
1. **Why:** Enforce role-based access (caregiver/therapist) and provide the therapist/crisis SQL layer.
2. **Called by:** Domain registrars under `server/routes/*` + `registerPhase4Routes.ts` (middleware); `crisisEngine`, `crisisAlerts`, `storage` (data functions).
3. **Calls:** `db`, `shared/schema`.
4. **Owns:** Therapist authorization checks + Phase-4 persistence functions.
5. **Fails:** Wrong role → 403; a therapist not linked to a child → access denied before any data read.

#### Therapist Auth — `server/therapistAuth.ts`
1. **Why:** Generate/verify hashed therapist invite tokens.
2. **Called by:** `registerPhase4Routes.ts` (invite create/accept).
3. **Calls:** `crypto`.
4. **Owns:** Invite-token hashing.
5. **Fails:** Token mismatch → invite rejected; no state change.

#### Voice TTS Proxy / Samples / Telemetry — `server/{voiceTtsProxy,voiceSamples,voiceTelemetry}.ts`
1. **Why:** Bridge the app to the Coqui XTTS service (multi-clip enroll + speak + warmup), manage one object-store reference sample per child, and record privacy-safe telemetry.
2. **Called by:** `registerVoiceRoutes.ts` (`/api/voice/*`, `/api/communication/voice-enroll`, sample upload/delete, analytics ingest).
3. **Calls:** `VOICE_TTS_SERVICE_URL`, `objectStore`, `storage`, `shared/schema`.
4. **Owns:** Proxy framing, sample storage, telemetry consent gate, warmup proxy; server-only enrollment id (`voice_enrollments`) after averaged multi-clip enroll.
5. **Fails:** Voice service unreachable → error surfaced so the client falls back to browser TTS; telemetry never stores raw audio/text; oversized enroll bodies are rejected by Express before the handler (raised JSON limit **only** on voice enroll/sample paths, not globally).

#### Pronunciation Prepare Service — `server/pronunciation/*`, `shared/pronunciation/*`
1. **Why:** Make spoken output consistent (medical/AAC terms) via exceptions + G2P without hard-coding a giant client dictionary.
2. **Called by:** `registerVoiceRoutes.ts` (`prepare-speakable`, speak, speak/stream, overrides CRUD).
3. **Calls:** `pronunciation_overrides` table, shared prepare pipeline, G2P adapter.
4. **Owns:** Child/global override maps and prepare-for-child orchestration.
5. **Fails:** G2P/backend errors fall through to passthrough/normalized text; speak still proceeds with best-effort speakable string.

#### Auth & Session Services — `server/auth.ts`, `server/sessionStore.ts`, `server/security/password.ts`
1. **Why:** Hash/verify passwords, verify reCAPTCHA, and store runtime sessions (Redis or DB/hashed-token).
2. **Called by:** `registerAuthRoutes.ts` (auth endpoints), `index.ts` (session store bootstrap), `registerPhase4Routes.ts`.
3. **Calls:** `crypto`, Redis (optional), `db`.
4. **Owns:** argon2id hashing + legacy scrypt verify with upgrade-on-login + session lifecycle.
5. **Fails:** Redis-down → DB-backed sessions; switching `REDIS_URL` on/off invalidates the prior session store (users re-login); recaptcha unset is **dev-only** (production requires `RECAPTCHA_SECRET_KEY`; `REQUIRE_CAPTCHA=0` is ignored in production); bad password → generic auth failure; rehash DB blip logs and still completes login.

#### Security Middleware — `server/security/{authMiddleware,rateLimit,otpSendRateLimit,token}.ts`
1. **Why:** Guard auth/ownership, throttle abuse, and hash tokens/OTPs.
2. **Called by:** Domain registrars under `server/routes/*`, `registerPhase4Routes.ts`.
3. **Calls:** Express, `crypto`.
4. **Owns:** Rate windows (300/min API, 10/15min auth, 3/10min OTP), IDOR assertion, token hashing.
5. **Fails:** Over-limit → 429 `Retry-After`; ownership violation → 403 before any data access. Therapists linked to a child still fail `assertOwnsChild` on tablet/instructional/most behavior routes.

#### Email & Mail Ingestion — `server/passwordResetEmail.ts`, `server/mailgun.ts`, `server/mail/*`, `server/appUrl.ts`
1. **Why:** Send transactional email with provider fallback and ingest inbound Mailgun mail.
2. **Called by:** `registerMailRoutes.ts` (reset/webhooks/inbox), `crisisEmail`, `registerPhase4Routes.ts` (invites).
3. **Calls:** Mailgun/SMTP/Resend, `objectStore`, `db`, `appUrl`.
4. **Owns:** Provider selection (Mailgun→SMTP→Resend→none), webhook signature verification, inbound normalization.
5. **Fails:** No provider configured → in dev the OTP is printed to console; webhook signature mismatch → rejected; provider error → typed failure reason.

#### Object Store — `server/objectStore.ts`
1. **Why:** Persist blobs (raw MIME, payloads, attachments, voice samples) behind one interface.
2. **Called by:** Mail service, `voiceSamples`.
3. **Calls:** AWS SDK (S3/R2) or local filesystem.
4. **Owns:** Backend selection (`OBJECT_STORE_BUCKET` vs `uploads/object-store/`).
5. **Fails:** No bucket configured → local-filesystem fallback (never blocks the request).

#### Storage Abstraction — `server/storage.ts` → `server/storage/*`, `server/db.ts`
1. **Why:** Be the single data-access boundary so services never touch SQL directly.
2. **Called by:** Every service + route handler; outbox relay (`processUnpublishedOutboxBatch`); adaptive engine (`createAdaptiveStateTransition`).
3. **Calls:** `db` (Drizzle/Postgres), `shared/schema`, `phase4StorageCore`, `events/outboxEnvelopes`.
4. **Owns:** Persistence — all CRUD/window queries, idempotent ingest, care-plan replace/append, transactional outbox co-writes, locked adaptive transitions with `eventId` idempotency.
5. **Fails:** No `DATABASE_URL` → `MemoryStorage` in **non-production** only (`assertStoragePolicy` throws in production); DB error → surfaced to the handler as 500 with a generic body; outbox insert failure rolls back the domain write (same transaction); duplicate adaptive `(childId, sequenceNumber)` or `eventId` rejects (Memory mirrors Postgres uniqueness).

#### Transactional Outbox & Domain Events — `server/events/*`, `shared/events/*`
1. **Why:** Decouple durable domain writes from async stream consumers with at-least-once publish semantics.
2. **Called by:** `storage` insert paths (tap / ABC / crisis); `server/index.ts` (`startOutboxRelay`).
3. **Calls:** Redis `XADD` via `publishEvent`, Zod `auxelEventSchema`, `storage.processUnpublishedOutboxBatch`.
4. **Owns:** Envelope schemas, outbox claim/publish/retry, stream key contract (`json`-only field).
5. **Fails:** No `REDIS_URL` → relay no-ops, outbox accumulates, APIs unaffected; publish failure increments `attempt_count` and retries on the next tick; consumers must dedupe `eventId`.

#### Not-yet-wired — `server/cache/promptCache.ts`, `server/queue/logBatcher.ts`
1. **Why:** Two implemented-but-unwired optimizations (prompt cache, session-log batcher). The former `temporaryEmergencyAccount.ts` seed user is **removed**.
2. **Called by:** **nothing yet**.
3. **Calls:** `storage`, `shared/schema`.
4. **Owns:** Nothing durable / not on the live path.
5. **Fails:** The unwired helpers cannot fail because they are not invoked.

---

### L4 · Behavior Intelligence Domain

Canonical closed-loop map: [`docs/BEHAVIORAL_LEARNING.md`](docs/BEHAVIORAL_LEARNING.md). Component contracts above under Registry § L4.

#### Behavior Intelligence Engine (Pipeline) — `shared/behavior/engine/pipeline.ts`, `recommendations.ts`, `shared/behaviorPatterns.ts`
1. **Why:** Turn historical events into detected patterns + confidence + ranked recommendations, deterministically (no LLM).
2. **Called by:** `behaviorPhase3.ts`, `behaviorPipelineCache.ts`, `journeyEngine` (via `analyzeChild`), analytics summary path.
3. **Calls:** `patternDetection`, `matchers/registry`, `scorePatterns`, `inferenceEngine`, `interventionRules`, `outcomeCalibration`, `evidenceMeta`.
4. **Owns:** Pipeline sequencing (B1→B7), stage timing, golden-master subset.
5. **Fails:** Pure/deterministic; empty inputs → empty results; invalid config falls back to `DEFAULT_ANALYTICS_CONFIG`.

#### Pattern Taxonomy — `shared/behavior/patternTaxonomy.ts`
1. **Why:** Be the versioned source of truth for pattern IDs, severities, and the `DetectedPattern` schema.
2. **Called by:** Nearly every behavior module.
3. **Calls:** `zod`.
4. **Owns:** Pattern-ID membership + severity enum + category metadata + legacy-alias resolution.
5. **Fails:** Unknown ID → `normalizePatternId` returns `null` (callers skip), preventing silent bad IDs.

#### Pattern Detection & Matchers — `shared/behavior/patternDetection.ts`, `engine/matchers/*`
1. **Why:** Compute metrics and fire the 10 pattern heuristics from events.
2. **Called by:** The pipeline (registry + legacy paths).
3. **Calls:** `patternTaxonomy`, `analytics/config`, `conflicts`, `normalize`, `recoveryConfidence`, `severityScope`, `windowing`, `shared/schema`.
4. **Owns:** Pattern detection — per-pattern fire rules, confidence-from-count, recovery stats.
5. **Fails:** Deterministic thresholds; capped at 10 patterns; conflicting patterns resolved before return.

#### Intervention Catalog & Rules — `shared/behavior/interventionCatalog.ts`, `interventionRules.ts`
1. **Why:** Define the 10 interventions and rank/suppress them per detected pattern.
2. **Called by:** The pipeline (`evaluateInterventionRecommendations`), `carePlanPatch`, `outcomes`.
3. **Calls:** `patternTaxonomy`, `zod`.
4. **Owns:** Priority formulas + cooldown/contraindication/blocked-by-pattern gates + merge.
5. **Fails:** No matching patterns → empty recommendations with recorded suppressions/trace.

#### Inference Engine — `shared/behavior/inferenceEngine.ts`
1. **Why:** Surface higher-level clinical narratives (R1–R7) from patterns + learner context.
2. **Called by:** The pipeline (B4), learner journey.
3. **Calls:** `patternDetection`, `analytics/config`, `analytics/types`, `journey/types`, `journey/skillState`.
4. **Owns:** Inference rule logic + priority-zero (safety) surfacing.
5. **Fails:** R5–R7 gated off by default; capped at 4 inferences; missing profile simply yields fewer inferences.

#### Care-Plan Patch — `shared/behavior/carePlanPatch.ts`
1. **Why:** Convert ranked recommendations into non-destructive, digestible care-plan patch items.
2. **Called by:** `behaviorAuditService.ts`.
3. **Calls:** `interventionRules`, `interventionCatalog`, `primitives`.
4. **Owns:** Goal-text templates + existing-item cooldown + patch digest + rank validation.
5. **Fails:** Invalid rank/selection → `Result.err` (caller returns 4xx, no write); already-active items are skipped, not duplicated.

#### Outcomes & Calibration — `shared/behavior/outcomes.ts`, `engine/{outcomeCalibration,scorePatterns}.ts`
1. **Why:** Measure adherence/trends and feed outcome signals back into confidence.
2. **Called by:** `behaviorPhase3` (outcomes API), the pipeline (B3/B7).
3. **Calls:** `interventionRules`, `interventionCatalog`, `primitives`, `evidenceMeta`, `patternTaxonomy`.
4. **Owns:** Adherence math, weekly bucketing/regression, confidence boost/cap + adverse detection.
5. **Fails:** Insufficient data → `insufficient_data` direction (no misleading trend); calibration is a bounded adjustment, never unbounded.

#### Evidence Metadata & Conflicts — `shared/behavior/engine/evidenceMeta.ts`, `shared/behavior/conflicts.ts`
1. **Why:** Attach citations/evidence levels for BCBA transparency and drop mutually exclusive patterns.
2. **Called by:** `scorePatterns` (evidence), `patternDetection` (conflicts).
3. **Calls:** `patternTaxonomy`, `interventionCatalog`, `engine/types`.
4. **Owns:** Citation keys + evidence levels + conflict-winner rationale.
5. **Fails:** Static maps; a missing entry is a compile-time error (exhaustive over the ID enums).

#### Learner Journey Domain — `shared/behavior/journey/*`
1. **Why:** Derive skill state, evaluate progression gates, hypothesize function, and generate personalized feedback.
2. **Called by:** `journeyEngine.ts` (`buildLearnerJourneyResult`), inference engine (skill state).
3. **Calls:** `analytics`, `patternDetection`, `shared/schema`.
4. **Owns:** Skill-phase derivation + 4 progression gates + function-hypothesis rules (always `confirmed: false`) + next-step selection.
5. **Fails:** No targets/sessions → empty journey; hypotheses are never treated as confirmed (clinical guardrail CF-1).

#### Behavior Support Kernel — `shared/behavior/{windowing,severityScope,normalize,recoveryConfidence,primitives}.ts`, `analytics/*`
1. **Why:** Shared low-level building blocks (window math, scope, normalization, confidence, `Result`/dates, config).
2. **Called by:** Detection, inference, scoring, care-plan patch, outcomes.
3. **Calls:** `analytics/config`, `shared/schema`, `normalize`.
4. **Owns:** B1 window definition, scope eligibility, normalization contracts, confidence rules.
5. **Fails:** Invalid timestamps → `toMs` returns `null` and the event is recorded as `SkippedEvent` (never silently counted).

#### Behavior/Crisis Schemas & Copy — `shared/behavior/{phase3Schemas,phase4Schemas,crisisCopy,crisisDeliveryCopy}.ts`
1. **Why:** Define Phase 3/4 wire contracts and human-readable crisis copy.
2. **Called by:** `shared/routes.ts`, `crisisEngine`, `CrisisBanner`, `use-crisis-events`.
3. **Calls:** `zod`, `shared/schema`, `interventionCatalog`, `patternTaxonomy` (type only).
4. **Owns:** Behavior/crisis wire shapes + banner/delivery copy strings, including the not-an-emergency line (no "call 911") and the plain pattern names on pattern alerts.
5. **Fails:** Schema parse failure → 400 at the boundary; copy functions always return a safe default string.

---

### L4 · Adaptive Domain

#### Adaptive Engine (event-sourced UI adaptation) — `shared/adaptive/*`
1. **Why:** Deterministically map a child's event stream to a tablet UI contract (landscape, density, sensory intensity, allowed actions). Not RL; not the recommendation audit. Pace is `presentationPacePreset`; load is `sessionLoadScore`.
2. **Called by:** `server/adaptiveEngine.ts` (apply/read/replay).
3. **Calls:** `constants`, `model`, `guards`, `zod` (self-contained).
4. **Owns:** State deltas, 8 policy rules, 5 landscapes with safety overrides, UI-contract derivation, replay, LLM advisory-only guard.
5. **Fails:** Safety overrides always win over policy; frozen outputs prevent mutation; `communicationAlwaysAvailable` is an invariant even in the most restrictive landscape.

---

### L4 · Instructional Safety Domain

#### Instructional Safety Gate — `shared/instructional-safety/*`
1. **Why:** One permission check so engines cannot auto-apply landscapes or learner-support actions, and so ML cannot bypass the same gate later.
2. **Called by:** `server/adaptiveEngine.ts` (`commit`); LearnModePanel candidates; instructional routes (reads); CI greps.
3. **Calls:** Strategy registry, banned-explanation / ML-label denylists, storage only inside `commit`.
4. **Owns:** `evaluate` (always `applied: false`), `commit` (only `applied: true` writer), draft strategy registry, learn ladder, instructional-support shape.
5. **Fails:** Unknown/draft strategies do not auto-apply; Talk-hiding candidates are rejected; writes outside `commit.ts` fail `check:instructional-all`. Crisis/SOS never pass through `evaluate`.

---

### L5–L6 · Shared Contracts & Data

#### API Contract Layer — `shared/routes.ts`
1. **Why:** One typed source of truth for every endpoint, shared by client and server.
2. **Called by:** All client hooks and all server route handlers.
3. **Calls:** `schema`, `adaptive/*`, `behaviorPatterns`, `behavior/recommendations`, `behavior/phase3Schemas`, `behavior/journey/types`, instructional-safety wire types.
4. **Owns:** Paths, HTTP methods, request/response Zod shapes.
5. **Fails:** Drift between client and server is caught at compile time (shared types) rather than at runtime.

#### Database Schema — `shared/schema.ts`, `drizzle.config.ts`, `migrations/*.sql`
1. **Why:** Declare every table, constraint, insert schema, enum, and inferred type once (87 table declarations on 2026-12-24: 77 public, 6 `assessment`, 4 `auth` shadow; plus the SQL-only `aac` and `mlplatform` schemas).
2. **Called by:** `storage`, `db`, `routes`, and most domain modules (types).
3. **Calls:** `drizzle-orm`, `drizzle-zod`, `zod`, `adaptive/snapshots`.
4. **Owns:** The relational schema + derived types.
5. **Fails:** Schema/migration mismatch surfaces on `db:push`/query; `MemoryStorage` mirrors the same shapes for parity.

#### Shared Config & Constants — `shared/config.ts`, `shared/passwordReset.ts`
1. **Why:** Validate/normalize profile settings and hold the OTP TTL.
2. **Called by:** Configuration/Assessment pages, `config`-consuming server handlers, reset flow.
3. **Calls:** `schema` (types only).
4. **Owns:** Profile validation rules + OTP TTL (`2 min`).
5. **Fails:** Invalid values are clamped/normalized to safe defaults (e.g. `clampComplexity`) rather than rejected outright.

---

### L7 · External Services & Tooling

#### Voice Service — `voice-service/main.py`
1. **Why:** Perform neural voice cloning + TTS (Coqui XTTS) out-of-process on CUDA/MPS/CPU.
2. **Called by:** `server/voiceTtsProxy.ts` via `VOICE_TTS_SERVICE_URL` (`/enroll`, `/synthesize`, `/synthesize/stream`, `/health`, `/warmup`).
3. **Calls:** Coqui TTS XTTS v2, PyTorch, FastAPI.
4. **Owns:** Model load, speaker-latent enroll cache, synthesis + sentence streaming.
5. **Fails:** Unreachable/slow → proxy errors and the client falls back to browser Web Speech; cold start mitigated by `/warmup`; TOS/checkpoint/load issues return 503 with detail.

#### Build, Scripts & Tests — `script/build.ts`, `scripts/behavior-outcome-dashboard.ts`, `test/*`, `vite*.config.ts`, `vitest*.config.ts`
1. **Why:** Bundle for production, provide operator scripts, and run the test pyramid.
2. **Called by:** `npm` scripts / CI.
3. **Calls:** esbuild/Vite, Vitest, MSW, k6.
4. **Owns:** Build + test/stress/load configuration.
5. **Fails:** Build/test failure blocks release (fails CI); no runtime impact on the running app.

---

## Display for People All Over the Spectrum

The app serves users across the full autism spectrum. **How we display and adapt the interface** is as important as the architecture.

### 1. **Child tablet (child-facing)**

- **Complexity levels**  
  Content and difficulty are driven by the **skill assessment** (recommended complexity and domain scores). Lower support needs → more options and steps; higher support needs → fewer, clearer choices and stronger structure.

- **Sensory and access**
  - **Sound**: Optional TTS and sound effects; can be turned off or reduced (profile: `sensoryPreferences.sound`).
  - **Visual**: Feedback (toasts, highlights) can be disabled (`visualFeedback: false`) for sensitivity.
  - **Motion**: Animations and transitions should stay minimal and optional where possible.
  - **Layout**: Large touch targets, clear labels, and consistent placement so the same actions stay in the same place.

- **Communication**
  - **Talk board packs** are the default way to express needs — phrase tiles with clear labels and monochrome icons in colored orbs (high contrast, large targets).
  - **Board packs** add feelings, pain scale, ICU, mental health, and other grids behind a frequency-grouped dropdown, so caregivers expose only what the child needs.
  - **Alphabet/spell** mode lets the child compose a message letter-by-letter (silent taps) before Message Bar **Speak**.
  - **Play-comm (when Learn & Play UI is on):** typed speech composer with IndexedDB drafts that survive reload; **AAC shadow** row (six deterministic symbol slots); Fast Support tray; Quiet Mode as a reversible client overlay (never an overload detection event). All communication modalities stay available under Quiet Mode and under any support context.
  - **Cloned voice (optional):** when enrolled, Speak can use the child’s caregiver-consented voice clone; otherwise device speech — never silent when sound is enabled.
  - **Safety tiles** on the Mental Health board give the child a calm acknowledgement and fire an immediate caregiver alert — with no alarming UI on the tablet.
  - Learn/Play are optional and can be hidden (`interfaceType: 'simple'`) for a communication-only experience.
  - Copy and visuals avoid figurative language and keep language literal and predictable.

- **Tasks and routines (partial, not complete)**
  - Tablet Learn/Play already exist as assessment-driven prompts/games.
  - The Learn & Play skill-tree / `RoutineEditorPage` UI exists but is **production-off** (feature flags) and has **no durable routine/reward store**.
  - Play-comm Stop shows only neutral options (`stay_quietly` | `go_home` | `open_support` | `close_app`) — never auto-opens a support workflow.
  - Display should still scale: from single-step “one thing now” to multi-step routines, depending on profile/assessment — that durable module is not shipped.

- **Rewards (partial)**
  - Learn & Play shows a star jar; balance is durable in `lap_star_ledger` when `DATABASE_URL` is set (`GET /api/learn-and-play/stars`). Client may still read localStorage as a fallback until fully migrated.
  - Avoid flashing or automatic animation; prefer caregiver-controlled or low-motion feedback.

### 2. **Caregiver dashboard**

- **Clarity over clutter**  
  Charts and logs should answer: “What did my child do?” and “What’s the trend?” without requiring prior analytics experience.

- **Language**  
  Use plain language and, where relevant, the same terms used in the skill assessment (e.g. support tier, domain names) so caregivers can align with reports and professionals.

- **Spectrum-aware defaults**  
  Defaults (e.g. complexity, sensory preferences) should be safe for more sensitive users; caregivers can increase stimulation or complexity if needed.

### 3. **Data and personalization**

- **One profile per child**  
  All display and behavior (complexity, themes, sensory prefs, interface type) are per child profile so the same app can serve siblings or classrooms with different needs.

- **Assessment drives experience**  
  Skill assessment results explicitly control:
  - Which prompts and how many game rounds (Learn/Play).
  - Ordering of content by domain (e.g. more support in communication → communication-first prompts).
  - Recommended complexity level used across the tablet until the caregiver changes it.

- **Future: routines and full reward economy**  
  Durable routine builder and a complete token/reward module are **not shipped**. `lap_star_ledger` records star balance only. When full routines/rewards land, they should:
  - Read/write through the same data layer (DB).
  - Respect the same profile and assessment settings (complexity, sensory, interface type).
  - Expose only the level of structure (e.g. number of steps, tokens) appropriate to the child’s assessed level.
  - Pass landscape/support changes through instructional `evaluate`/`commit`.

---

## Platform overview

This appendix keeps the **classic** sections above (Mapping → Registry → Five Questions → Spectrum) intact.
It adds runtime/stack detail that used to live only in README / EVENTS, plus Redis hosting stages in [`docs/REDIS.md`](docs/REDIS.md).

### System overview

```
Browser (React 18 + Vite + TanStack Query + Wouter)
    │  cookie: auxel_session
    ▼
Express API (server/index.ts → routes.ts orchestrator → server/routes/* + registerPhase4Routes.ts)
    ├── IStorage → server/storage/* → Postgres (Drizzle); MemoryStorage **dev/CI only** (banned in production)
    ├── GET /health (liveness) · GET /ready (Postgres + optional Redis)
    ├── Object store → S3/R2 or uploads/object-store/
    ├── Optional Redis (local: docker compose redis) → sessions + outbox → Streams
    ├── Optional VOICE_TTS_SERVICE_URL → FastAPI Coqui XTTS (voice-service/)
    ├── Optional AAC_VIA_SERVICE → aac-service (:4002) → boards + tablet-events (+ inference reorder)
    ├── Optional inference-service (:4003) ← aac-service predict/tiles (confidence-gated)
    ├── Optional AUTH_VERIFY_VIA_SERVICE → auth-service (:4001) → session verify only
    ├── Optional ASSESSMENT_VIA_SERVICE → assessment-service (:4004) → skill assessments
    └── Optional email → Mailgun → SMTP → Resend
```

**Local companion topology (development)**

```
Your computer
 ├── AuXel backend (`npm run dev`) — HTTP :3000
 ├── PostgreSQL (`DATABASE_URL`)
 ├── Redis (`docker compose up -d redis`)  → docs/REDIS.md
 ├── Optional aac-service (:4002) + inference-service (:4003) — compose profiles `aac`, `inference`
 └── Optional observability + HTTPS edge
     (`docker compose up -d caddy otel-collector prometheus tempo grafana`)
     → docs/OBSERVABILITY.md (Caddy :443 → app; Grafana :3001)
```

**Actors**

| Actor | Primary surfaces | Access model |
|-------|------------------|--------------|
| **Child** | `/child` tablet (Talk / Learn / Play) | Uses caregiver session; produces `tablet_events` |
| **Caregiver** | `/dashboard/*` | Owns `child_profiles`; full read/write |
| **Therapist** | `/dashboard/therapist` | Invite-gated, **read-only**: Phase-4 summary/export plus the child-scoped reads that use `assertChildAccess` (behavior recommendations, crisis list/health, skill-assessment read, assessment analyze); **403** on tablet, instructional and write APIs (`assertOwnsChild` is owner-only) |
| **Clinician (export)** | Visit Packet / clinical-packet JSON | Caregiver print or therapist export — no separate login |

**Layer map (L0–L8)** — see [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd):

| Layer | Responsibility |
|-------|----------------|
| **L0** | Actors (child, caregiver, therapist, clinician export) |
| **L1** | React client — tablet, dashboard, auth, assessment |
| **L2** | Express API gateway — Zod-validated routes, auth/ownership |
| **L3** | Application services — storage adapters, crisis, voice proxy, journey, audit, instructional HTTP adapter |
| **L4** | Domain compute in `shared/` — behavior pipeline + adaptive engine + instructional-safety gate (deterministic, no LLM on recs) |
| **L5–L6** | `IStorage` + PostgreSQL schema (`shared/schema.ts`, `migrations/`) |
| **L7** | Externals — voice-service, aac-service, inference-service, auth-service, assessment-service, Redis, email, object store, optional OpenAI |
| **L8** | Closed loops — events → patterns → recs → care plan → outcomes; crisis triggers |

---

### Tech stack

| Layer | Choices |
|-------|---------|
| **UI** | React 18, Wouter, TanStack Query v5, Tailwind CSS, Radix/shadcn, Framer Motion, Recharts |
| **API** | Express 5, Zod, typed contracts in `shared/routes.ts` |
| **Data** | Drizzle ORM + PostgreSQL; modular `server/storage/*`; `MemoryStorage` parity for **dev/CI** (banned in production); 87 table declarations (2026-12-24) |
| **Auth** | Passport local + HTTP-only `auxel_session`; Redis sessions when `REDIS_URL` set, else DB |
| **Passwords** | Argon2id (`server/security/password.ts`); legacy scrypt still verifiable; upgrade-on-login after successful verify |
| **Voice** | Optional voice service (`voice-service/`): Qwen3-TTS (`qwen_main.py`, recommended; MLX on Apple Silicon, PyTorch elsewhere) or Coqui XTTS v2 (`main.py`, legacy); browser Web Speech fallback |
| **AAC / inference** | Optional `aac-service` (:4002) + `inference-service` (:4003); monolith proxy + dual-write to `aac` schema; static registry fallback when flags off |
| **Events** | Transactional outbox (`outbox_events`) → Redis Streams (`auxel:events`); dual-path adaptive/crisis until Phase 6 consumers |
| **Local Redis** | Docker Compose `auxel-redis` ([docs/REDIS.md](docs/REDIS.md)); beta → Upstash; scale → ElastiCache |
| **Email** | Mailgun (primary) → SMTP → Resend |
| **AI** | Optional OpenAI for assessment narrative only — **not** on the behavior recommendation path |
| **Build / test** | Vite 7, esbuild (`script/build.ts`), Vitest, MSW, fast-check, k6 |

Path aliases: `@/` → `client/src`, `@shared` → `shared/` (`vite.config.ts`).

---

### Runtime topology & graceful degradation

**Production boot requires** `PUBLIC_APP_URL` (`https://…`), `DATABASE_URL`, `RECAPTCHA_SECRET_KEY`, `REDIS_URL` and `OBJECT_STORE_BUCKET` (`assertStoragePolicy`, `assertRedisPolicy` and `assertObjectStorePolicy` in `server/index.ts`), plus database TLS, a voice-service token when voice is configured, a non-sandbox mail domain when mail is configured, and a telemetry hash key: the full list is the start-up checks table under Server Bootstrap. Voice, email and OpenAI remain optional. The Node process should serve core APIs when those companions are missing. The rows for `REDIS_URL` and `OBJECT_STORE_BUCKET` below describe non-production only.

| Missing dependency | Behavior |
|--------------------|----------|
| `DATABASE_URL` | **Non-production:** `MemoryStorage` — no durability; fine for CI / quick local. **Production:** process does not boot (`assertStoragePolicy`). |
| `REDIS_URL` | **Non-production:** DB-backed sessions; outbox rows still accumulate (if `outbox_events` exists); relay no-ops. `/ready` skips Redis when unset. **Production, Redis down after boot:** the auth, reset and PIN rate limits answer 503 (`requireRedis`, `server/security/rateLimit.ts:76`), so no one can sign in until Redis returns; the general API limit falls back to memory. Local: `docker compose up -d redis` then set `REDIS_URL=redis://localhost:6379` |
| `VOICE_TTS_SERVICE_URL` | Client uses browser Web Speech; enroll/speak proxy returns error → UI fallback |
| Email provider / `EMAIL_FROM` | Dev: OTP printed to console; crisis/invite delivery records failure + retry |
| `OBJECT_STORE_BUCKET` | **Non-production:** local filesystem under `uploads/object-store/`. **Production:** boot refuses |
| `OPENAI_API_KEY` | Assessment analyze returns deterministic summary |
| reCAPTCHA keys | **Non-production:** verification skipped. **Production:** boot exits without `RECAPTCHA_SECRET_KEY`; `REQUIRE_CAPTCHA=0` is ignored |
| `ENABLE_LEARN_AND_PLAY` / `VITE_ENABLE_LEARN_AND_PLAY` | Learn & Play APIs 404 `FEATURE_DISABLED`; dashboard nav hidden (production default) |
| `VITE_AAC_VIA_SERVICE` / `AAC_VIA_SERVICE` | Client loads boards from aac-service; monolith proxies when set. **Off:** static `shared/communicationBoards/` only (always works offline) |
| `AAC_INFERENCE_ENABLED` | aac-service calls inference-service for tile reorder. **Off or unhealthy:** deterministic order only (`fallbackReason` logged) |
| `AAC_SCHEMA_DUAL_WRITE` | Behavior storage writes `public.tablet_events` + `aac.tablet_events` in one txn (fail-closed). **Off:** monolith tables only |

**Background work** (started once via `globalThis.__auxelCronsStarted` in `server/index.ts`):

| Job | Interval | Purpose |
|-----|----------|---------|
| Session cleanup | 1h | Expire stale sessions |
| Apply idempotency cleanup | 1h | Drop old care-plan apply idempotency keys |
| Crisis sweep | at boot (in development only with `CRISIS_SWEEP_ON_START=1`), then 6h | Re-evaluate crisis triggers for every child, one child at a time (audit F-8). A failing crisis job is logged as `crisis_job_failed`, never swallowed |
| Failed crisis email retry + unacknowledged reminders | 5min | Backoff delivery (`[0, 60s, 5m, 30m]`); each attempt is claimed atomically before sending (`server/crisisAlerts.ts:178`, `248`) |
| Rule effectiveness | once shortly after start (jittered), then daily (`scheduleRuleEffectivenessJob`, D-20) | Record closed weeks under a lock; operator-only report (see Rule Effectiveness) |
| Evidence weights | scheduled when configured (`scheduleEvidenceWeightsJob`) | Recompute evidence quality weights |
| Pending object deletions | at boot, then 1h | Retry stored-object deletes left by account deletion |
| Pending voice deletions | at boot, then 1h | Retry voice-embedding deletes left by account deletion |
| Events stream retention | at boot, then 24h (with Redis) | Trim `auxel:events` |
| Outbox relay | ~2s (`OUTBOX_RELAY_INTERVAL_MS`) | Publish unpublished `outbox_events` to Redis Streams |

Every web process runs all of these. Alerts and crisis events are safe with several processes (atomic claims, a unique index on open events); the crisis sweep repeats in each one (audit F-8).

---

### Key data flows

#### 1. Behavioral closed loop (shipped through Phase 4)

```
ChildTablet / AbcLog
  → POST /api/tablet/events | POST /api/behavior-events
  → storage (+ outbox row in same transaction for taps / ABC / crisis)
  → runBehaviorPipeline (B1 window → B2 patterns → B3 score → B4 inference → B6 recs → B7 outcomes)
  → GET /api/behavior/recommendations
  → Overview / AbcLog ("what to do next")
  → POST /api/care-plan/apply-recommendations  (non-destructive patch + audit)
  → POST /api/behavior/interventions/complete → adherence / cooldown on next recompute
  → crisis eval (pattern threshold | recommendation neglect | SOS | child safety signal)
```

| Method | Path | Registrar |
|--------|------|-----------|
| GET/POST | `/api/behavior-events` | `registerBehaviorRoutes` |
| GET | `/api/behavior-events/patterns` | same |
| GET | `/api/behavior/recommendations` | same |
| GET | `/api/behavior/journey` | same |
| GET | `/api/behavior/outcomes` | same |
| POST | `/api/care-plan/apply-recommendations` | same |
| POST | `/api/behavior/interventions/complete` | same |
| GET/POST | `/api/care-plan/items` | same |
| POST/GET | `/api/tablet/events` | `registerSessionTabletRoutes` |
| GET/POST | `/api/adaptive/*` | `registerAdaptiveRoutes` |
| GET | instructional decisions / review queue | `registerInstructionalSafetyRoutes` |
| Learn & Play | `/api/learn-and-play/*` (404 unless flag); `POST /api/learn-and-play/functional-support-events` is 410 GONE — play-comm owns writes | `registerLearnAndPlayRoutes` |
| Play-comm AAC twins | `GET /api/play-comm/aac/shadow` and `/aac/expansions` re-export `rankAacShadowSlots` / `buildHelpMeSayMoreSuggestions` (expansions also require an established plan). The web tablet does not call them. | `registerPlayCommRoutes` |
| Crisis/therapist | `/api/crisis/*`, `/api/therapist/*` | `registerPhase4Routes` |

| Domain | Tables (current home: `public`) |
|--------|----------------------------------|
| Learning core | `behavior_events`, `tablet_events`, `care_plan_items`, `intervention_completions`, `outcome_snapshots` |
| Journey | `learner_profile`, `skill_targets`, `skill_session_logs` |
| Adaptive | `adaptive_state_snapshots`, `adaptive_audit_events`, `adaptive_events`, `adaptive_state_current`, `adaptive_state_checkpoints` |
| Instructional safety | `instructional_decisions`, `instructional_review_queue`; `child_profiles.instructional_support` / `instructional_pilot_opt_in` |
| Crisis | `crisis_events`, `crisis_alert_deliveries`, `crisis_suppression_rules`, `crisis_signal_snapshots` |
| Plumbing | `outbox_events`, `data_retention_policies` |

Client hooks: `use-behavior-events`, `use-behavior-patterns`, `use-behavior-recommendations`, `use-behavior-phase3`, `use-learner-journey`, `use-crisis-events`, `use-adaptive-state`, `use-tablet-events`. Surfaces: AbcLog, Overview, AdaptiveExplainability, ChildTablet, CrisisBanner.

Sanitized fixtures: [`docs/samples/behavioral-learning/`](docs/samples/behavioral-learning/); export helper `scripts/export-behavior-samples.ts`. Contracts: `contracts/http/behaviorRecommendations.schema.json`, `contracts/http/crisisEventListResponse.schema.json`.

Closed-loop map: [`docs/BEHAVIORAL_LEARNING.md`](docs/BEHAVIORAL_LEARNING.md). Observability (infra vs learning-effectiveness): [`docs/OBSERVABILITY_BEHAVIOR.md`](docs/OBSERVABILITY_BEHAVIOR.md). Evidence citations: [`docs/behavior-evidence-map.md`](docs/behavior-evidence-map.md). Product overview: [README — Behavioral learning & adaptive engine](./README.md#behavioral-learning--adaptive-engine).

#### 2. AAC tap ingest (registry-validated)

```
BoardTileGrid tap
  → speakPhrase (TTS) + enqueue tablet_event (localStorage queue, flush ~2s)
  → POST /api/tablet/events
  → validateTabletEventPayload (shared/communicationBoards) — 400 on spoof/mismatch
  → persist tablet_events (+ outbox communication_tap.logged.v1)
  → Mental Health safety tile → POST /api/crisis/child-signal (kind resolved server-side)

Distress tile or pain-scale message (V1-3 §3)
  → also enqueue distress_reported { boardId, tileId }   ("No pain" excluded on the tablet)
  → validateTabletEventPayload: only a hotspot with adaptiveSignal "distress",
    or tileId "pain-composed" on board "pain-scale" — otherwise 400
  → Progress "Hard moments" (Said on the tablet) + Overview "From the tablet"
```

#### 2c. AAC service cutover (dual-run)

```
Child Tablet Talk (VITE_AAC_VIA_SERVICE=1)
  → use-aac-boards → monolith proxy OR direct aac-service GET /v1/boards
  → tilesDeterministic (registry order) + tilesRanked (inference reorder if confidence OK)
  → tap → POST /api/tablet/events (monolith) AND/OR aac-service POST /v1/tablet-events
  → when AAC_SCHEMA_DUAL_WRITE=1: behavior storage writes public.tablet_events + aac.tablet_events (same txn, fail-closed)
  → npm run check:aac-dual-write-consistency (row-count / checksum parity; skips if shadow schema missing)

Inference path (optional)
  → aac-service → inference-service POST /v1/predict/tiles
  → reorderTilesWithinTiers(candidate ids, ranked ids) — tier integrity preserved
  → on circuit-open / low confidence: deterministic order only (fallbackReason logged)
```

See [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md) for exit criteria before dropping `public.tablet_events`.

#### 2b. Play-comm Fast Support / Stop (feature-gated)

```
FastSupportTray or header Break/Stop
  → dispatchFastSupport
      → mapped ids (break/stop/help/more_time) → onLearnerSupport (adaptive BREAK/STOP as today)
      → new ids (quiet/space/…) → POST /api/play-comm/events/functional-support
  → stop_requested → applyStopRequested (resting, preserve draft, NeutralStopOptions)
      → NEVER setLocation("/support") or force supportMode
  → Quiet Mode toggle → client QuietModeDelta + CSS vars (never SENSORY_OVERLOAD_DETECTED)
```

#### 3. Voice speak path

```
Tablet Speak
  → prepareSpeakableText (normalize → overrides → G2P → passthrough)
  → if enrolled + server mode: POST /api/voice/speak|/speak/stream → voiceTtsProxy → Coqui
  → else / on failure: browser Web Speech
  → privacy-safe voice_usage_events (no raw audio/text)
```

#### 4. Domain events (dual-path until Phase 6 consumers)

Producers write the domain row **and** an `outbox_events` row in one Postgres transaction. In-process adaptive/crisis handlers still run on the API path. The relay `XADD`s to Redis Streams for future consumers. Details: [`docs/EVENTS.md`](docs/EVENTS.md).

| `type` | Produced when |
|--------|----------------|
| `communication_tap.logged.v1` | Validated Talk tile tap ingested |
| `behavior_event.created.v1` | ABC log created |
| `crisis.fired.v1` | Crisis engine persists a new crisis event |

Consumers **must** dedupe on `envelope.eventId` (at-least-once publish).

#### 5. Adaptive apply (per-child locked transition + instructional gate)

```
POST /api/adaptive/event  OR  ABC create → applyAdaptiveEvent
  → load baseline (outside lock)
  → storage.createAdaptiveStateTransition(childId, eventId)
       ├─ advisory lock / Memory queue
       ├─ if eventId exists → return prior snapshot+audit (idempotent)
       ├─ nextSequence = latest.sequence + 1
       ├─ reduce → policies → landscape → uiContract
       └─ INSERT snapshot + audit in one transaction
  → instructional evaluate (always applied: false) then commit (only applied: true writer)
  → getAdaptiveReadModel pairs audit only when sequences match

Locked tablet (Talk)
  → GET /api/adaptive/state → uiContract + assessmentSupportLevel (baseline)
  → POST SESSION_STARTED once per child (resets session demand, settles sensory load)
  → supportLevelUi(baseline, runtime) → Talk support level (±1 at most)
```

#### 6. Source evidence (RAG, behind `ragEvidence`)

```
GET /api/behavior/recommendations
  → loadBehaviorRecommendations (BLM; unchanged)
  → flag off → respond as before (no evidence; index never searched)
  → flag on  → evidenceForRecommendations(defaultEvidenceIndex(), recommendations)
       ├─ per idea: query { interventionId, taxonomy patternIds } (ids only)
       ├─ index.search: approved tags, granted + current sources, ≤ 3 passages
       ├─ 300 ms budget; timeout/error → null (logged rag_retrieval_failed)
       └─ annotate → E1 / E2 / E3 per idea
  → respond { ...recommendations, evidence }  (or without it on any failure)
  → client parses with the route's 200 schema (keeps evidence) → Sources area on each card
```

---

### Auth, roles & access control

| Concern | Implementation |
|---------|----------------|
| **Session** | Passport local; cookie `auxel_session` (httpOnly, SameSite=lax, Secure in production) |
| **Caregiver** | Default role; owns children via `child_profiles.userId` |
| **Therapist** | Invite accept (`/dashboard/therapist/accept`); `requireTherapist` + `assertTherapistAccessToChild` (active link only). Invites: `expiresInDays` 1–30 (default 3); caregiver `DELETE` revokes invite + link. Therapist reads through `assertChildAccess` are appended to `therapist_access_log` (`server/storage/db/therapistAudit.ts`). |
| **IDOR** | `assertOwnsChild` on caregiver child-scoped routes (owner-only; therapists 403 unless a Phase-4 helper is used) |
| **Onboarding gate** | `ProtectedRoute` → `/welcome` until at least one child has a server-stamped `setup_acknowledged_at` (migration `083`, D-1; `isSetupComplete`); the same on every device, no `localStorage` flag |
| **Child mode (locked tablet)** | Fail-closed allowlist pinned to one child (`server/security/childModeGate.ts`); leaving needs the caregiver PIN |
| **Rate limits** | **Per IP** (`req.ip`, `trust proxy` 1): API 300/min, auth 10/15min. **Per email:** OTP send 3/10min. **Per signed-in user** (by IP when signed out), Redis required outside tests: PIN verify 5/min (per user, because the child and caregiver share one home network); PIN forgot and reset 10/min; ABC and review writes 30/min (`BEHAVIOR_ABC_RATE_LIMIT_PER_MINUTE`); behavior reads 120/min (`BEHAVIOR_RECOMMENDATION_RATE_LIMIT_PER_MINUTE`); AAC ingest through `/api/aac/*`. Counters are shared across processes through Redis when it is set (`server/security/rateLimitRedis.ts`). The session lookup runs before the API limit (`server/routes.ts`, audit F-10) |
| **Caregiver PIN** | Hashed per caregiver in `parental_controls`; 5 wrong tries lock it; "Forgot your PIN?" emails a one-time code (see Parental Controls, PIN & Screen Time) |
| **Operator routes** | `GET /api/behavior/rule-effectiveness` only: header `x-auxel-operator-token` = `OPERATOR_API_TOKEN`, constant-time compare; 404 without it |
| **Internal synthetics routes** | `/internal/synthetics/*`, only with `SYNTHETICS_ENABLED` and the shared secret; the captcha and rate-limit bypass also needs a synthetic account (see Synthetic Monitoring) |
| **JSON body** | 100kb default; large only on `/api/communication/voice-enroll` and `/api/communication/voice-sample` |
| **reCAPTCHA** | v3 on signup/login with v2 challenge fallback; **required in production** |

Security deep-dive: [`docs/SECURITY.md`](docs/SECURITY.md).

---

### Architectural principles

1. **`IStorage` is the only data-access boundary** — services never import Drizzle tables directly; `DatabaseStorage` and `MemoryStorage` stay behaviorally aligned (`server/storage/*`). Default CI uses MemoryStorage; Postgres parity tests are opt-in via `DATABASE_URL`. Production refuses MemoryStorage.
2. **Typed API contracts in `shared/routes.ts`** — path, method, and Zod shapes are shared by client hooks and server handlers; drift fails at compile time.
3. **Deterministic domain engines** — behavior pipeline and adaptive engine are pure TypeScript (no LLM). OpenAI is limited to assessment narrative.
4. **Board registry as ingest validator** — the same AAC pack data renders tiles and rejects forged `communication_tap` payloads.
5. **Non-blocking side effects** — adaptive/crisis evaluation after ABC/tap ingest must not fail the primary write (adaptive failures are logged; crisis eval is best-effort).
6. **Phase-gated + domain-split routes** — `server/routes.ts` orchestrates `server/routes/register*Routes.ts`; therapist + crisis remain in `server/registerPhase4Routes.ts` for independent audit.
7. **Graceful degradation** — Redis, voice, email, object store, and OpenAI are optional; APIs keep working with reduced capability. Startup diagnostics make missing companions visible. **Postgres, HTTPS `PUBLIC_APP_URL`, and captcha are not optional in production.**
8. **Clinical guardrails** — learner-journey function hypotheses are never `confirmed: true`; Diagnose is prep-only, not diagnosis.
9. **Communication always available** — adaptive contracts may shrink Learn/Play but must not remove Talk / communication access.
10. **Per-child adaptive concurrency** — allocate sequences only inside `createAdaptiveStateTransition` (txn + advisory lock / Memory queue); unique `eventId` for idempotent retries; read model pairs audit only when sequences match.
11. **Dual-path events until Phase 6** — durable writes co-commit `outbox_events`; Redis Streams are the forward bus; in-process handlers remain until stream consumers take over (cutover checklist in [`docs/EVENTS.md`](docs/EVENTS.md)).
12. **Instructional safety** — engines propose; `evaluate` then `commit` is the only apply path; crisis/SOS stay outside the gate; do not reuse `adaptive_events` as the permission log (ADR 004). Strategy registry stays `draft` until dual reviewers. The current rows break this rule: they say `approved`, with no review evidence (audit F-11). See ADR 004.
13. **AAC extraction dual-run** — `public.tablet_events` remains authoritative until soak; `aac.tablet_events` shadow must match via fail-closed dual-write; inference reorder is optional and confidence-gated; play-comm shadow uses deterministic `rankAacShadowSlots`, not ML, unless explicitly wired later. Decommission checklist: [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md).
14. **Evidence annotates, never decides** — RAG output is attached after the BLM has answered, in the route handler; `shared/behavior/**` never imports RAG; with the flag off, or on any failure, the response is exactly the BLM's (ADR 015).
15. **The locked tablet reaches only what it needs** — child mode is a fail-closed allowlist pinned to one child; data the tablet needs travels on an allowlisted route rather than widening the allowlist.
16. **A child's own report is kept as a record** — a distress tile or pain message is stored as `distress_reported`, validated against the board registry, and shown to the caregiver; whether the BLM counts it is a clinical decision.

---

### Related documentation

| Doc | Contents |
|-----|----------|
| [README.md](./README.md) | Product hub, setup, commands; points to BEHAVIORAL_LEARNING for the loop |
| [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md) | Behavioral Learning Module — events → patterns → care plan → outcomes → crisis/adaptive |
| [docs/OBSERVABILITY_BEHAVIOR.md](docs/OBSERVABILITY_BEHAVIOR.md) | Behavior/crisis/outbox metrics vs learning-effectiveness gap |
| [docs/auxel-architecture.mmd](docs/auxel-architecture.mmd) | L0–L8 Mermaid system diagram |
| [docs/EVENTS.md](docs/EVENTS.md) | Outbox + Redis Streams contracts |
| [docs/REDIS.md](docs/REDIS.md) | Redis hosting by stage: Docker (dev) → Upstash (beta) → ElastiCache (scale) |
| [docs/VOICE.md](docs/VOICE.md) / [VOICE_COQUI_STACK.md](docs/VOICE_COQUI_STACK.md) | TTS enrollment, proxy, Coqui ops |
| [docs/TESTING.md](docs/TESTING.md) | Vitest pyramid, stress, k6 |
| [docs/SECURITY.md](docs/SECURITY.md) / [OPERATIONS.md](docs/OPERATIONS.md) | Security levels, host ops |
| [docs/behavior-evidence-map.md](docs/behavior-evidence-map.md) | Pattern/intervention citations |
| [docs/samples/behavioral-learning/](docs/samples/behavioral-learning/) | Sanitized ABC / recommendations / outcomes / crisis / outbox fixtures |
| [docs/INTEGRATION.md](docs/INTEGRATION.md) | Integration smoke checklist |
| [docs/INSTRUCTIONAL_SAFETY_REGISTRY.md](docs/INSTRUCTIONAL_SAFETY_REGISTRY.md) | Draft strategy registry (dual-reviewer gate) |
| [docs/INSTRUCTIONAL_SAFETY_PILOT.md](docs/INSTRUCTIONAL_SAFETY_PILOT.md) | Pilot opt-in scope |
| [docs/INSTRUCTIONAL_SAFETY_DATA.md](docs/INSTRUCTIONAL_SAFETY_DATA.md) | Data classes; school/FERPA legal review placeholder |
| [docs/adr/004-instructional-safety-decision.md](docs/adr/004-instructional-safety-decision.md) | Engines propose; `commit` is the only apply writer |
| [docs/runbooks/instructional-pilot-halt.md](docs/runbooks/instructional-pilot-halt.md) | Pilot halt |
| [docs/runbooks/instructional-safety-critical-halt.md](docs/runbooks/instructional-safety-critical-halt.md) | Safety-critical halt |
| [docs/LEARN_AND_PLAY_PRIVACY.md](docs/LEARN_AND_PLAY_PRIVACY.md) | Learn & Play privacy notes |
| [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md) | Dual-run soak criteria before dropping `public.tablet_events` |
| [docs/AAC_CLIENT_FALLBACK.md](docs/AAC_CLIENT_FALLBACK.md) | Client cutover flags and static-registry fallback |
| [docs/adr/005-aac-inference-confidence.md](docs/adr/005-aac-inference-confidence.md) – [008](docs/adr/008-aac-schema-dual-write.md) | AAC inference confidence, reader role, schema dual-write |
| [ARCHITECTURE_NOTES.md](ARCHITECTURE_NOTES.md) | Folder-level inventory snapshot (not a second registry) |
| [docs/BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md) | Behavioral Learning module inventory |
| [docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md) | Adaptive UI module inventory |
| [docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md) | Playtime (play-comm) module inventory |
| [docs/adr/015-rag-evidence-annotation.md](docs/adr/015-rag-evidence-annotation.md) | RAG annotates, never selects |
| [docs/backlog/RAG-1-evidence-annotation.md](docs/backlog/RAG-1-evidence-annotation.md) / [RAG-2](docs/backlog/RAG-2-corpus-and-retrieval.md) | E1–E3 contract; corpus, ingestion, retrieval, and how it is connected |
| [docs/backlog/V1-3-talk-core-support-words.md](docs/backlog/V1-3-talk-core-support-words.md) | Talk support words, calm break, hard moments reported on the board |
| [docs/release/v1-execution-board.md](docs/release/v1-execution-board.md) | V1 tasks, priorities and evidence (rendered from `release/v1-execution-board.json`) |
| [docs/V1_DATA_GOVERNANCE.md](docs/V1_DATA_GOVERNANCE.md) | V1 data governance, including the setup and consent record |
| [docs/release/V1_VALIDATION_STATUS.md](docs/release/V1_VALIDATION_STATUS.md) / [v1-evidence-ledger.md](docs/release/v1-evidence-ledger.md) | V1 validation status per feature; the evidence ledger (both rendered from `release/*.json`) |
| [docs/TEST_REQUIREMENTS.md](docs/TEST_REQUIREMENTS.md) | Rules for the release gates in `release/test-gates.json` |
| [docs/behavior/RULE_EFFECTIVENESS.md](docs/behavior/RULE_EFFECTIVENESS.md) | The operator-only rule-effectiveness batch and its access rule |
| [docs/behavior/CAREGIVER_GUIDANCE.md](docs/behavior/CAREGIVER_GUIDANCE.md) / [REPORTING_AND_REVIEW.md](docs/behavior/REPORTING_AND_REVIEW.md) | The "This week" guidance, caregiver outcome reports, therapist reviews |
| [docs/adr/README.md](docs/adr/README.md) | Index of the ADRs on `main` (001–016, 019 and 020; there is no 017 or 018), including release branches and promotion (014), the heuristic support model (016) and inference-state validation (020) |
| [docs/verification/](docs/verification/) | Adaptive-state verification (AV-01 and its matrix) |
| [docs/UI_REFRESH.md](docs/UI_REFRESH.md) | The UI refresh behind the `uiRefresh` flag |
| [docs/legal/MEDICAL_NOTICE_AND_DELETION.md](docs/legal/MEDICAL_NOTICE_AND_DELETION.md) | The medical-professional notice and account deletion |
| [docs/MAIL_DELIVERABILITY.md](docs/MAIL_DELIVERABILITY.md) | Sending domain and link rules production enforces at start-up |
| [docs/backlog/PIN-1-forgot-pin-email-reset.md](docs/backlog/PIN-1-forgot-pin-email-reset.md) | "Forgot your PIN?" by email |
| [docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md](docs/backlog/V1-6-talk-tap-gap-stop-choices-spelling.md) | Talk tap gap, Stop choices, spelling |
| [docs/MAPS_SYNTHETIC_TESTING.md](docs/MAPS_SYNTHETIC_TESTING.md) | Synthetic monitoring journeys |
| [auth-service/README.md](auth-service/README.md) | The auth-service extraction (verify-only) |
| [voice-service/README.md](voice-service/README.md) | Qwen3-TTS (recommended) and Coqui XTTS (legacy) runtimes |

---

### Testing (architecture-relevant)

| Tier | Command | What it protects |
|------|---------|------------------|
| Unit + property | `npm test` | Behavior/adaptive engines, auth, schema, routes, pronunciation; `fast-check` |
| Postgres system | `DATABASE_URL=<disposable db> npm run test:system` | Real Postgres paths, including the RAG evidence query, crisis delivery, account deletion, DB TLS. Never point it at a database holding real data. |
| Boundaries | included in `npm test` | Tablet reads only the UI contract (`server/adaptiveBoundary.test.ts`); `shared/behavior/**` never imports RAG |
| Routing regression | `npm run verify:routes` | `/health` is `{ status: "ok" }` with no `checks`; `/ready` includes `checks`; `/api` never returns SPA HTML (`server/routing.test.ts`) |
| Instructional safety | `npm run check:instructional-all` | `commit` is the only writer; permission log is `instructional_decisions` (not `adaptive_events`); draft strategies; ML label denylist |
| Learn & Play production gate | included in `npm test` | UI flag (`featureFlag.test.ts`); dashboard nav + unavailable page; API `FEATURE_DISABLED` (`registerLearnAndPlayRoutes.test.ts`) |
| Play-comm safety | included in `npm test` + CI scripts | Stop never forces workflow; Quiet exact restore; banned fields (`ci-no-play-comm-banned-fields.sh`); draft IndexedDB + ContinueDraftChip; header Fast Support; aac-shadow golden parity |
| AAC service | `npm run aac-service:test` / `npm test -- aac-service` | Boards route, tablet-events idempotency, tier reorder, circuit breaker |
| Inference service | `npm run inference:test` | pytest predict/tiles, candidate validation, cache; `npm run inference:openapi:lint` |
| AAC dual-write | `npm run check:aac-dual-write-consistency` | Row-count / checksum parity public vs `aac.tablet_events` (skips when shadow schema missing) |
| Talk under overload | included in `npm test` | Engine commit log + tablet Talk tiles (`adaptiveEngine.test.ts`, `ChildTablet.functional.test.tsx`) |
| Learn & Play mocks | `npm run check:lap-mock-imports` | `mockSnapshotsForChild` not imported by app/server |
| Stress | `npm run test:stress` | Deterministic high-volume loops / concurrency |
| Load | k6 (`test/load/`) | HTTP against a running server |
| Outbox | included in `npm test` | Co-commit + claim/publish (`storage.outbox*.test.ts`, `outboxRelay.test.ts`) |
| Adaptive concurrency | included in `npm test` | Idempotent `eventId`, sequence match, Memory uniqueness, concurrent apply (`adaptiveEngine.test.ts`) |
| Behavioral closed loop | included in `npm test` | System path events → recommendations → care plan (`test/system/behavior-closed-loop.system.test.ts`) |
| Startup diagnostics | included in `npm test` | Redis/Mailgun/voice/object-store status helpers |
| Release control | `npm run check:evidence-ledger`, `check:v1-registry`, `release:manifest -- --expect release/v1.0.features.json` | Ledger, board and registry are valid against the spec and the code; the build's flag defaults match V1.0; CI re-renders `docs/release/*.md` and fails on a diff |
| Copy and readability | `npm run check:banned-copy`; `client/src/theme.readability.test.ts` (in `npm test`) | Banned wording in child and caregiver copy; no faded or small supporting text on finished screens |
| Metrics | `npm run check:metric-labels` | Every metric is registered in `docs/observability/metric-registry.json` with fixed label sets |
| Migrations | `npm run check:migration-numbers` | Numbering, and a down file for every migration from 075 on |
| Synthetic journeys | `npm run test:synthetics` (Playwright, `.github/workflows/synthetics.yml`) | The real app's main journeys on staging, with synthetic accounts only |
| Storage / adaptive parity | **opt-in** (`DATABASE_URL` required) | `storageParity.test.ts`, `adaptiveStorageParity.test.ts` use `describe.skip` without Postgres — **not** proven in default CI |

Default CI runs against **`MemoryStorage`**. Memory reads hand back the stored object itself, not a copy, so a check-then-act race that Postgres would show doesn't show on Memory (audit F-21, F-23). Concurrency tests on security paths belong on the Postgres system lane. Memory implements uniqueness checks that mirror Postgres constraints, but full Memory↔Postgres parity is only exercised when `DATABASE_URL` is set (local/CI service). Treat “parity” as an engineering goal + optional suite, not as automatic CI coverage. Full details: [`docs/TESTING.md`](docs/TESTING.md).

### Schema / migration checklist (existing DBs)

Apply SQL under `migrations/` when upgrading a long-lived Postgres (Drizzle `db:push` may not recreate historical SQL files):

| Migration | Why |
|-----------|-----|
| `031_outbox_events.sql` | Transactional outbox table |
| `032_outbox_claimed_at.sql` | Soft-claim lease for relay |
| `033_adaptive_audit_event_id_unique.sql` | Idempotent adaptive `eventId` |
| `043_instructional_decisions.sql` | Append-only instructional permission log |
| `044_instructional_support.sql` | `child_profiles.instructional_support` JSONB |
| `045_instructional_review_queue.sql` | Human review queue |
| `046_instructional_pilot_opt_in.sql` | Per-child instructional pilot flag |
| `051_inference_service_reader.sql` | Reader role for inference-service on mlplatform features |
| `052_aac_schema.sql` – `054` | Reserved `aac` schema: boards, partitioned tablet_events, catalog_version |

Without `031`, producers that co-commit outbox rows will fail against a missing table — startup diagnostics report outbox schema status when the DB is connected. Without `052`–`054`, dual-write and aac-service store paths skip or fail-closed depending on env flags.

---

## V1 readiness and known gaps

State of `main` on 2026-12-20, from the SP-4a audit ([`docs/architecture/V1_PRELIMINARY_AUDIT.md`](docs/architecture/V1_PRELIMINARY_AUDIT.md)), rechecked against `main` on 2026-12-24. Scope follows `docs/v1_intel` as amended (A-20 to A-27 merged in PR #323). Finding ids (F-n) point to the audit. A row leaves this table when its fix is on `main` with a test; it then moves to "Fixed on main since the audit" below.

### What blocks V1

| Blocker | Where it lives | What is needed | Owner |
|---------|----------------|----------------|-------|
| **No offline cold start for Talk** (A-4). Once loaded, Talk works offline (bundled catalog, 2,000-event queue). With no network at launch the web build can't load: there is no service worker or offline shell (F-3) | Client build | Choose an offline app shell or the Capacitor native shell (ADR-013, SP-12a), then prove it on a device | Owner decision, then engineering |
| **No native project** (A-4, A-5): no Capacitor dependency, no iOS project (F-17) | — | The SP-12a spike and ADR | Owner decision, then engineering |
| **NLU and Guidance Notes don't exist** (A-20, A-22) (F-16) | — | SP-6 and SP-20 | Engineering; AAC specialist and clinician review |
| **No criterion is at its required evidence level** (0 of 48), and the board shows no task done (F-18) | `release/v1-evidence-ledger.json`, `release/v1-execution-board.json` | AVAS-1 to AVAS-6, then SP-4b | Engineering |
| **`main`'s CI is red** (checked 2026-12-24 on `1793450f`). Hosted CI runs on GitHub again; the earlier billing block is gone. Two steps fail:<br>• Instructional-safety invariants (`check:instructional-all`): the old v1 pace field's name, which the check bans, is in two AV-01 test files and the AV-01 doc.<br>• V1 validation registry (`check:v1-registry`): A-20 to A-27 and the `uiRefresh` flag have no registry entry.<br>The registry failure stops the job before the unit tests, where a third failure waits (seen in local runs): the F-5 logging guard trips on the PIN reset route | `.github/workflows/ci.yml` | PR #349 (open) fixes all three | Owner (merge) |
| **Clinical approvals can't be verified.** The strategy registry rows say `approved` with no evidence (F-11), and `main` has no branch protection (F-12). The repository is public (checked 2026-12-24), so protection is available; it is not set | `shared/instructional-safety/strategyRegistry.ts`; GitHub settings | Confirm or reset the rows; turn on branch protection for `main`, or have the release gate verify approvals through the reviews API and fail closed | Owner and clinician |
| **No BLM pair is signed**, so production shows no recommendations (correct, fail-closed) (F-6) | `release/blm-signoffs.json` | BCBA sign-off | Owner and BCBA |

### Known defects and gaps

| Id | Gap | Effect | Planned fix |
|----|-----|--------|-------------|
| F-8 | The crisis sweep runs per child, sequentially, in every process | Cost grows with families × processes | One sweep holder and batched reads, after measuring |
| F-14 | Care plan items are edited only by a whole-list replace (`POST /api/care-plan/items`), no screen calls it, and the replace has no version check | Caregivers can only add items from recommendations; two devices editing at once would overwrite each other | SP-19d: edit screen and a version check |
| F-5 | Server code wrote logs with `console.*`, bypassing pino redaction | Log lines could carry personal data | Runtime logs now go through pino (`65f97ecb`); the PIN reset route still trips the guard, fixed in PR #349 (open) |
| F-1 | 69 of 92 migrations have no down migration (2026-12-24) | Rollback of those relies on backups | Fixed going forward: `check:migration-numbers` requires a down for every migration from 075 on (PR #329); the older ones stay as they are |
| F-15 | No automated accessibility scan | WCAG regressions are caught only by hand-written checks | SP-13a |
| F-19 | `ChildTablet.tsx` is 1,316 lines and hosts Talk with Learn, Play and My World | Talk's isolation (A-23, A-24) holds by discipline and tests, not by module boundary | SP-18a |
| F-20 | `server/crisisRoutes.test.ts` fails intermittently under load | Red runs that don't mean a defect | Find the socket hang-up |
| F-23 | Memory storage returns live rows | Route tests can't see check-then-act races | Concurrency tests for security paths on Postgres |

### Fixed on main since the audit (checked 2026-12-24)

| Id | Was | Fix on `main` | Test |
|----|-----|---------------|------|
| F-4 | A malformed percent-escape in a cookie made every API request from that browser fail with 500 | `MalformedCookieError` answers 400 with a fixed message that never carries the cookie's value (`server/routes/httpContext.ts`) | `server/routes/httpContext.malformedCookie.test.ts` |
| F-21 | Parallel reset-code guesses got past the 5-attempt limit | Each attempt is claimed atomically before comparing (`claimPasswordResetOtpAttempt`, `79826feb`) | `server/storage/passwordResetRaces.test.ts`, `test/system/password-reset-races.system.test.ts` |
| F-22 | Two parallel requests with one reset token could both succeed | The token is consumed atomically as the claim (`consumePasswordResetToken`) | Same tests |
| F-7 | A losing duplicate crisis insert threw and skipped the child's other triggers for one sweep | The duplicate is skipped and the other triggers are still recorded (PR #327) | `server/crisisEngine.duplicateInsert.test.ts`, `test/system/crisis-trigger-race.system.test.ts` |
| F-13 | The RAG query filtered tags in `HAVING`, so its indexes couldn't narrow the search | Narrowed in `WHERE` by a tag semi-join (PR #330); measured 435 → 55 ms at 200k chunks | `test/system/rag-evidence-index.system.test.ts` |
| F-24 | The Drizzle schema lacked constraints that migrations define, so a `db:push` database didn't enforce them | Migration `090` restores 55 constraints (PR #333); the Drizzle schema declares them (D5, PR #335) | `shared/schemaConstraintParity.test.ts`, `test/system/restored-constraints.system.test.ts` |

### Verified strengths (keep them)

- **Talk:** speech is dispatched apart from logging and never waits on the server (`ChildTablet.tsx:511-560`). `communicationAlwaysAvailable` is `z.literal(true)`.
- **Family isolation:** `assertChildAccess` covers child-scoped reads (28 call sites; 1.7a merged).
- **Account deletion:** one transaction, with retry sweeps for stored objects and voice. A system test fails when a new `child_id` table is left out.
- **Signed BLM pairs only in production,** fail-closed (`server/behavior/signedPairs.ts:69-92`).
- **Crisis alerts:** each retry and reminder is claimed before sending, so none is sent twice.
- **Sessions:** a password change ends the other sessions.
