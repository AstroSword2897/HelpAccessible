# AuXel – Architecture & Spectrum-Wide Display

This document describes the intended application architecture and how the app is designed to support **people all over the autism spectrum**—different support levels, sensory needs, and communication abilities.

## Current Implementation Mapping

| Architecture component | Current implementation |
|------------------------|------------------------|
| **AAC Communication Boards** | Child Tablet → **Talk** tab → frequency-grouped dropdown (Daily Activities, Feelings, Conversational, Pain Scale, ICU, Mental Health, Simple, Alphabet/Spell). Each board shows the **PDF/PNG visual** with transparent hotspot overlays; tapping a cell speaks it (TTS) and logs a `communication_tap` enriched with `boardId`/`tileId`/`text`/`kind`, validated server-side via `shared/communicationBoards/`. |
| **Crisis — Child Safety Signal** | Mental Health board safety tiles → `POST /api/crisis/child-signal` → `child_safety_signal` crisis event + caregiver alert (tile kind resolved server-side from the registry, not the client). |
| **Task/Activity Interface** | Child Tablet → **Learn** (prompts) and **Play** (games); driven by skill assessment complexity and domain focus. |
| **Token/Reward Visualization** | Not yet implemented; planned for Reward UI and Reward Module. |
| **Manual Routine Builder** | Not yet implemented; planned for Routine UI and Task Module. |
| **Communication Module** | Session logs + `tablet_events` for communication events; API and storage for child profile, prompts, and per-child board-pack settings (`enabledBoardIds`, `activeBoardId`). |
| **Behavior Tracking Module** | Session logs (prompt responses, game rounds); skill assessment and profile drive Learn/Play. |
| **Reward System Module** | Planned; no DB tables yet. |
| **Analytics Module** | Basic: session logs aggregated for dashboard; charts and logs views. |
| **Data Layer** | PostgreSQL (or in-memory fallback); tables include `child_profiles`, `session_logs`, `tablet_events`, `behavior_events`, `crisis_events`, `prompts`, `skill_assessments`. |
| **Dashboard – Charts & Logs** | Overview (charts), Logs (activity), Configuration (profile + assessment). |

> **Note:** The diagram above is the original, simplified product sketch. The **as-built** system is layered L0–L8 and documented in [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd). The **Component Registry** below is the authoritative, module-by-module breakdown.

---

## Component Registry

Every module and component in the codebase, described with a uniform contract:
**Purpose · Inputs · Outputs · Owns · Does not own · Dependencies · Files**.
Layer labels (L1–L7) follow [`docs/auxel-architecture.mmd`](docs/auxel-architecture.mmd). The example that seeded this template ("Behavior Intelligence Engine") appears in full under [L4 · Behavior Intelligence Domain](#l4--behavior-intelligence-domain).

---

### L1 · Client Tier — Child Experience

#### Component: Child Tablet
- **Purpose:** Full-screen child-facing AAC interface with Talk (communication board packs rendered as native phrase tiles), Learn (lesson prompts), and Play (recognition game) modes; the primary producer of the tablet/session event stream.
- **Inputs:** Active `childId`, child profile (theme, complexity, board settings incl. `enabledBoardIds`/`activeBoardId`, voice enrollment), latest skill assessment, lesson prompts, the AAC board registry, and the adaptive UI contract.
- **Outputs:** Rendered tablet UI; `session_logs` (legacy) and `tablet_events` (structured, offline-queued; `communication_tap` enriched with `boardId`/`tileId`/`text`/`kind`); adaptive events; child safety signals (`POST /api/crisis/child-signal`); TTS playback (server voice when configured, else browser, with browser fallback).
- **Owns:** Mode state machine, active-board state, lesson/game round logic, the `emitAdaptiveEvent`/`createLog`/`speakPhrase` helpers, and the file-local `TabButton` sub-component.
- **Does not own:** Board tile data (registry), tile rendering (child board components), pattern analysis, adaptive policy evaluation, crisis firing, profile persistence, TTS synthesis backend.
- **Dependencies:** `use-tablet-events`, `use-session-logs`, `use-child-profile`, `use-prompts`, `use-skill-assessment`, `use-adaptive-state`, `use-active-child`, `use-child-safety-signal`, `voiceTts.ts`, `@shared/communicationBoard`, `@shared/communicationBoards`, child board components.
- **Files:** `client/src/pages/child/ChildTablet.tsx`

#### Component: Communication Intent Model (Learn/Play)
- **Purpose:** Data model, presets, and pure helpers for the four communication intents (need/distress/refusal/help) — icon presets, card copy, label/phrase resolution, assessment-aware ordering, and enabled/active board normalization. Used by the Play recognition game and caregiver Configuration (not a child-facing talk board).
- **Inputs:** `AssessmentDomainScores`, `CommunicationBoardSettings`, raw board config.
- **Outputs:** `COMMUNICATION_INTENTS`, `INTENT_TITLES`, icon/label/phrase resolvers, `orderIntentsForAssessment`, `aslUrlForIntent`, enabled/active board-id normalizers.
- **Owns:** Intent copy/icon resolution, grid-ordering heuristic (lower domain score surfaces first), board enable/active normalization.
- **Does not own:** Board catalog/tiles (see AAC Board Registry), icon rendering (client `communicationIcons.tsx`), TTS invocation, persistence.
- **Dependencies:** `shared/schema.ts` (types only).
- **Files:** `shared/communicationBoard.ts`, `client/src/lib/communicationIcons.tsx`

#### Component: AAC Board Registry
- **Purpose:** Shared source of truth for the communication board packs so the client render and the server ingest agree on exactly the same tiles — board catalog, frequency tiers, phrase data, per-tile metadata, and the server-side tap validator. Boards ship as PDF/PNG visuals under `client/public/boards/` with normalized hotspot overlays.
- **Inputs:** Board/tile identifiers, page index, `communication_tap` payloads, enabled-board settings.
- **Outputs:** `getAacBoard`/`getAacHotspot`, `boardsByFrequencyTier`, `communicationTapPayloadSchema`, `childSafetySignalBodySchema`, `validateTabletEventPayload`.
- **Owns:** Board membership, frequency-tier grouping (Most of the time / Sometimes / Once in a while), per-tile label/speak/kind, tile → `kind`/`routeTo` mapping, and ingest validation rules.
- **Does not own:** Rendering (child board components), crisis firing (crisis engine), event persistence.
- **Dependencies:** `zod`, `shared/schema.ts` (types only).
- **Files:** `shared/communicationBoards/{types,catalog,phrases,gridHotspots,registry,validateTabletEvent,index}.ts`, `client/public/boards/*.png`
- **Legal/attribution:** Board PNGs are derived from third-party (Lingraphica) printable boards and retain their branding — suitable for local/beta use. Public release requires permission or replacement with open symbol sets (ARASAAC, Mulberry, OpenMoji).

#### Component: Child Board UI
- **Purpose:** Tablet-side rendering of the communication boards — the frequency-grouped board dropdown, the PDF/PNG board with content-box-aligned hotspot overlays, optional native tile fallback, the spell/compose message bar, and the pain-scale composer.
- **Inputs:** Active board, enabled boards, board tiles/images, tap handlers.
- **Outputs:** Rendered board surface; tile-tap callbacks (speak phrase + emit enriched `communication_tap`; safety tiles → crisis signal).
- **Owns:** Board-selection UI, image hotspot hit targets, compose-bar state, pain-scale selection state.
- **Does not own:** Board data/tiles (registry), event ingest, crisis logic (delegated to `use-child-safety-signal`).
- **Dependencies:** `@shared/communicationBoards`, `use-child-safety-signal`, hosted by `ChildTablet`.
- **Files:** `client/src/components/child/{BoardPicker,BoardImageRenderer,BoardTileGrid,MessageBar,PainScaleComposer}.tsx`

---

### L1 · Client Tier — Caregiver Dashboard

#### Component: Dashboard Shell
- **Purpose:** The caregiver dashboard layout frame (desktop sidebar + responsive mobile menu, "Launch Tablet" CTA, DEV-only Test Inbox link).
- **Inputs:** `children` prop (page body); auth/DEV flags for conditional nav.
- **Outputs:** Navigation chrome wrapping every `/dashboard/*` page.
- **Owns:** Nav link set, sidebar/mobile menu behavior.
- **Does not own:** Page content, auth guarding (delegated to `ProtectedRoute`).
- **Dependencies:** Wouter routing, `AppLogo`.
- **Files:** `client/src/components/layout/DashboardLayout.tsx`

#### Component: Overview Page
- **Purpose:** Dashboard landing — KPI cards, 7-day bar chart, top-requests pie, getting-started checklist, learner-journey next steps, weekly action plan, and behavior recommendations with "Add to care plan"/"Done"/"Do this" actions.
- **Inputs:** Active child session logs, assessment, behavior recommendations, learner journey, outcomes, adaptive state.
- **Outputs:** Rendered dashboard; care-plan apply + intervention-complete + SOS mutations; crisis banner.
- **Owns:** SOS note state, derived chart/pie/action data, `whyText`.
- **Does not own:** Recommendation ranking, crisis detection, chart source data.
- **Dependencies:** `use-session-logs`, `use-child-profile`, `use-adaptive-state`, `use-skill-assessment`, `use-behavior-recommendations`, `use-learner-journey`, `use-behavior-phase3`, `use-crisis-events`, `CrisisBanner`, Recharts.
- **Files:** `client/src/pages/dashboard/Overview.tsx`

#### Component: ABC Log Page
- **Purpose:** Antecedent–Behavior–Consequence quick-log form; shows recent entries, detected patterns, and recommended interventions.
- **Inputs:** Active `childId`; form fields (A/B/C, severity, context tags, notes).
- **Outputs:** `behavior_events` writes; pattern + recommendation views; query invalidation.
- **Owns:** ABC form state, `QUICK_TAGS`.
- **Does not own:** Pattern detection, recommendation ranking.
- **Dependencies:** `use-behavior-events`, `use-behavior-patterns`, `use-behavior-recommendations`, `use-active-child`.
- **Files:** `client/src/pages/dashboard/AbcLog.tsx`

#### Component: Configuration Page
- **Purpose:** Child-profile editor — theme, complexity, interface type, sensory prefs, per-intent AAC board customization, voice consent/enrollment, and inline assessment editing with adaptive-engine preview.
- **Inputs:** Active child profile, latest assessment, adaptive state.
- **Outputs:** Profile updates, voice sample upload/delete, assessment submission.
- **Owns:** Form state, `MediaRecorder` refs, voice recording handlers.
- **Does not own:** Adaptive computation, TTS backend, assessment scoring.
- **Dependencies:** `use-child-profile`, `use-adaptive-state`, `use-voice-sample-upload/delete`, `use-skill-assessment`, `@shared/communicationBoard`.
- **Files:** `client/src/pages/dashboard/Configuration.tsx`

#### Component: Adaptive Explainability Page
- **Purpose:** Transparency view into the adaptive engine — current landscape, cognitive load, UI contract, deterministic policy trace, and recent event history.
- **Inputs:** Active `childId`.
- **Outputs:** Read-only metric cards, contract grid, policy trace, event history list.
- **Owns:** Local `MetricCard`/`InfoRow` sub-components.
- **Does not own:** Adaptive state derivation (read-only).
- **Dependencies:** `use-adaptive-state` (state + history), `use-active-child`.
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
- **Purpose:** Privacy-safe TTS telemetry dashboard — enrollment status, request/success/fallback counts, latency p50/p95, provider split, event table. No raw audio/text exposed.
- **Inputs:** Active `childId`, page offset.
- **Outputs:** KPI cards, event table, system-health panel.
- **Owns:** Page/pagination state (PAGE_SIZE 25).
- **Does not own:** Telemetry collection, TTS synthesis.
- **Dependencies:** `use-voice-analytics`, `use-active-child`.
- **Files:** `client/src/pages/dashboard/VoiceAnalytics.tsx`

#### Component: Account Page
- **Purpose:** Account management — display name, password change, add child profiles, invite therapist by email, sign out.
- **Inputs:** `user`, `children`, active `childId`.
- **Outputs:** Profile/password/children mutations, therapist invite creation.
- **Owns:** Section form state.
- **Does not own:** Auth session logic, therapist link lifecycle.
- **Dependencies:** `use-auth`, `use-active-child`, direct `fetch` to auth/children/therapist endpoints.
- **Files:** `client/src/pages/dashboard/Account.tsx`

#### Component: Test Inbox Page (dev-only)
- **Purpose:** DEV viewer for Mailgun-stored test emails (body, metadata, raw MIME).
- **Inputs:** Message list (limit 25), selected message id.
- **Outputs:** Two-pane message viewer.
- **Owns:** Selection state, body/raw derivations.
- **Does not own:** Mail sync, provider integration.
- **Dependencies:** `use-email-inbox`.
- **Files:** `client/src/pages/dashboard/TestInbox.tsx`

#### Component: Therapist Dashboard Page
- **Purpose:** Read-only therapist view — adherence %, active patterns, care plan for a linked child; JSON clinical-packet export.
- **Inputs:** Linked children, selected child id.
- **Outputs:** Summary cards, blob export download.
- **Owns:** Selection state, export handler.
- **Does not own:** Access-control enforcement (server-side), summary computation.
- **Dependencies:** `use-auth`, direct `fetch` to `/api/therapist/children/:id/summary` + export.
- **Files:** `client/src/pages/dashboard/TherapistDashboard.tsx`

#### Component: Therapist Accept Page
- **Purpose:** Invite-acceptance flow — validates a 48-char token and creates a therapist account.
- **Inputs:** `?token=` query param, account fields.
- **Outputs:** Therapist account creation, redirect to therapist dashboard.
- **Owns:** Form state, token guard.
- **Does not own:** Invite issuance/validation logic (server).
- **Dependencies:** `AuthShell`, direct `fetch` to `/api/therapist/invites/accept`.
- **Files:** `client/src/pages/dashboard/TherapistAccept.tsx`

#### Component: Crisis Banner
- **Purpose:** Renders the topmost open crisis event as a color-coded alert with Acknowledge / Resolve / Escalate actions; renders nothing when no open events.
- **Inputs:** `childId` prop.
- **Outputs:** Alert UI, crisis-transition mutations.
- **Owns:** Confirm-flow sub-UI state.
- **Does not own:** Crisis detection, delivery, event storage.
- **Dependencies:** `use-crisis-events` (polling + transitions), `@shared/behavior/crisisDeliveryCopy`.
- **Files:** `client/src/components/CrisisBanner.tsx`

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

#### Component: Client Lib (fetch, query, utils, TTS)
- **Purpose:** Cross-cutting client utilities — typed fetch with 401 policy, singleton QueryClient, class-name helper, reCAPTCHA v3 loader, and the tablet TTS orchestrator.
- **Inputs:** Requests, class values, TTS text + mode.
- **Outputs:** `apiFetch`/`ApiError`, `queryClient`/`apiRequest`/`getQueryFn`, `cn`, `getRecaptchaToken`, `speakCommunicationPhrase`.
- **Owns:** 401 redirect/throw policy, query defaults (`staleTime: Infinity`), server/browser TTS routing + fallback + telemetry.
- **Does not own:** TTS synthesis (proxied to voice service), API contracts (`@shared/routes`).
- **Dependencies:** `@shared/routes`, TanStack Query, Web Speech API, `grecaptcha`.
- **Files:** `client/src/lib/apiFetch.ts`, `queryClient.ts`, `utils.ts`, `recaptcha.ts`, `voiceTts.ts`

#### Component: Client Data-Access Hooks
- **Purpose:** TanStack Query hooks that bind React UI to the typed API — reads, mutations, query-key invalidation, polling, and offline queueing.
- **Inputs:** `childId`, request params, mutation payloads.
- **Outputs:** Query/mutation results keyed per resource (see table below).
- **Owns:** Query keys, cache invalidation, optimistic updates (profile), 60s crisis polling, 2s tablet-event flush queue, active-child localStorage tracking.
- **Does not own:** Server business logic, API contract definitions.
- **Dependencies:** `@shared/routes`, `apiFetch`/`queryClient`, `localStorage`.
- **Files:** `client/src/hooks/use-active-child.ts`, `use-adaptive-state.ts`, `use-auth.ts`, `use-behavior-events.ts`, `use-behavior-patterns.ts`, `use-behavior-phase3.ts`, `use-behavior-recommendations.ts`, `use-child-profile.ts`, `use-child-safety-signal.ts`, `use-crisis-events.ts`, `use-email-inbox.ts`, `use-learner-journey.ts`, `use-mobile.tsx`, `use-prompts.ts`, `use-session-logs.ts`, `use-skill-assessment.ts`, `use-tablet-events.ts`, `use-tablet-events-list.ts`, `use-toast.ts`, `use-tts.ts`, `use-voice-analytics.ts`, `use-voice-sample-delete.ts`, `use-voice-sample-upload.ts`

---

### L2 · API Gateway — Express

#### Component: Route Registrar (Core API)
- **Purpose:** Registers all core HTTP handlers — auth, children, session logs, tablet/behavior events, patterns, recommendations, care plan, prompts, assessment, voice, adaptive, email/webhooks — with auth + ownership checks.
- **Inputs:** HTTP requests (validated via `@shared/routes` Zod contracts).
- **Outputs:** JSON responses; side effects into storage, adaptive engine, and crisis evaluation on ingest.
- **Owns:** Request routing, `requireAuth`/`resolveRequestedChildId`/`assertOwnsChild` wiring, `communication_tap` payload validation against the board-pack registry on tablet-event ingest, `/health`, `/api` JSON-404 fallback, dev-only inbox nav gating.
- **Does not own:** Business computation (delegated to services), contract definitions, board-pack data (registry).
- **Dependencies:** `@shared/routes`, `@shared/communicationBoards` (ingest validation), `storage`, `auth`, `security/*`, `adaptiveEngine`, `behaviorPhase3`, `crisisEngine`, `registerPhase4Routes`, mail modules.
- **Files:** `server/routes.ts`, `server/registerPhase4Routes.ts` (Phase 4: therapist + crisis routes, incl. `POST /api/crisis/child-signal`)

#### Component: Server Bootstrap
- **Purpose:** Constructs the Express app + HTTP server, wires JSON body capture + request logging, registers routes/static/Vite, and starts crons (6-hour crisis sweep, failed-email retry).
- **Inputs:** Env config, `NODE_ENV`, `PORT`.
- **Outputs:** Running HTTP server; startup diagnostics; scheduled crons.
- **Owns:** Middleware order, cron scheduling guard (`__auxelCronsStarted`).
- **Does not own:** Route handlers, storage.
- **Dependencies:** `routes`, `static`/`vite`, `sessionStore`, `storage`, `registerPhase4Routes` (`runCrisisSweep`), `crisisAlerts`, `startupDiagnostics`.
- **Files:** `server/index.ts`, `server/log.ts`, `server/startupDiagnostics.ts`

#### Component: Static / Vite Serving
- **Purpose:** Serves the built SPA in production and the Vite dev middleware (HMR) in development.
- **Inputs:** Express app, HTTP server.
- **Outputs:** Static asset + SPA fallback handling.
- **Owns:** SPA fallback registration (after `/api` + `/health`).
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
- **Files:** `server/behaviorPhase3.ts`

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
- **Purpose:** Loads/persists adaptive snapshots and applies events by replaying through the shared adaptive reducer/policy/landscape/uiContract chain.
- **Inputs:** `storage`, `childId`, `AdaptiveEventEnvelope`.
- **Outputs:** `getAdaptiveReadModel`, `applyAdaptiveEvent` (state + UI contract + audit).
- **Owns:** Snapshot load/save + sequence orchestration.
- **Does not own:** Reducer/policy/landscape logic (`shared/adaptive`).
- **Dependencies:** `storage`, `shared/adaptive/*`.
- **Files:** `server/adaptiveEngine.ts`

#### Component: Crisis Engine
- **Purpose:** Evaluates crisis triggers (pattern threshold, recommendation neglect, caregiver SOS, **child safety signal**), applies suppression cooldowns, and persists fired crisis events.
- **Inputs:** `storage`, `childId`, evaluation source, signal snapshots (incl. child safety-tile taps).
- **Outputs:** `evaluateCrisisTriggers`, `persistNewCrisisTriggers`, `runCrisisEvaluationForChild`, `SUPPRESSION_AFTER_RESOLUTION`.
- **Owns:** Trigger firing rules (incl. `child_safety_signal` with its own suppression window), post-resolution suppression windows.
- **Does not own:** Alert delivery (`crisisAlerts`), copy (`shared/behavior/crisisCopy`), route wiring.
- **Dependencies:** `storage`, `phase4StorageCore`, `shared/behavior/crisisCopy`, `shared/schema`.
- **Files:** `server/crisisEngine.ts`

#### Component: Crisis Alert Delivery
- **Purpose:** Delivers crisis alerts by email with retry/backoff and tracks per-recipient delivery status; retries failed emails on cron.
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

#### Component: Therapist Auth
- **Purpose:** Generates and verifies hashed therapist invite tokens.
- **Inputs:** Raw/stored token.
- **Outputs:** `generateInviteToken`, `verifyInviteToken`.
- **Owns:** Invite token hashing.
- **Does not own:** Invite persistence, link lifecycle.
- **Dependencies:** `crypto`.
- **Files:** `server/therapistAuth.ts`

#### Component: Voice TTS Proxy & Telemetry
- **Purpose:** Proxies TTS synthesis (buffered + streaming) to the external Coqui XTTS service, manages enrolled voice samples, and records privacy-safe voice telemetry.
- **Inputs:** TTS request bodies, voice sample buffers, telemetry events.
- **Outputs:** `proxyVoiceSynthesis(Stream)`, `storeVoiceSample`/`getVoiceSample`/`deleteVoiceSample`, telemetry recorders + serializers.
- **Owns:** Proxy request framing, sample storage, telemetry consent gating (`canCollectChildVoiceTelemetry`).
- **Does not own:** Actual synthesis (voice-service), UI.
- **Dependencies:** `VOICE_TTS_SERVICE_URL`, `objectStore`, `storage`, `shared/schema`.
- **Files:** `server/voiceTtsProxy.ts`, `server/voiceSamples.ts`, `server/voiceTelemetry.ts`

#### Component: Auth & Session Services
- **Purpose:** Password hashing + reCAPTCHA verification, and the runtime session store (Redis-backed when `REDIS_URL` set, else DB/hashed-token).
- **Inputs:** Passwords, recaptcha tokens, session snapshots.
- **Outputs:** `hashPassword`/`verifyPassword`, `verifyRecaptchaV2/V3`, `getRuntimeSessionStore`.
- **Owns:** scrypt hashing (legacy path), session lifecycle abstraction.
- **Does not own:** Route wiring; note `security/password.ts` (argon2id) is the intended replacement, not yet swapped in.
- **Dependencies:** `crypto`, Redis (optional), `db`.
- **Files:** `server/auth.ts`, `server/sessionStore.ts`, `server/security/password.ts`

#### Component: Security Middleware
- **Purpose:** Auth/ownership middleware, rate limiting (global + auth + OTP), and token/OTP hashing utilities.
- **Inputs:** Requests, tokens, email addresses.
- **Outputs:** `requireAuth`/`assertOwnsChild`, `apiRateLimit`/`authRateLimit`/`rateLimit`, `checkOtpSendRateLimit`, `generateToken`/`hashToken`/`generatePasswordResetOtp`.
- **Owns:** Rate-limit windows (300/min API, 10/15min auth, 3/10min OTP), IDOR ownership assertion, token hashing.
- **Does not own:** Business logic, session storage.
- **Dependencies:** Express, `crypto`.
- **Files:** `server/security/authMiddleware.ts`, `rateLimit.ts`, `otpSendRateLimit.ts`, `token.ts`, `password.ts`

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

#### Component: Temporary Emergency Account (deprecated)
- **Purpose:** Non-production seed account for local access; **marked `TODO(REMOVE)`** and guarded by `NODE_ENV !== "production"`.
- **Inputs:** Env guard.
- **Outputs:** `ensureTemporaryEmergencyAccount`, `TEMPORARY_EMERGENCY_ACCOUNT`.
- **Owns:** Nothing durable; dev convenience only.
- **Does not own:** Production auth.
- **Dependencies:** `storage`, `auth`.
- **Files:** `server/temporaryEmergencyAccount.ts`

#### Component: Not-yet-wired Infrastructure
- **Purpose:** Implemented but currently bypassed helpers — prompt cache and session-log write-behind batcher.
- **Inputs:** Prompt loader / session-log inserts.
- **Outputs:** `getCachedPrompts`/`invalidatePromptCache`; `startLogBatcher`/`enqueueLog`/`drainLogs`.
- **Owns:** Cache/queue mechanics.
- **Does not own:** Live request path (prompts + logs currently go straight to storage).
- **Dependencies:** `storage`, `shared/schema`.
- **Files:** `server/cache/promptCache.ts`, `server/queue/logBatcher.ts` (also: empty `server/ADR/`)

---

### L4 · Behavior Intelligence Domain

This is the domain the seed template ("Behavior Intelligence Engine") describes. In this codebase the engine is decomposed into focused, deterministic (no-LLM) modules under `shared/behavior/`.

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
- **Files:** `shared/behavior/outcomes.ts`, `engine/outcomeCalibration.ts`, `engine/scorePatterns.ts`, `analytics/analytics.ts`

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
- **Outputs:** Phase 3/4 schemas + version constants; `crisisEventTitle`/`Description`, `crisisDeliveryStatusLine`, `crisisSosToastCopy`.
- **Owns:** Behavior/crisis wire shapes and copy strings.
- **Does not own:** Business logic, delivery, detection.
- **Dependencies:** `zod`, `shared/schema`, `interventionCatalog`.
- **Files:** `shared/behavior/phase3Schemas.ts`, `phase4Schemas.ts`, `crisisCopy.ts`, `crisisDeliveryCopy.ts`

---

### L4 · Adaptive Domain (parallel track — not the recommendation audit)

#### Component: Adaptive Engine (Event-Sourced UI Adaptation)
- **Purpose:** Deterministically maps a child's event stream into a UI contract that shapes the tablet — landscape, density, sensory intensity, allowed actions — via a reducer → policy → landscape → contract chain. **Not** reinforcement learning; **not** the behavior recommendation audit trail.
- **Inputs:** Baseline (from profile), adaptive event envelopes (13 types), compiled policy engine.
- **Outputs:** `AdaptiveStateVector`, `AdaptivePolicyEvaluation`, landscape id, `DerivedUiContract`, snapshots + audit entries.
- **Owns:** State delta mutations, 8 policy rules, 5 landscapes with safety overrides, UI contract derivation, deterministic replay, LLM advisory-only guard.
- **Does not own:** Behavior patterns/recommendations, crisis decisions, persistence backend (server adapter owns that).
- **Dependencies:** `constants`, `model`, `guards`, `zod` (self-contained domain).
- **Files:** `shared/adaptive/reducer.ts`, `policies.ts`, `landscapes.ts`, `uiContract.ts`, `model.ts`, `events.ts`, `constants.ts`, `snapshots.ts`, `guards.ts`, `replay.ts`, `llm.ts`

---

### L5–L6 · Shared Contracts & Data

#### Component: API Contract Layer
- **Purpose:** The single typed source of truth for every endpoint — method, path, Zod input/query/response — shared by client and server.
- **Inputs:** Zod schemas from `schema` + domain modules.
- **Outputs:** `api` + `authApi` objects, inline voice/adaptive/email schemas, `buildUrl`, derived TS types.
- **Owns:** Path strings, HTTP methods, request/response shapes.
- **Does not own:** Handlers, DB queries, business logic.
- **Dependencies:** `schema`, `adaptive/*`, `behaviorPatterns`, `behavior/recommendations`, `behavior/phase3Schemas`, `behavior/journey/types`.
- **Files:** `shared/routes.ts`

#### Component: Database Schema (Drizzle + Zod)
- **Purpose:** Defines all ~34 PostgreSQL tables, their constraints/indexes, insert schemas, enums, and inferred types.
- **Inputs:** None (declarations).
- **Outputs:** Drizzle tables (users, sessions, child_profiles, session_logs, prompts, skill_assessments, tablet_events, behavior_events, care_plan_items, intervention_completions, outcome_snapshots, therapist_invites/links, crisis_* tables, adaptive snapshots/audit, mail_*/email_* tables, skill_targets, skill_session_logs, learner_profile, …); insert schemas; enum schemas; domain types.
- **Owns:** The entire relational schema and derived types, incl. the `child_safety_signal` crisis trigger type and the `communicationBoard` settings shape (`enabledBoardIds`, `activeBoardId`).
- **Does not own:** Business logic, routing.
- **Dependencies:** `drizzle-orm`, `drizzle-zod`, `zod`, `adaptive/snapshots`.
- **Files:** `shared/schema.ts`, `drizzle.config.ts`, `migrations/*.sql`

#### Component: Storage Abstraction
- **Purpose:** The `IStorage` interface with `DatabaseStorage` (Postgres/Drizzle) and `MemoryStorage` (in-memory, dev/CI) implementations at parity — the sole data-access boundary for services.
- **Inputs:** Domain entities and query params.
- **Outputs:** `IStorage`, `DatabaseStorage`, `MemoryStorage`, `createStorage`, `resetStorageForTests`.
- **Owns:** All CRUD + list/window queries, idempotent event ingest, care-plan replace/append.
- **Does not own:** Business computation, HTTP, schema definitions.
- **Dependencies:** `db`, `shared/schema`, `phase4StorageCore`.
- **Files:** `server/storage.ts`, `server/db.ts`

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

#### Component: Voice Service (Coqui XTTS microservice)
- **Purpose:** External Python microservice performing neural TTS synthesis (buffered + streaming), consumed via `VOICE_TTS_SERVICE_URL`.
- **Inputs:** TTS text + prosody params (via the server proxy).
- **Outputs:** WAV / streamed audio frames.
- **Owns:** Speech synthesis.
- **Does not own:** App data, auth, telemetry storage.
- **Dependencies:** Coqui XTTS v2, Python runtime.
- **Files:** `voice-service/main.py`, `voice-service/requirements.txt`, `voice-service/README.md`

#### Component: Build, Scripts & Test Harness
- **Purpose:** Production bundler, operator scripts, and the Vitest test pyramid (unit → property → functional → stress → k6 load).
- **Inputs:** Source tree, env, session cookies (load tests).
- **Outputs:** `dist/` bundle; behavior-outcome dashboard; test results.
- **Owns:** Build config, stress/load configs, MSW setup.
- **Does not own:** Runtime app behavior.
- **Dependencies:** esbuild/Vite, Vitest, MSW, k6.
- **Files:** `script/build.ts`, `scripts/behavior-outcome-dashboard.ts`, `test/*`, `vite.config.ts`, `vitest.config.ts`, `vitest.stress.config.ts`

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
1. **Why:** Give the child a full-screen AAC surface (Talk board packs / Learn / Play) and emit every interaction as an event.
2. **Called by:** Router at `/child` (behind `ProtectedRoute`).
3. **Calls:** `use-tablet-events`, `use-session-logs`, `use-child-profile`, `use-prompts`, `use-skill-assessment`, `use-adaptive-state`, `use-child-safety-signal`, `voiceTts.ts`, `@shared/communicationBoard`, `@shared/communicationBoards`, child board components.
4. **Owns:** The child-facing interaction UI, active-board state, and its mode/lesson/game state machine.
5. **Fails:** Tablet-event flush failures are queued in `localStorage` and retried; server TTS failure falls back to browser speech; a missing adaptive contract renders safe defaults (communication always available).

#### Communication Intent Model (Learn/Play) — `shared/communicationBoard.ts`, `client/src/lib/communicationIcons.tsx`
1. **Why:** Provide one deterministic definition of the four communication intents, copy, icons, assessment-aware ordering, and enabled/active board normalization (used by Play + Configuration).
2. **Called by:** Child Tablet (Play), Configuration page.
3. **Calls:** `shared/schema.ts` (types); Lucide (icons).
4. **Owns:** Intent copy/icon resolution + ordering + board enable/active normalization.
5. **Fails:** Pure functions; malformed board config is normalized to safe defaults rather than throwing.

#### AAC Board Registry — `shared/communicationBoards/*`, `client/public/boards/*.png`
1. **Why:** Be the single source of truth for the communication board packs so the client renders and the server accepts exactly the same tiles.
2. **Called by:** Child Tablet + child board components (render), `server/routes.ts` (ingest validation), `registerPhase4Routes.ts` (safety-tile resolution).
3. **Calls:** `zod`, `shared/schema.ts` (types).
4. **Owns:** Board catalog, frequency tiers, phrase data, PDF/PNG page paths, per-tile label/speak/kind, tile→kind/route mapping, and `communication_tap` validation.
5. **Fails:** An unknown board/tile or a tile whose `text`/`kind` disagrees with the registry is rejected at ingest (400) — mismatched or spoofed taps never persist.

#### Child Board UI — `client/src/components/child/{BoardPicker,BoardImageRenderer,BoardTileGrid,MessageBar,PainScaleComposer}.tsx`
1. **Why:** Render the communication boards on the tablet as PDF/PNG visuals with aligned hotspot overlays (plus tile-grid fallback, spell/compose bar, pain-scale composer).
2. **Called by:** Child Tablet.
3. **Calls:** `@shared/communicationBoards`, `use-child-safety-signal`.
4. **Owns:** Board-selection UI, image hotspot hit targets, compose/pain-scale state.
5. **Fails:** Missing image falls back to native tiles; a safety-signal POST failure is toasted without blocking communication.

#### Caregiver Dashboard Pages — `client/src/pages/dashboard/*`
1. **Why:** Give caregivers the "what happened / what to do next" surfaces (Overview, ABC Log, Configuration, Adaptive Explainability, Diagnose, Logs, Visit Packet, Voice Analytics, Account, Test Inbox, Therapist).
2. **Called by:** Router under `/dashboard/*` (behind `ProtectedRoute` + `DashboardLayout`).
3. **Calls:** Their respective data hooks (`use-behavior-*`, `use-session-logs`, `use-child-profile`, `use-crisis-events`, `use-voice-analytics`, `use-learner-journey`, `use-adaptive-state`) and `CrisisBanner`.
4. **Owns:** Presentation + local form/UI state only (no business rules).
5. **Fails:** Query errors surface as empty/error states; write mutations toast on failure and leave server state unchanged.

#### Auth / Onboarding / Marketing Pages — `client/src/pages/{Home,Login,Signup,ForgotPassword,ResetPassword,Onboarding,not-found}.tsx`, `assessment/SkillAssessment.tsx`
1. **Why:** Account entry, guided setup, and the skill assessment that drives complexity/ordering.
2. **Called by:** Router (public: auth/marketing; protected: onboarding, assessment).
3. **Calls:** `use-auth`, `recaptcha.ts`/`RecaptchaV2`, `AuthShell`, `authApi`, `use-skill-assessment`.
4. **Owns:** Their own form/step-machine state and the onboarding-complete flag.
5. **Fails:** Validation/auth errors render inline; AI assessment analysis failure falls back to a deterministic summary; recaptcha absence degrades gracefully (dev-friendly).

#### Router, Guard & Presentational Layer — `client/src/App.tsx`, `components/ProtectedRoute.tsx`, `components/{AppLogo,AuthShell,PolkaBackground,RecaptchaV2}.tsx`, `components/ui/*`, `components/layout/DashboardLayout.tsx`
1. **Why:** Compose routes/providers, guard access, and supply reusable chrome + the shadcn/ui primitive set.
2. **Called by:** `main.tsx` (App); every page (guard, layout, primitives).
3. **Calls:** Wouter, TanStack Query, `use-auth`, `use-child-profile` (ThemeSync), Radix UI, `cn`.
4. **Owns:** Route table, redirect/role logic, theme classes, design-system primitives.
5. **Fails:** Unauthenticated → redirect to `/login`; onboarding-incomplete → `/welcome`; unknown route → `NotFound`.

#### Client Lib — `client/src/lib/{apiFetch,queryClient,utils,recaptcha,voiceTts}.ts`
1. **Why:** Cross-cutting client plumbing: typed fetch, query defaults, class merging, reCAPTCHA v3, tablet TTS routing.
2. **Called by:** All hooks and pages.
3. **Calls:** `@shared/routes`, TanStack Query, Web Speech API, `grecaptcha`, voice-speak endpoints.
4. **Owns:** 401 redirect/throw policy, query defaults, server↔browser TTS routing + telemetry.
5. **Fails:** 401 → redirect or typed `ApiError`; server TTS failure → browser fallback with `fallback_used` telemetry; missing recaptcha key → token is `undefined` (request still allowed).

#### Client Data-Access Hooks — `client/src/hooks/use-*.ts`
1. **Why:** Bind React UI to the typed API with caching, invalidation, polling, and offline queueing.
2. **Called by:** Pages/components listed in the registry.
3. **Calls:** `@shared/routes`, `apiFetch`/`queryClient`, `localStorage`.
4. **Owns:** Query keys, cache invalidation, optimistic profile updates, 60s crisis polling, 2s tablet-event flush, active-child tracking.
5. **Fails:** Read errors expose `error`/empty data; mutation errors roll back optimistic state; the tablet queue persists and retries on interval / `online` / `visibilitychange`.

---

### L2 · API Gateway

#### Core Route Registrar — `server/routes.ts`
1. **Why:** Turn HTTP requests into validated, authorized calls into the services, and enforce the `/api` + `/health` routing contract.
2. **Called by:** `server/index.ts` (`registerRoutes`).
3. **Calls:** `storage`, `auth`, `security/*`, `adaptiveEngine`, `behaviorPhase3`, `behaviorAuditService`, `journeyEngine`, `voiceTtsProxy`, `voiceSamples`, `sessionStore`, `mail/*`, `registerPhase4Routes`, `phase4Middleware`.
4. **Owns:** Request routing, auth/ownership wiring, ingest side-effects (adaptive + crisis), JSON-404 fallback.
5. **Fails:** Zod validation → 400; auth/ownership failure → 401/403; unmatched `/api` → JSON 404 (never SPA HTML); handler errors → 500 with the request logged.

#### Phase 4 Route Registrar — `server/registerPhase4Routes.ts`
1. **Why:** Register therapist + crisis endpoints and expose the crisis evaluation/sweep entry points.
2. **Called by:** `server/routes.ts` (routes) and `server/index.ts` (`runCrisisSweep` cron).
3. **Calls:** `storage`, `crisisEngine`, `crisisAlerts`, `crisisEmail`, `therapistAuth`, `phase4Middleware`, `behaviorPhase3`, `appUrl`.
4. **Owns:** Therapist/crisis HTTP surface and the `runCrisisEvaluationForChildWithDelivery`/`runCrisisSweep` orchestration.
5. **Fails:** SOS awaits delivery before responding with `deliverySummary`; sweep failures per child are caught so one child never blocks the batch.

#### Bootstrap & Serving — `server/index.ts`, `server/{static,vite,log,startupDiagnostics}.ts`
1. **Why:** Build the Express app/server, wire logging + serving, run startup diagnostics, and start crons.
2. **Called by:** Process entry (`npm run dev` / `dist/index.cjs`).
3. **Calls:** `routes`, `static`/`vite`, `sessionStore`, `storage`, `registerPhase4Routes` (`runCrisisSweep`), `crisisAlerts` (`retryFailedCrisisEmails`).
4. **Owns:** Middleware order, SPA fallback, cron scheduling guard (`__auxelCronsStarted`).
5. **Fails:** DB unreachable → in-memory boot status logged and `MemoryStorage` used; cron errors are isolated and logged, not fatal.

---

### L3 · Application Services

#### Behavior Phase-3 Service — `server/behaviorPhase3.ts`
1. **Why:** Assemble the recommendations read path (events → engine context → recommendations) for the API.
2. **Called by:** `routes.ts` (recommendations/outcomes), `registerPhase4Routes.ts` (therapist summary).
3. **Calls:** `storage`, `shared/behavior/recommendations`, `behaviorPipelineCache`.
4. **Owns:** Server orchestration of recommendations + engine-context (adherence/cooldown) assembly.
5. **Fails:** On compute error the endpoint returns an error; empty event history yields empty patterns/recommendations, not a crash.

#### Behavior Pipeline Cache — `server/behaviorPipelineCache.ts`
1. **Why:** Avoid recomputing the pipeline when nothing changed, keyed by `(childId, max(occurredAt))`.
2. **Called by:** `behaviorPhase3.ts`.
3. **Calls:** `shared/behavior/engine/pipeline`, Redis (optional), `sessionStore`.
4. **Owns:** Cache key derivation, TTL, invalidation on new events.
5. **Fails:** Cache miss/Redis-down → recompute directly (cache is a pure optimization, never a correctness dependency).

#### Behavior Audit Service — `server/behaviorAuditService.ts`
1. **Why:** Apply ranked recommendations to the care plan non-destructively, with idempotency + audit (Phase-3 write path).
2. **Called by:** `routes.ts` (`POST /api/care-plan/apply-recommendations`).
3. **Calls:** `storage`, `shared/behavior/carePlanPatch`.
4. **Owns:** Idempotency-key tracking + audit-event emission for care-plan patches.
5. **Fails:** Duplicate idempotency key → no-op returning the prior result; patch error (`Result.err`) → 4xx, care plan unchanged.

#### Learner Journey Engine — `server/journeyEngine.ts`
1. **Why:** Load skill targets/sessions/profile and delegate to the shared journey builder for `/api/behavior/journey`.
2. **Called by:** `routes.ts` (`assessLearnerJourney`).
3. **Calls:** `storage`, `shared/behavior/journey`.
4. **Owns:** Row→domain-type mapping only.
5. **Fails:** Missing learner profile → journey computed without Phase-4b inferences (never throws).

#### Adaptive Engine (server adapter) — `server/adaptiveEngine.ts`
1. **Why:** Persist/replay adaptive snapshots and derive the UI contract from events.
2. **Called by:** `routes.ts` (`/api/adaptive/*`); Child Tablet indirectly via `use-adaptive-state`.
3. **Calls:** `storage`, `shared/adaptive/*`.
4. **Owns:** Snapshot load/save + sequence orchestration.
5. **Fails:** Called non-blockingly from ABC save — an adaptive error never fails the ABC write; malformed events are rejected by schema before mutation.

#### Crisis Engine — `server/crisisEngine.ts`
1. **Why:** Decide *when* data crosses a safety threshold warranting a caregiver alert, deterministically and with suppression.
2. **Called by:** `registerPhase4Routes.ts` — SOS route, child-signal route (`POST /api/crisis/child-signal`), `runCrisisEvaluationForChildWithDelivery`, and the sweep.
3. **Calls:** `storage`, `phase4StorageCore`, `shared/behavior/crisisCopy`, `shared/schema`.
4. **Owns:** Trigger firing rules (pattern threshold, recommendation neglect, SOS, child safety signal) + post-resolution suppression windows.
5. **Fails:** Evaluation runs best-effort on ingest (`.catch(() => {})`) so a crisis-eval error never blocks event ingestion; suppression prevents duplicate alerts.

#### Crisis Alert Delivery — `server/crisisAlerts.ts`, `server/crisisEmail.ts`
1. **Why:** Deliver fired crisis alerts by email with retry, and track delivery status.
2. **Called by:** `registerPhase4Routes.ts` (`deliverCrisisAlert`), `index.ts` cron (`retryFailedCrisisEmails`).
3. **Calls:** `crisisEmail` → `passwordResetEmail`/Mailgun transport, `storage`, `phase4StorageCore`.
4. **Owns:** Retry schedule `[0, 60s, 5m, 30m]` and per-recipient delivery records.
5. **Fails:** Each attempt records failure; exhausted attempts are flagged and picked up by the failed-email retry cron.

#### Phase 4 Middleware & Storage Core — `server/phase4Middleware.ts`, `server/phase4StorageCore.ts`
1. **Why:** Enforce role-based access (caregiver/therapist) and provide the therapist/crisis SQL layer.
2. **Called by:** `routes.ts` + `registerPhase4Routes.ts` (middleware); `crisisEngine`, `crisisAlerts`, `storage` (data functions).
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
1. **Why:** Bridge the app to the external Coqui XTTS service, manage enrolled samples, and record privacy-safe telemetry.
2. **Called by:** `routes.ts` (`/api/voice/*`, sample upload/delete, analytics ingest).
3. **Calls:** `VOICE_TTS_SERVICE_URL`, `objectStore`, `storage`, `shared/schema`.
4. **Owns:** Proxy request framing, sample storage, telemetry consent gate.
5. **Fails:** Voice service unreachable → error surfaced so the client falls back to browser TTS; telemetry never stores raw audio/text.

#### Auth & Session Services — `server/auth.ts`, `server/sessionStore.ts`, `server/security/password.ts`
1. **Why:** Hash/verify passwords, verify reCAPTCHA, and store runtime sessions (Redis or DB/hashed-token).
2. **Called by:** `routes.ts` (auth endpoints), `index.ts` (session store bootstrap), `registerPhase4Routes.ts`.
3. **Calls:** `crypto`, Redis (optional), `db`.
4. **Owns:** scrypt hashing (legacy live path) + session lifecycle. *(`security/password.ts` argon2id is the intended replacement, not yet swapped in.)*
5. **Fails:** Redis-down → DB-backed sessions; recaptcha unset → verification skipped (dev-friendly); bad password → generic auth failure.

#### Security Middleware — `server/security/{authMiddleware,rateLimit,otpSendRateLimit,token}.ts`
1. **Why:** Guard auth/ownership, throttle abuse, and hash tokens/OTPs.
2. **Called by:** `routes.ts`, `registerPhase4Routes.ts`.
3. **Calls:** Express, `crypto`.
4. **Owns:** Rate windows (300/min API, 10/15min auth, 3/10min OTP), IDOR assertion, token hashing.
5. **Fails:** Over-limit → 429 `Retry-After`; ownership violation → 403 before any data access.

#### Email & Mail Ingestion — `server/passwordResetEmail.ts`, `server/mailgun.ts`, `server/mail/*`, `server/appUrl.ts`
1. **Why:** Send transactional email with provider fallback and ingest inbound Mailgun mail.
2. **Called by:** `routes.ts` (reset/webhooks/inbox), `crisisEmail`, `registerPhase4Routes.ts` (invites).
3. **Calls:** Mailgun/SMTP/Resend, `objectStore`, `db`, `appUrl`.
4. **Owns:** Provider selection (Mailgun→SMTP→Resend→none), webhook signature verification, inbound normalization.
5. **Fails:** No provider configured → in dev the OTP is printed to console; webhook signature mismatch → rejected; provider error → typed failure reason.

#### Object Store — `server/objectStore.ts`
1. **Why:** Persist blobs (raw MIME, payloads, attachments, voice samples) behind one interface.
2. **Called by:** Mail service, `voiceSamples`.
3. **Calls:** AWS SDK (S3/R2) or local filesystem.
4. **Owns:** Backend selection (`OBJECT_STORE_BUCKET` vs `uploads/object-store/`).
5. **Fails:** No bucket configured → local-filesystem fallback (never blocks the request).

#### Storage Abstraction — `server/storage.ts`, `server/db.ts`
1. **Why:** Be the single data-access boundary so services never touch SQL directly.
2. **Called by:** Every service + route handler.
3. **Calls:** `db` (Drizzle/Postgres), `shared/schema`, `phase4StorageCore`.
4. **Owns:** Persistence — all CRUD/window queries, idempotent ingest, care-plan replace/append.
5. **Fails:** No `DATABASE_URL` → `MemoryStorage` (no durability, CI/dev only); DB error → surfaced to the handler as 500.

#### Deprecated / Not-yet-wired — `server/temporaryEmergencyAccount.ts`, `server/cache/promptCache.ts`, `server/queue/logBatcher.ts`
1. **Why:** A dev-only seed account (marked `TODO(REMOVE)`) and two implemented-but-unwired optimizations (prompt cache, session-log batcher).
2. **Called by:** `temporaryEmergencyAccount` — `routes.ts` (non-prod only); cache/queue — **nothing yet**.
3. **Calls:** `storage`, `auth`, `shared/schema`.
4. **Owns:** Nothing durable / not on the live path.
5. **Fails:** Emergency account is guarded by `NODE_ENV !== "production"`; the unwired helpers cannot fail because they are not invoked.

---

### L4 · Behavior Intelligence Domain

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
3. **Calls:** `zod`, `shared/schema`, `interventionCatalog`.
4. **Owns:** Behavior/crisis wire shapes + banner/delivery copy strings.
5. **Fails:** Schema parse failure → 400 at the boundary; copy functions always return a safe default string.

---

### L4 · Adaptive Domain

#### Adaptive Engine (event-sourced UI adaptation) — `shared/adaptive/*`
1. **Why:** Deterministically map a child's event stream to a tablet UI contract (landscape, density, sensory intensity, allowed actions). Not RL; not the recommendation audit.
2. **Called by:** `server/adaptiveEngine.ts` (apply/read/replay).
3. **Calls:** `constants`, `model`, `guards`, `zod` (self-contained).
4. **Owns:** State deltas, 8 policy rules, 5 landscapes with safety overrides, UI-contract derivation, replay, LLM advisory-only guard.
5. **Fails:** Safety overrides always win over policy; frozen outputs prevent mutation; `communicationAlwaysAvailable` is an invariant even in the most restrictive landscape.

---

### L5–L6 · Shared Contracts & Data

#### API Contract Layer — `shared/routes.ts`
1. **Why:** One typed source of truth for every endpoint, shared by client and server.
2. **Called by:** All client hooks and all server route handlers.
3. **Calls:** `schema`, `adaptive/*`, `behaviorPatterns`, `behavior/recommendations`, `behavior/phase3Schemas`, `behavior/journey/types`.
4. **Owns:** Paths, HTTP methods, request/response Zod shapes.
5. **Fails:** Drift between client and server is caught at compile time (shared types) rather than at runtime.

#### Database Schema — `shared/schema.ts`, `drizzle.config.ts`, `migrations/*.sql`
1. **Why:** Declare every table, constraint, insert schema, enum, and inferred type once.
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
1. **Why:** Perform neural TTS synthesis (Coqui XTTS) out-of-process.
2. **Called by:** `server/voiceTtsProxy.ts` via `VOICE_TTS_SERVICE_URL`.
3. **Calls:** Coqui XTTS v2, Python runtime.
4. **Owns:** Speech synthesis.
5. **Fails:** Unreachable/slow → proxy errors and the client falls back to browser Web Speech.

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
  - **Core Talk** is the default way to express needs (want, no/stop, feel bad, help).
  - **Board packs** add phrase grids, feelings, pain scale, and clinical boards behind a frequency-grouped dropdown, so caregivers expose only what the child needs.
  - **Alphabet/spell** mode lets the child compose a message letter-by-letter before speaking.
  - **Safety tiles** on the Mental Health board give the child a calm acknowledgement and fire an immediate caregiver alert — with no alarming UI on the tablet.
  - Learn/Play are optional and can be hidden (`interfaceType: 'simple'`) for a communication-only experience.
  - Copy and visuals avoid figurative language and keep language literal and predictable.

- **Tasks and routines (planned)**
  - Task/Activity and Routine Builder will support visual schedules and step-by-step flows.
  - Display should scale: from single-step “one thing now” to multi-step routines, depending on profile/assessment.

- **Rewards (planned)**
  - Token/reward display must be simple and unambiguous (e.g. clear count, clear “done” state).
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

- **Future: tasks, routines, rewards**  
  When Task/Activity, Routine Builder, and Reward UI are implemented, they will:
  - Read/write through the same data layer (DB).
  - Respect the same profile and assessment settings (complexity, sensory, interface type).
  - Expose only the level of structure (e.g. number of steps, tokens) appropriate to the child’s assessed level.

---
