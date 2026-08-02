# AuXel (HelpAccessible)

**AuXel** is a full-stack web application for **evidence-informed autism support**: an **AAC-style child tablet**, an **ABA-aligned skill assessment**, and a **caregiver dashboard** with analytics, configuration, and activity logs. Display and interaction patterns are meant to adapt across the spectrum—**theme** (playful / calm), **complexity**, **interface type**, and **sensory preferences** are driven by the child profile and assessment results.

This repository contains the **React client**, **Express API**, **shared types** (Drizzle + Zod), **PostgreSQL** persistence (with an in-memory fallback for local dev), and a growing **automated test suite** (Vitest).

**Contributors:** start with **[§2 Behavioral closed loop](#behavioral-closed-loop-status--roadmap)** for the full viability roadmap — exact pattern thresholds, intervention map, API shapes, gaps, and Phase 3–5 specs.

---

## Table of contents

1. [Why AuXel](#why-auxel)
2. [Behavioral closed loop (status & roadmap)](#behavioral-closed-loop-status--roadmap)
3. [What ships in this repo](#what-ships-in-this-repo)
4. [Functional components](#functional-components)
5. [Architecture at a glance](#architecture-at-a-glance)
6. [Tech stack](#tech-stack)
7. [Prerequisites](#prerequisites)
8. [Quickstart](#quickstart-hosted-postgresql)
9. [Environment variables (complete reference)](#environment-variables-complete-reference)
10. [Database & storage](#database--storage)
11. [Authentication & sessions](#authentication--sessions)
12. [API behavior & limits](#api-behavior--limits)
13. [Security](#security)
14. [Theming & Polka background](#theming--polka-background)
15. [Branding & logo](#branding--logo)
16. [Testing](#testing)
17. [Manual QA & beta](#manual-qa--beta)
18. [Documentation index](#documentation-index)
19. [Project structure](#project-structure)
20. [Common commands](#common-commands)
21. [Troubleshooting](#troubleshooting)
22. [Production build & run](#production-build--run)

---

## Why AuXel

- **Child-centered communication** — **AAC board packs** (Daily Activities, Feelings, Conversational, Pain Scale, ICU, Mental Health, Simple, Alphabet) behind a frequency-grouped dropdown, rendered as **native tile grids** (large labels + icon orbs; alphabet buffers silently until Speak); optional **cloned voice** (Coqui XTTS) or browser TTS; lesson and play modes whose difficulty tracks profile and assessment.
- **Caregiver clarity** — One place for profile, board packs, voice enrollment, pronunciation overrides, spectrum placement, and **session / voice** telemetry tied to the child.
- **No substitute for clinicians** — Screening and “Diagnose” content is educational and preparatory; formal diagnosis and medical decisions stay with professionals (see [Diagnose](client/src/pages/dashboard/Diagnose.tsx) disclaimers).

---

## Behavioral closed loop (status & roadmap)

This section is the **source of truth** for AuXel’s behavioral viability work: moving from passive analytics (“what happened”) to an **action loop** (“what the caregiver should do next, stored in the care plan, verified by new events”). It documents the current branch (`feature/tests-and-qa-pass`), exact thresholds, file paths, API contracts, and the **strict sequence** for what to build next.

**Read this before** adding patterns, dashboard widgets, or therapist features.

---

### 1. Core reality check

| Capability | Status | Evidence |
|------------|--------|----------|
| **Event ingestion** | Shipped | `tablet_events`, `behavior_events`, client queues, idempotent ingest |
| **Pattern extraction** | Shipped | 10 stable `patternId` values, deterministic thresholds in `patternDetection.ts` |
| **Intervention rules** | Shipped | `PATTERN_INTERVENTION_MAP` + `evaluateInterventionRecommendations()` |
| **Recommendation API** | Shipped | `GET /api/behavior/recommendations` with trace + suppressions |
| **Caregiver “do next” UI** | Shipped | Overview “Add to care plan” / “Done” via `useApplyCarePlanRecommendations` + `useCompleteIntervention`; ABC log surfaces recommendations |
| **Care plan mutation from rules** | Shipped | `POST /api/care-plan/apply-recommendations` → `behaviorAuditService` + `carePlanPatch` (manual `POST /api/care-plan/items` replace remains for edits) |
| **Feedback loop** | Shipped | `recordInterventionCompletion` / `getLastCompletionsByChild` → `lastCompletedAtByIntervention` in `behaviorPhase3.ts` |
| **Closed loop proof** | Shipped | Apply-recommendations audit + completion → recompute/cooldown; Phase 4 crisis recommendation-neglect |

**Pivot statement:** The Phase 3 closed loop (events → patterns → ranked interventions → care-plan patch → caregiver completion → adherence/cooldown) and Phase 4 therapist/crisis layer are **shipped**. Remaining work is Phase 5 hardening, visit-packet action coverage, and proving caregiver adoption in beta — not re-building the loop (see §11–12).

**Decision rule for every PR:** *Does this change what the caregiver does next?* Yes → prioritize. No → defer.

---

### 2. Shipped closed-loop architecture

**Current (through Phase 4):**

```
Events
  → Patterns (stable IDs)
  → Rules engine (PATTERN_INTERVENTION_MAP)
  → Ranked interventions
  → care_plan_patch (versioned, auditable)     ← Phase 3 — SHIPPED
  → Caregiver completes intervention             ← Phase 3 — SHIPPED
  → lastCompletedAtByIntervention + adherence    ← Phase 3 — SHIPPED
  → Suppression / re-prioritization on recompute ← Phase 3 escalation + Phase 4 crisis
  → Therapist read-only dashboard                ← Phase 4 — SHIPPED
  → Crisis detection + SOS + alerts              ← Phase 4 — SHIPPED
```

The adaptive engine (`GET /api/adaptive/state`, `SENSORY_OVERLOAD_DETECTED` from ABC) runs **in parallel** but is **not** the same audit trail as behavior recommendations.

---

### 3. Child context & auth (required for all behavior APIs)

Every behavior endpoint:

1. Requires session cookie (`auxel_session`) via `requireAuth`.
2. Resolves `childId` from query/body or session default child via `resolveRequestedChildId`.
3. Enforces ownership via `assertOwnsChild(sessionUser.id, childProfile.userId)`.

**Onboarding gate** (`client/src/components/ProtectedRoute.tsx`):

- Key: `localStorage auxel_onboarding_complete_v1 === "1"`.
- If not complete (and not on `/welcome`): redirect to `/welcome`.
- If authenticated but **zero child profiles**: redirect to `/welcome`.

**Prod trust gates:**

- Dashboard “Test Inbox” nav renders only when `import.meta.env.DEV`.
- Temporary emergency account seeding was removed; do not reintroduce hardcoded credentials.

---

### 4. Layer 1 — Event ingestion (specific)

#### 4.1 Tablet events

| Item | Detail |
|------|--------|
| **Table** | `tablet_events` — migration `migrations/011_tablet_events.sql` |
| **Ingest** | `POST /api/tablet/events` — batch 1–50 events per request |
| **Idempotency** | Unique index on `client_event_id`; duplicates counted as `deduped` |
| **List** | `GET /api/tablet/events?childId=&limit=&offset=&eventType=` — default limit 50, max 200 |
| **Client queue** | `localStorage` key `auxel_tablet_event_queue_v1`, max 300 events, flush batch 25 |
| **Flush triggers** | Every 2s interval, `online` event, tab `visibilitychange` → visible |
| **Producer** | `client/src/pages/child/ChildTablet.tsx` via `useTabletEvents(childId)` |

**Allowed `event_type` values** (`shared/schema.ts` → `tabletEventTypeSchema`):

| Event type | When emitted | Example payload keys |
|------------|--------------|----------------------|
| `communication_tap` | Board tile tapped | `boardId`, `tileId`, `text`, `kind` (validated server-side via `shared/communicationBoards/`) |
| `mode_switch` | Talk / Learn / Play switch | `mode` |
| `prompt_started` | Learn lesson begins | `promptText` |
| `prompt_answered` | Child answers prompt | (lesson metadata) |
| `prompt_completed` | Lesson cycle finished | `count` |
| `game_started` | Play mode starts | `rounds` |
| `game_completed` | Play mode ends | `finalScore`, `total` |
| `voice_playback_requested` | TTS played | `intent`, `ttsMode` |
| `asl_opened` | ASL overlay opened | `label`, `signPath` |
| `regulation_enter_requested` | Calm/regulation mode entered | — |
| `regulation_exit_requested` | Calm/regulation mode exited | — |

**Legacy path:** tablet still writes `session_logs` for dashboard charts backward compatibility.

#### 4.2 ABC / behavior events

| Item | Detail |
|------|--------|
| **Table** | `behavior_events` — migration `migrations/012_behavior_events.sql` |
| **Create** | `POST /api/behavior-events` |
| **List** | `GET /api/behavior-events?childId=&limit=&offset=&severity=` |
| **Fields** | `antecedent`, `behavior`, `consequence` (required text); `severity` (`low` \| `medium` \| `high`, default `medium`); `contextTags` (string array); `notes` (optional, max 2000); `occurredAt` |
| **UI** | `client/src/pages/dashboard/AbcLog.tsx` |
| **Quick tags** | `transition`, `noise`, `demand`, `denied`, `fatigue`, `hunger`, `sensory`, `social` |

**Side effect on ABC create** (`server/routes.ts`): non-blocking adaptive event:

```
eventType: SENSORY_OVERLOAD_DETECTED
channel: "noise" if tag noise, else "sensory" if tag sensory, else "sound"
intensity: high=0.85, low=0.35, medium=0.6
eventId: abc-{row.id}-sensory
```

ABC save **never fails** if adaptive update throws.

#### 4.3 Care plan items (manual only today)

| Item | Detail |
|------|--------|
| **Table** | `care_plan_items` — migration `migrations/010_care_plan_items.sql` |
| **Columns** | `goal_text`, `review_date`, `notes`, `status`, `created_at`, `updated_at` |
| **List** | `GET /api/care-plan/items?childId=` |
| **Replace** | `POST /api/care-plan/items` — **deletes all items for child, inserts new set** (destructive) |
| **Gap** | No `source_pattern_id`, `source_rule_id`, or `intervention_id` columns yet |

---

### 5. Layer 2 — Pattern detection (exact thresholds)

**Default analysis window:** 28 days (`windowDays` query param: min 7, max 90).

**Data loaded per request:** up to **200** ABC events + **200** tablet events (newest first from storage).

**Implementation chain:**

1. `computePatternMetrics()` — aggregates counts, loops, tags, recovery
2. `detectBehaviorPatterns(metrics)` — emits `DetectedPattern[]` with stable IDs
3. `patternsToLegacyInsights()` — maps to `insights[]` where `id === patternId`

#### Pattern firing rules (authoritative — see `shared/behavior/patternDetection.ts`)

| patternId | Fires when | severity | confidence formula |
|-----------|------------|----------|-------------------|
| `A_B_ESCAPE_LOOP` | Same normalized A→B pair **≥2×** in window (top 2 loops) | `watch` | `min(1, 0.5 + (count-2)*0.15)` from threshold 2 |
| `A_B_ESCAPE_LOOP_ESCALATING` | Same pair **≥3×** (replaces loop tier for that pair) | `action` | from threshold 3 |
| `SEVERITY_RISING` | `recentHigh > priorHigh + 1` (7-day vs prior 7-day high-severity ABC) | `action` if recentHigh ≥ priorHigh+3, else `watch` | from recentHigh, threshold 2 |
| `SEVERITY_EASING` | `priorHigh > 0` AND `recentHigh < priorHigh` | `info` | fixed 0.7 |
| `HIGH_CONTEXT_TAG_LOAD` | Any context tag with **≥2** high-severity ABC entries | `watch` if ≥3 high-severity, else `info` | from highSeverityCount, threshold 2 |
| `LOW_RECOVERY_RATE` | Median minutes from **high** ABC → next `communication_tap` within 24h is **≥60** | `watch` | from rounded minutes, threshold 60 |
| `HIGH_PROMPT_DEPENDENCY` | `prompt_started ≥3` AND `completions/starts < 0.5` | `watch` | from promptStarts, threshold 3 |
| `ENGAGEMENT_GAP` | `abcEventCount ≥3` AND `communication_taps === 0` in window | `watch` | fixed 0.75 |
| `ENGAGEMENT_STEADY` | Avg communication taps/day over last 7 days **≥2** | `info` | fixed 0.8 |
| `REGULATION_REQUESTS_FREQUENT` | `regulation_enter_requested` + `regulation_exit_requested` **≥2** | `info` | from count, threshold 2 |

**Normalization:** antecedent/behavior text lowercased, whitespace collapsed, max 80 chars for loop grouping.

**Trigger loop cap:** max 5 loops computed, top 2 can emit patterns; max **10** patterns returned total.

**Analytics-only API:** `GET /api/behavior-events/patterns` returns full `BehaviorPatternSummary` including `weeklyAbcTrend`, `topAntecedents`, `severityCounts`, `detectedPatterns`, and legacy `insights`.

---

### 6. Layer 3 — Intervention catalog & rule engine

#### 6.1 Full intervention catalog (`shared/behavior/interventionCatalog.ts`)

| interventionId | title | href | caregiverAction (summary) |
|----------------|-------|------|---------------------------|
| `PRE_TRANSITION_VISUAL_SCHEDULE` | Use a transition visual before changes | `/dashboard/config` | First-then / countdown before known trigger |
| `REDUCE_TABLET_COMPLEXITY` | Reduce tablet complexity for now | `/dashboard/config` | Lower simultaneous choices |
| `PRACTICE_COMMUNICATION_PHRASES` | Practice Talk phrases on the tablet | `/child` | 2–3 Talk buttons in calm moments |
| `START_SHORT_LEARN_LESSON` | Complete one short Learn cycle | `/child` | Finish one Learn round |
| `ENABLE_REGULATION_MODE` | Offer regulation mode on the tablet | `/child` | Calm mode before escalation |
| `PREPARE_QUIET_SPACE` | Prepare a quiet recovery space | `/dashboard/abc-log` | Identify low-sensory recovery spot |
| `LOG_ABC_WITH_CONTEXT_TAGS` | Log ABC with context tags | `/dashboard/abc-log` | Capture A/B/C + tags after episode |
| `REVIEW_SENSORY_ENVIRONMENT` | Review sensory environment | `/dashboard/config` | Check sound/light/demand around triggers |
| `CELEBRATE_STEADY_COMMUNICATION` | Reinforce steady communication | `/child` | Acknowledge successful Talk use |
| `PAIR_ESCAPE_LOOP_WITH_REQUESTING` | Pair trigger with request phrase | `/child` | Prompt tablet request before trigger |

#### 6.2 Full pattern → intervention map (`PATTERN_INTERVENTION_MAP`)

Lower `basePriority` = **more urgent** when ranked.

| patternId | interventionId | basePriority | cooldownHours | contraindications | blockedWhenPatterns |
|-----------|----------------|--------------|---------------|-------------------|---------------------|
| `A_B_ESCAPE_LOOP` | `PRE_TRANSITION_VISUAL_SCHEDULE` | 100 | 24 | — | — |
| `A_B_ESCAPE_LOOP` | `PAIR_ESCAPE_LOOP_WITH_REQUESTING` | 120 | 12 | — | — |
| `A_B_ESCAPE_LOOP_ESCALATING` | `PRE_TRANSITION_VISUAL_SCHEDULE` | 50 | 12 | — | — |
| `A_B_ESCAPE_LOOP_ESCALATING` | `PREPARE_QUIET_SPACE` | 60 | 12 | — | — |
| `A_B_ESCAPE_LOOP_ESCALATING` | `PAIR_ESCAPE_LOOP_WITH_REQUESTING` | 70 | 12 | — | — |
| `SEVERITY_RISING` | `REDUCE_TABLET_COMPLEXITY` | 40 | 24 | `START_SHORT_LEARN_LESSON` | — |
| `SEVERITY_RISING` | `ENABLE_REGULATION_MODE` | 50 | 12 | — | — |
| `SEVERITY_RISING` | `LOG_ABC_WITH_CONTEXT_TAGS` | 80 | 6 | — | — |
| `SEVERITY_EASING` | `CELEBRATE_STEADY_COMMUNICATION` | 200 | 48 | — | — |
| `HIGH_CONTEXT_TAG_LOAD` | `REVIEW_SENSORY_ENVIRONMENT` | 90 | 24 | — | — |
| `HIGH_CONTEXT_TAG_LOAD` | `LOG_ABC_WITH_CONTEXT_TAGS` | 100 | 12 | — | — |
| `LOW_RECOVERY_RATE` | `PREPARE_QUIET_SPACE` | 55 | 24 | — | — |
| `LOW_RECOVERY_RATE` | `ENABLE_REGULATION_MODE` | 65 | 12 | — | — |
| `LOW_RECOVERY_RATE` | `PRACTICE_COMMUNICATION_PHRASES` | 110 | 12 | — | — |
| `HIGH_PROMPT_DEPENDENCY` | `START_SHORT_LEARN_LESSON` | 85 | 24 | `REDUCE_TABLET_COMPLEXITY` | `SEVERITY_RISING` |
| `HIGH_PROMPT_DEPENDENCY` | `REDUCE_TABLET_COMPLEXITY` | 95 | 24 | — | — |
| `ENGAGEMENT_GAP` | `PRACTICE_COMMUNICATION_PHRASES` | 75 | 12 | — | — |
| `ENGAGEMENT_STEADY` | `CELEBRATE_STEADY_COMMUNICATION` | 220 | 48 | — | — |
| `REGULATION_REQUESTS_FREQUENT` | `ENABLE_REGULATION_MODE` | 130 | 24 | — | — |
| `REGULATION_REQUESTS_FREQUENT` | `REVIEW_SENSORY_ENVIRONMENT` | 140 | 24 | — | — |

#### 6.3 Priority & suppression algorithm (`evaluateInterventionRecommendations`)

For each `(pattern, rule)` tuple:

1. **Rule ID format:** `{patternId}→{interventionId}` (e.g. `SEVERITY_RISING→ENABLE_REGULATION_MODE`).
2. **blocked_by_pattern:** skip if any `blockedWhenPatterns` ID is in active pattern set.
3. **cooldown:** skip if `lastCompletedAtByIntervention[id]` within `cooldownHours` (Phase 4 hook — **not persisted yet**).
4. **effectivePriority** = `basePriority + severityBoost + confidenceBoost` where:
   - `severityBoost`: action=0, watch=15, info=30
   - `confidenceBoost`: `round((1 - confidence) * 10)`
5. Duplicate intervention IDs merge: keep **minimum** effectivePriority; union `triggeredByPatterns`.
6. Sort ascending by effectivePriority; select up to **6** recommendations (`maxRecommendations`).
7. **contraindication:** skip candidate if conflicts with already-selected higher-priority intervention (bidirectional check via rule `contraindications` arrays).

**Suppression reasons** (returned in API): `cooldown` | `contraindication` | `blocked_by_pattern`.

---

### 7. Layer 4 — APIs & response shapes

#### `GET /api/behavior/recommendations`

Query: `childId?`, `windowDays?` (default 28), `trace?` (`1` includes `engineTrace` with BCBA-readable summary, evidence metadata, and stage timings).

Evidence map: [`docs/behavior-evidence-map.md`](docs/behavior-evidence-map.md). PR checklist: [`.github/PULL_REQUEST_TEMPLATE/behavior-engine.md`](.github/PULL_REQUEST_TEMPLATE/behavior-engine.md).

Response (`behaviorRecommendationsSchema`):

```json
{
  "childId": 1,
  "computedAt": "2026-05-28T12:00:00.000Z",
  "windowDays": 28,
  "patterns": [{ "patternId": "SEVERITY_RISING", "severity": "action", "confidence": 0.65, "title": "...", "summary": "...", "evidence": { "count": 3, "threshold": 1, "windowDays": 7 } }],
  "recommendations": [{
    "interventionId": "REDUCE_TABLET_COMPLEXITY",
    "rank": 1,
    "effectivePriority": 40,
    "title": "Reduce tablet complexity for now",
    "caregiverAction": "...",
    "href": "/dashboard/config",
    "triggeredByPatterns": ["SEVERITY_RISING"],
    "trace": [{ "ruleId": "SEVERITY_RISING→REDUCE_TABLET_COMPLEXITY", "patternId": "SEVERITY_RISING", "interventionId": "REDUCE_TABLET_COMPLEXITY", "message": "Matched pattern ..." }]
  }],
  "suppressed": [{ "interventionId": "START_SHORT_LEARN_LESSON", "reason": "contraindication", "detail": "..." }],
  "trace": [ "... global evaluation log ..." ],
  "metricsDigest": { "abcEventCount": 5, "tabletEventCount": 12, "patternCount": 2 },
  "engineTrace": { "humanSummary": "...", "clinicianReviewRequired": false, "patternSteps": [], "recommendationSteps": [], "stageDurationsMs": { "total": 12 } }
}
```

`engineTrace` is included only when `?trace=1`.

**No LLM on this path.** `POST /api/assessment/analyze` → `aiSummary` is a separate caregiver narrative feature.

#### Other behavior endpoints

| Method | Path | Query/body highlights |
|--------|------|------------------------|
| `POST` | `/api/tablet/events` | `{ childId?, events: [{ clientEventId, eventType, payload, occurredAt }] }` → `{ accepted, deduped }` |
| `GET` | `/api/tablet/events` | `limit` default 50, max 200 |
| `POST` | `/api/behavior-events` | ABC fields + optional `childId` |
| `GET` | `/api/behavior-events/patterns` | Same windowing as recommendations |
| `GET` | `/api/care-plan/items` | `childId?` |
| `POST` | `/api/care-plan/items` | `{ childId, items: [{ goalText, reviewDate, notes?, status? }] }` — **full replace** |

Contracts defined in `shared/routes.ts`; handlers in `server/routes.ts` (orchestrator) + `server/routes/register*Routes.ts` + `server/registerPhase4Routes.ts`; storage in `server/storage.ts` → `server/storage/*` (`DatabaseStorage` + `MemoryStorage`; Postgres parity tests opt-in via `DATABASE_URL`).

---

### 8. Layer 5 — Caregiver UI (what exists today)

| Page | Route | Behavior-loop role |
|------|-------|------------------|
| **Overview** | `/dashboard` | **“What to do next”** — top 3 recommendations from `useBehaviorRecommendations`, each with “Do this” link to `href`. Also legacy weekly plan from assessment + `session_logs` (separate from rule engine). |
| **ABC log** | `/dashboard/abc-log` | Create ABC entries; show recommended next steps + stable `patternId` list from patterns API. |
| **Visit packet** | `/dashboard/visit-packet` | Print/PDF export: assessment snapshot, session logs, ABC pattern summary for clinician handoff. |
| **Diagnose** | `/dashboard/diagnose` | Prep checklist per child (`localStorage auxel_diagnose_checklist_v1:{childId}`); assessment snapshot + links to ABC log / visit packet. **Not** wired to recommendations. |
| **Child tablet** | `/child` | Primary **event producer** for tablet stream. |
| **Configuration** | `/dashboard/config` | Target for complexity/sensory interventions (`REDUCE_TABLET_COMPLEXITY`, etc.). |
| **Adaptive explainability** | `/dashboard/adaptive` | Shows adaptive state/audit — parallel track, not recommendation trace. |

**Query invalidation:** creating an ABC entry invalidates `behaviorEvents`, `behaviorPatterns`, and `behaviorRecommendations` query keys.

**Known UI gap:** Overview still shows Recharts communication charts from **legacy `session_logs`**, not from `tablet_events`. Do not expand chart work until Phase 3–4 close.

---

### 9. Journey features (caregiver loop — partial)

| Feature | Implementation detail |
|---------|----------------------|
| Onboarding enforcement | `ProtectedRoute` + `auxel_onboarding_complete_v1` |
| Home CTAs | Auth-aware (`client/src/pages/Home.tsx`) |
| Weekly support plan | `Overview.tsx` — rules from assessment domain scores, recent comm/prompt counts from session logs, complexity mismatch → config action |
| `aiSummary` persistence | `POST /api/assessment/analyze` → `updateLatestSkillAssessmentAiSummary`; optional `childId` |
| Skill assessment gating | Lowest domain score drives `whyText` and action cards |

These are **assessment-driven heuristics**, not the same as `PATTERN_INTERVENTION_MAP`. Both can appear on Overview today.

---

### 10. Tests & verification

**Automated** (`shared/behaviorPatterns.test.ts`):

- Stable pattern IDs (no legacy `severity-rising` strings)
- `LOW_RECOVERY_RATE` + `HIGH_PROMPT_DEPENDENCY` detection
- `SEVERITY_RISING` → intervention mapping + trace
- Cooldown suppression when `lastCompletedAtByIntervention` set in engine context
- Full `computeBehaviorRecommendations` payload shape

```bash
npm run check
npm test -- shared/behaviorPatterns.test.ts
```

**Manual verification (with Postgres + logged-in session):**

```bash
# 1. Start dev server
npm run dev

# 2. After tablet + ABC activity, fetch recommendations (replace cookie + childId)
curl -s -b "auxel_session=YOUR_SESSION" \
  "http://localhost:3000/api/behavior/recommendations?childId=1" | jq .

# 3. Inspect patterns only
curl -s -b "auxel_session=YOUR_SESSION" \
  "http://localhost:3000/api/behavior-events/patterns?childId=1" | jq .detectedPatterns
```

**Beta success criteria** (partial): see `docs/BETA_TESTING.md` for onboarding, overview plan, diagnose checklist, `aiSummary`. Phase 3 care-plan apply/complete is shipped — add recommendation closed-loop steps to the beta checklist when ready.

---

### 11. Gaps — explicitly not built

| Gap | Impact |
|-----|--------|
| Recommendations not in visit packet export | Clinician handoff missing action layer |
| `session_logs` vs `tablet_events` split | Dashboard charts may diverge from pattern inputs |
| Push notifications (FCM/APNs) for crisis | Email + in-app only today |
| Real-time WebSocket crisis delivery | 60s polling on caregiver dashboard |
| Skill modules / exposure ladders | Phase 5 |
| LLM-driven intervention selection | Explicitly out of scope |

---

### 12. Where we want to go (strict sequence)

#### Phase 3 — Care plan binding (**SHIPPED**)

See migrations `013`–`015`, `shared/behavior/carePlanPatch.ts`, `POST /api/care-plan/apply-recommendations`, `POST /api/behavior/interventions/complete`, `GET /api/behavior/outcomes`.

#### Phase 4 — Therapist dashboard + crisis prevention (**SHIPPED**)

| Deliverable | Location |
|-------------|----------|
| Migrations `016`–`019` | `users.role`, therapist invites/links, crisis events |
| Therapist invite + read-only APIs | `POST/GET/DELETE /api/therapist/invites`, `GET /api/therapist/children/:id/*` |
| Crisis engine | `server/crisisEngine.ts` — pattern threshold, recommendation neglect, caregiver SOS, **child safety signal** |
| Child safety signal | Mental Health board safety tiles → `POST /api/crisis/child-signal` (server resolves tile from registry) |
| Crisis lifecycle | `POST /api/crisis/sos`, `POST /api/crisis/child-signal`, `GET /api/crisis/events`, acknowledge / escalate / resolve |
| Crisis hardening | Escalated-state SOS dedup; `deliverySummary` on events; resolve + compact banner; HTTP/UI tests (`server/crisisRoutes.test.ts`, `CrisisBanner.test.tsx`) |
| UI | Overview SOS + crisis banner; Account therapist invite; `/dashboard/therapist` |

Apply migrations before deploy: `npm run db:push` (or run `migrations/013`–`019` SQL).

#### Phase 5 — Hardening (in progress)

- Unit test **every row** in `PATTERN_INTERVENTION_MAP`
- Integration: child A events never affect child B recommendations
- Tablet dedupe: replay same `clientEventId` → patterns unchanged
- Optional: cache pattern recompute keyed by `(childId, max(occurredAt))`
- Crisis: shared delivery-status copy (`shared/behavior/crisisDeliveryCopy.ts`); SOS awaits `deliverCrisisAlert` before `deliverySummary` response

#### Explicitly deferred (do not build yet)

- New pattern types without care plan + completion coupling
- Dashboard chart improvements
- Push notifications for crisis alerts
- Skill modules, exposure ladders, token systems
- LLM-driven intervention selection

---

### 13. File map (behavioral loop)

```
shared/behavior/
  patternTaxonomy.ts       # behaviorPatternIdSchema, detectedPatternSchema, PATTERN_TAXONOMY_META
  patternDetection.ts      # computePatternMetrics, detectBehaviorPatterns, patternsToLegacyInsights
  interventionCatalog.ts   # INTERVENTION_CATALOG (10 interventions)
  interventionRules.ts     # PATTERN_INTERVENTION_MAP, evaluateInterventionRecommendations
  recommendations.ts       # computeBehaviorRecommendations, behaviorRecommendationsSchema

shared/behaviorPatterns.ts           # computeBehaviorPatterns (analytics summary)
shared/behaviorPatterns.test.ts      # taxonomy + rules + integration tests
shared/routes.ts                     # Zod API contracts
shared/schema.ts                     # tablet_events, behavior_events, care_plan_items Drizzle tables
shared/communicationBoard.ts         # Communication intents (Learn/Play), presets, assessment ordering
shared/communicationBoards/          # Board pack registry, phrases, hotspots, ingest validation

server/routes.ts                     # HTTP handlers (+ communication_tap registry validation)
server/registerPhase4Routes.ts       # Crisis routes incl. POST /api/crisis/child-signal
server/storage.ts                    # ingestTabletEvents, listBehaviorEvents, replaceCarePlanItems
server/adaptiveEngine.ts             # Parallel adaptive track (not recommendation audit)

client/src/hooks/
  use-tablet-events.ts               # Offline queue + flush
  use-tablet-events-list.ts          # GET /api/tablet/events for Logs / Visit Packet
  use-child-safety-signal.ts         # POST /api/crisis/child-signal from safety tiles
  use-behavior-events.ts             # ABC CRUD + query invalidation
  use-behavior-patterns.ts           # GET /api/behavior-events/patterns
  use-behavior-recommendations.ts    # GET /api/behavior/recommendations

client/src/components/child/
  BoardPicker.tsx                    # Frequency-grouped board dropdown
  BoardTileGrid.tsx                  # Native phrase tiles + alphabet keys
  MessageBar.tsx                     # Spell / compose bar (Speak / Clear)
  PainScaleComposer.tsx              # Pain scale board UI
  PronunciationFeedback.tsx          # Post-speak Yes/Fix on tablet

client/src/components/voice/
  VoiceEnrollmentWizard.tsx          # Multi-clip enroll + tone picker
  PronunciationOverridesPanel.tsx    # Configuration overrides CRUD

# Board PNGs under client/public/boards/ were removed — Talk uses BoardTileGrid from the registry.

client/src/pages/
  child/ChildTablet.tsx              # Event producer (communication board packs)
  dashboard/Overview.tsx             # “What to do next”
  dashboard/AbcLog.tsx               # ABC + recommendations
  dashboard/VisitPacket.tsx          # Clinician export
  dashboard/Diagnose.tsx             # Prep checklist

migrations/010_care_plan_items.sql
migrations/011_tablet_events.sql
migrations/012_behavior_events.sql
migrations/013_care_plan_provenance.sql
migrations/014_intervention_completions.sql
migrations/015_outcome_snapshots.sql
migrations/016_therapist_accounts.sql
migrations/017_therapist_links.sql
migrations/018_crisis_events.sql
migrations/019_crisis_suppress.sql
```

---

### 14. Suggested Phase 3 implementation checklist

1. **Schema** — provenance columns + audit table; run `db:push` or add `013_*.sql`.
2. **`shared/behavior/carePlanPatch.ts`** — map `interventionId` → `goalText` template (deterministic strings, not LLM).
3. **Storage** — `appendCarePlanItems(childId, items)` without delete; `insertCarePlanAuditEvent(...)`.
4. **Route** — `POST /api/care-plan/apply-recommendations` with ownership checks.
5. **Tests** — patch append, idempotency, wrong-child rejection, audit content.
6. **UI** — minimal “Added to care plan” confirmation on Overview.

---

### 15. What not to do next

- Add pattern types without care plan + completion coupling
- Polish Recharts / analytics before adherence exists
- Build therapist UI before caregiver loop closes
- Route `aiSummary` or any LLM output into `PATTERN_INTERVENTION_MAP`
- Use `POST /api/care-plan/items` full replace for automated patches (destructive)

---


## What ships in this repo

| Surface | Route(s) | Purpose |
| --------|----------|---------|
| **Home** | `/` | Marketing/entry, branding, auth CTAs |
| **Auth** | `/login`, `/signup`, `/forgot-password`, `/reset-password` | Caregiver account create/sign-in and password recovery |
| **Onboarding** | `/welcome` | First-run child profile + consent; blocked until complete |
| **Child tablet** | `/child` | AAC Talk / Learn / Play; events + optional cloned TTS |
| **Skill assessment** | `/assessment` | Six-domain ABA questionnaire → support tier + complexity |
| **Caregiver dashboard** | `/dashboard/*` | Overview, config, logs, ABC, diagnose, visit packet, account, adaptive, voice analytics |
| **Therapist** | `/dashboard/therapist`, `/dashboard/therapist/accept` | Invite accept + read-only linked-child clinical summary |
| **Dev only** | `/dashboard/test-inbox` | Mailgun test inbox when `import.meta.env.DEV` |

Protected routes use **`ProtectedRoute`**: unauthenticated → `/login`; caregiver onboarding incomplete or no child → `/welcome`; therapists are routed to `/dashboard/therapist`.

For a deeper module-by-module contract (inputs/outputs/owns), see **[ARCHITECTURE.md — Component Registry](./ARCHITECTURE.md#component-registry)**.

---

## Functional components

AuXel is organized around **three user roles** (caregiver, child, therapist) plus shared backend services. This section describes what each functional area does in product terms—not every file.

### How people use the product

```
Caregiver signup → /welcome (name child, consent)
    → /assessment (optional but recommended)
    → /dashboard/config (board packs, theme, voice enroll)
    → Launch Tablet (/child) for daily AAC use
    → /dashboard (recommendations, SOS) + /dashboard/abc-log
    → optional invite → therapist reads /dashboard/therapist
```

### Child experience

| Component | What it does | Key files |
|-----------|--------------|-----------|
| **Child Tablet** | Full-screen AAC surface with **Talk** (board packs as native tiles), **Learn** (prompted lessons), and **Play** (recognition game). Emits `tablet_events` / session logs; Mental Health **safety tiles** send a child safety signal to crisis APIs. Speak uses enrolled **cloned voice** when available, else browser TTS. | `client/src/pages/child/ChildTablet.tsx` |
| **AAC board packs** | Frequency-grouped packs (Daily Activities, Feelings, Conversational, Pain Scale, ICU, Mental Health, Simple, Alphabet). Tile taps speak and log `communication_tap` with `boardId`/`tileId`/`kind` validated server-side. Alphabet buffers silently until Message Bar Speak. | `shared/communicationBoards/`, `client/src/components/child/BoardPicker.tsx`, `BoardTileGrid.tsx`, `MessageBar.tsx`, `PainScaleComposer.tsx` |
| **Pronunciation feedback** | After Speak, caregiver/child can confirm or fix how a phrase should sound; fixes feed pronunciation overrides. | `PronunciationFeedback.tsx`, `shared/pronunciation/` |

### Caregiver dashboard

| Component | Route | What it does |
|-----------|-------|--------------|
| **Overview** | `/dashboard` | Landing KPIs, charts, learner-journey next steps, ranked **behavior recommendations** (Add to care plan / Done), and **crisis banner** + caregiver SOS. |
| **Configuration** | `/dashboard/config` | Edit child profile: theme (playful/calm), complexity, sensory prefs, **enabled board packs**, voice consent + **enrollment wizard**, TTS mode/tone, pronunciation overrides, assessment hooks. |
| **Logs** | `/dashboard/analytics` | Paginated session-log table (communication, lesson, game) for the active child. |
| **ABC Log** | `/dashboard/abc-log` | Quick Antecedent–Behavior–Consequence entries with severity/tags; surfaces detected patterns and recommended interventions. |
| **Visit Packet** | `/dashboard/visit-packet` | Printable clinician handoff: profile, assessment (+ optional AI summary), recent logs, ABC pattern summary. |
| **Diagnose** | `/dashboard/diagnose` | **Not a diagnostic tool.** Visit-prep hub: assessment snapshot + per-child checklist (localStorage) and clear clinical disclaimers. |
| **Adaptive Explainability** | `/dashboard/adaptive` | Read-only view of adaptive engine state: cognitive load, UI contract, policy trace, recent adaptive events. |
| **Voice Analytics** | `/dashboard/voice-analytics` | Privacy-safe TTS telemetry (success/fallback, latency to first audio, provider split). No raw speech text/audio. |
| **Account** | `/dashboard/account` | Display name, password change (shared password policy), add child profiles, **invite therapist by email**, sign out. |
| **Crisis Banner** | (Overview) | Color-coded open crisis events with Acknowledge / Escalate / Resolve; polls crisis APIs. |

Dashboard chrome (sidebar, Launch Tablet, mobile nav) lives in `client/src/components/layout/DashboardLayout.tsx`.

### Skill assessment

| Piece | Detail |
|-------|--------|
| **Page** | `/assessment` — multi-step caregiver questionnaire across **6 ABA-aligned domains** |
| **Outputs** | Support tier, recommended complexity, persisted `skill_assessments`; optional LLM narrative when `OPENAI_API_KEY` is set (else deterministic summary) |
| **Downstream** | Informs Learn/Play difficulty, Configuration complexity, Diagnose prep, Visit Packet |
| **Files** | `client/src/pages/assessment/SkillAssessment.tsx`, hooks in `use-skill-assessment` |

### Auth, onboarding & account security

| Component | What it does |
|-----------|--------------|
| **Login / Signup** | Cookie session (`auxel_session`); optional reCAPTCHA v3 + v2; password policy from `shared/passwordPolicy.ts` (12+, max 128, ≥3 of 4 character classes) |
| **Password recovery** | OTP/email flow (`/forgot-password`) and link-based reset (`/reset-password`); reset invalidates all sessions |
| **Onboarding** | `/welcome` creates/names the first child and sets `auxel_onboarding_complete_v1` |
| **Hashing** | **Argon2id** via `server/security/password.ts` (legacy scrypt still verifies during migration) |

### Therapist & crisis (Phase 4)

| Component | What it does |
|-----------|--------------|
| **Therapist invite** | Caregiver invites from Account; invitee accepts at `/dashboard/therapist/accept` and lands on a **read-only** therapist dashboard |
| **Therapist dashboard** | Linked children: adherence, patterns, care plan summary, clinical-packet JSON export |
| **Crisis engine** | Pattern thresholds, recommendation neglect, caregiver SOS, **child safety signals** from Mental Health tiles → email/in-app alerts (`server/crisisEngine.ts`, `server/registerPhase4Routes.ts`) |

### Voice cloning pipeline

| Layer | Role |
|-------|------|
| **Enrollment wizard** | Multi-clip capture in Configuration; clips converted to **WAV** client-side before upload |
| **API proxy** | Express routes enroll/speak/stream/warmup to the voice microservice |
| **Voice service** | FastAPI + Coqui XTTS (`voice-service/`); soundfile-based loaders avoid system FFmpeg/torchcodec |
| **Fallback** | Browser Web Speech if service down or child not enrolled |
| **Docs** | [docs/VOICE.md](./docs/VOICE.md), [docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md) |

### Backend & shared platforms (not separate UIs)

| Area | Responsibility |
|------|----------------|
| **Express API** | Auth, children, tablet/behavior events, recommendations, care plan, crisis, voice proxy, pronunciation |
| **Storage** | Postgres via Drizzle, or in-memory for local/tests; object store for voice samples / mail MIME |
| **Behavior engine** | Pattern detection → intervention map → recommendations → care-plan apply / completion / outcomes (`shared/behavior/`) |
| **Adaptive engine** | Parallel sensory/UI adaptation track (`server/adaptiveEngine.ts`) — complementary to behavior recommendations |
| **Health probes** | `GET /health` on Node; optional voice `/health`; repo script `./healthcheck.sh` for LB/container checks |

---

## Architecture at a glance

```
Browser (React + Vite)
    → HTTP (dev: Vite HMR via Express)
    → Express (API + static in production)
        → Storage (Postgres / Memory) + object store (voice samples)
        → optional VOICE_TTS_SERVICE_URL → FastAPI Coqui XTTS (enroll / speak / stream)
```

Module-by-module contracts (inputs, outputs, ownership boundaries) live in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

---

## Tech stack

| Layer | Choices |
| ----- | -------- |
| **UI** | React 18, Wouter, TanStack Query, Tailwind CSS, Radix UI, Framer Motion (tablet), Recharts (dashboard) |
| **API** | Express, Zod validation, typed routes in `shared/routes.ts` |
| **Data** | Drizzle ORM, Postgres; optional in-memory storage for tests / quick start; object store for voice samples |
| **Voice** | Optional Coqui XTTS v2 FastAPI microservice (`voice-service/`); browser Web Speech fallback |
| **Auth** | HTTP-only cookie `auxel_session`; runtime sessions use Redis when `REDIS_URL` is set, otherwise DB-backed hashed session tokens |
| **Passwords** | Argon2id hashing (`server/security/password.ts`); shared policy in `shared/passwordPolicy.ts` |
| **Tests** | Vitest, MSW (client), scenario tests in `shared/` |

---

## Prerequisites

- **Node.js** 20+ recommended  
- **npm** (bundled with Node)  
- **PostgreSQL** for durable data (Neon, Supabase, or local). Without it, the app still runs with **in-memory** storage (data lost on restart).
- **Optional voice cloning:** Python 3.11 + venv (created by `scripts/start-voice-service.sh`); Apple Silicon uses Metal (MPS).

---

## Quickstart (hosted PostgreSQL)

```bash
git clone <your-fork-or-repo-url>
cd HelpAccessible

cp .env.example .env
# Set DATABASE_URL in .env (from Neon/Supabase or local Postgres)
# Optional voice cloning: set VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080

npm install
npm run db:push    # apply schema (incl. pronunciation_overrides)
npm run dev        # default PORT=3000; override with PORT=5001 npm run dev
```

Open the URL printed in the terminal (typically **`http://localhost:3000`**).

### Optional: Coqui voice service (cloned TTS)

```bash
./scripts/start-voice-service.sh   # http://127.0.0.1:8080 — MPS on Apple Silicon
# Ensure .env has VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080
curl -s http://127.0.0.1:8080/health
# Configuration / tablet will POST /api/voice/warmup so the first Speak isn’t a cold start
```

See [docs/VOICE.md](./docs/VOICE.md) and [docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md).

---

## Environment variables (complete reference)

Copy **`.env.example`** → **`.env`**. Below is the full list used by this codebase.

| Variable | Required? | Role |
| -------- | ---------- | ---- |
| **`DATABASE_URL`** | For real persistence | PostgreSQL connection string. If unset, storage is **in-memory**. |
| **`OPENAI_API_KEY`** | No | Enables LLM-based **assessment analysis**; otherwise a deterministic summary is used. |
| **`RECAPTCHA_SECRET_KEY`** | No | Server-side **reCAPTCHA v3** verification for signup/login. |
| **`VITE_RECAPTCHA_SITE_KEY`** | No | Browser **reCAPTCHA v3** site key (must pair with secret). |
| **`RECAPTCHA_V2_SECRET_KEY`** | No | **reCAPTCHA v2** (checkbox) server secret. |
| **`VITE_RECAPTCHA_V2_SITE_KEY`** | No | **reCAPTCHA v2** site key. |
| **`PUBLIC_APP_URL`** | No | Canonical base URL for **password-reset** links in emails (behind reverse proxies). |
| **`EMAIL_FROM`** | No | **Required to send** password-reset mail (e.g. `AuXel <noreply@your-domain.com>`). |
| **`MAILGUN_API_KEY`** / **`MAILGUN_DOMAIN`** | No | **Mailgun** is the primary provider for password-reset delivery events, inbound test-inbox sync, and stored-message retrieval. |
| **`MAILGUN_WEBHOOK_SIGNING_KEY`** | No | Verifies `/api/webhooks/mailgun/events`. |
| **`MAILGUN_TEST_INBOX_RECIPIENT`** | No | Global inbound mailbox used by `/api/email/test-inbox`. |
| **`SMTP_HOST`** / **`SMTP_URL`** | No | **SMTP** fallback (Node **nodemailer**) if Mailgun is not configured. Use `SMTP_URL` *or* `SMTP_HOST` (+ optional `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`). |
| **`RESEND_API_KEY`** | No | **Resend** fallback if neither Mailgun nor SMTP is configured. |
| **`REDIS_URL`** | No | Optional external Redis. When set: Redis-backed sessions **and** the outbox relay that publishes to Redis Streams (`auxel:events`). When unset: DB sessions; outbox rows can still accumulate in Postgres but **no live event bus**. Local: `docker compose up -d redis` — see [docs/REDIS.md](./docs/REDIS.md). |
| **`OTEL_EXPORTER_OTLP_ENDPOINT`** | No | When set, enables OpenTelemetry preload (OTLP HTTP). Local collector: `http://localhost:4318`. See [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md). |
| **`OTEL_SERVICE_NAME`** | No | Resource `service.name` (default `auxel`). |
| **`OTEL_SDK_DISABLED`** | No | `1` / `true` forces telemetry off even if endpoint is set. |
| **`AUTH_SCHEMA_DUAL_WRITE`** | No | `true` enables fail-closed dual-write of identity tables into schema `auth` (same transaction as `public`). Requires migration `039`. Reads stay on `public`. See [docs/adr/002-auth-schema-dual-write.md](./docs/adr/002-auth-schema-dual-write.md). |
| **`COOKIE_SECURE`** | No | `1` forces Secure session cookies; `0` forces off. Otherwise Secure when `PUBLIC_APP_URL` is `https://` or `NODE_ENV=production`. |
| **`OBJECT_STORE_BUCKET`** | No | Enables S3/R2-style object storage for raw inbound mail, normalized payload copies, and attachments. |
| **`NODE_ENV`** | Automatic | `production` enables `Secure` cookie flag, etc. |
| **`PORT`** | No | HTTP port for the Node app (see `package.json` `dev` script default). |
| **`VOICE_TTS_SERVICE_URL`** | No | Base URL of the **Python Coqui XTTS** service — enroll, speak, stream, warmup. See [docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md). |
| **`JSON_BODY_LIMIT`** | No | Express JSON body size (defaults large enough for multi-clip voice enrollment base64). |
| **`VOICE_DEVICE`** | Voice svc | `auto` \| `cuda` \| `mps` \| `cpu` (set by `scripts/start-voice-service.sh`, default `auto`). |
| **`COQUI_TOS_AGREED`** | Voice svc | Set to `1` for non-interactive Coqui model download (start script sets this). |

If reCAPTCHA vars are **unset**, signup/login still work (development-friendly). For production abuse protection, configure v3 and/or v2.

---

## Database & storage

- **With `DATABASE_URL`:** Drizzle **`npm run db:push`** creates/updates tables including `users`, `sessions`, `password_reset_tokens`, `password_reset_otps` (email OTP, **2‑minute** TTL, `TIMESTAMPTZ` + CHECKs), `child_profiles`, `session_logs`, `prompts`, `skill_assessments`, **`care_plan_items`**, **`tablet_events`**, **`behavior_events`**, outbound email tracking, and provider-backed inbound mail tables (`mail_provider_connections`, `mailboxes`, `mail_sync_cursors`, `mail_messages`, `mail_attachments`).
- **Auth dual-write (transition):** after `035`, apply `migrations/039_auth_schema_dual_write.sql`, set `AUTH_SCHEMA_DUAL_WRITE=true`, then verify with `npm run check:auth-dual-write-consistency` (optional `--sample`). Drift guard: `npm run check:auth-schema-drift`. RFC: [docs/adr/002-auth-schema-dual-write.md](./docs/adr/002-auth-schema-dual-write.md).
- **Raw SQL:** `migrations/003_password_reset_otps.sql` (new installs); **`004_password_reset_otps_upgrade_to_pg_standards.sql`** if you already applied an older `003` without `TIMESTAMPTZ`/constraints.
- **Without `DATABASE_URL`:** `MemoryStorage` — good for CI and quick UI work; **no** durability.
- **Blob storage:** if `OBJECT_STORE_BUCKET` is set, inbound mail raw MIME, normalized payload copies, and attachments are persisted to S3/R2-style storage; otherwise the app falls back to `uploads/object-store/`.

Optional SQL files under **`migrations/`** for operators who prefer raw migrations alongside Drizzle.

---

## Authentication & sessions

- **Signup / login** create a session; **logout** clears it server-side and clears the cookie.
- **Password policy:** at least **12** characters (max **128**), and at least **3 of 4** classes (lower, upper, digit, special) — see `shared/passwordPolicy.ts`.
- **Forgot password** issues a short-lived OTP / reset token (hashed in DB); successful reset **invalidates all sessions** for that user.
- **Account** page: display name, password change, **multiple children** (profiles), therapist invites.
- **Redis option:** set `REDIS_URL` to move runtime session state out of the relational store while keeping the same browser cookie contract.
- **HTTP hardening:** `trust proxy`, Helmet headers, and sensitive-field redaction in API response logs (`server/index.ts`).

Cookies: **httpOnly**, **SameSite=lax**, **Secure** when `NODE_ENV=production`.

### Mail receiving

- **Inbound mail:** Mailgun is the first implemented receiving adapter.
- **Webhooks:** `/api/webhooks/mailgun/events` verifies the provider signature, records delivery events, and persists stored inbound messages into app-owned mailbox/message records.
- **Inbox detail:** `/api/email/test-inbox` now syncs provider metadata into durable DB rows, while raw MIME and normalized message payloads are copied into object storage instead of depending on provider retention forever.

---

## API behavior & limits

- **Health probe:** `GET /health` → `{"status":"ok"}` (JSON). Registered before the SPA fallback in `server/index.ts` and `server/routes.ts`. Use this for load balancers — not `/` (which serves the React app).
- **API namespace:** All JSON APIs live under `/api/*`. Unmatched `/api` paths return JSON 404, never SPA HTML. See `server/routing.test.ts`.
- **Global:** `apiRateLimit` — **300 requests / minute / IP** on `/api/*`.
- **Auth POSTs:** `authRateLimit` — **10 requests / 15 minutes / IP** on signup, login, forgot-password, verify-reset-otp, reset-password.
- **Forgot password:** additionally **3 OTP emails / 10 minutes / email address** to limit abuse.

See **`server/security/rateLimit.ts`** and **`docs/SECURITY.md`**.

---

## Security

Security levels **L1–L4** (transport, authorization, abuse prevention, secret handling), automated checks, and manual protocols are documented in **[docs/SECURITY.md](./docs/SECURITY.md)**.

Host-level topics (antivirus, pen-test process) are in **[docs/OPERATIONS.md](./docs/OPERATIONS.md)**.

---

## Theming & Polka background

- **Themes:** `playful` vs `calm` on the child profile; applied globally via `ThemeSync` and CSS variables (`theme-calm` / `theme-playful` on `<html>`).
- **Polka background:** `client/src/components/PolkaBackground.tsx` + `client/src/index.css` — layered dots, viewport-relative motion, scroll parallax optional.

Tune **`--polka-yellow`**, **`--polka-blue`**, **`--polka-green`** in `client/src/index.css` for palette work.

---

## Branding & logo

The system logo is **`AppLogoMark` / `AppLogoWordmark`** in **`client/src/components/AppLogo.tsx`**, with a matching **`client/public/favicon.svg`**. The old Compass / plain “A” tile has been replaced across Home, Dashboard, and Assessment headers.

---

## Testing

See **[docs/TESTING.md](./docs/TESTING.md)** for the **test pyramid** (unit → property → functional → stress → k6 load), CI tiers, and limits of loop-based vs system testing.

```bash
npm run check   # TypeScript
npm test        # Unit, security, **fast-check property**, functional UI — fast (~2s)
npm run test:stress      # In-process stress: 150k deterministic loops + concurrent Promise.all + memory (skip w/o --expose-gc)
npm run test:stress:gc   # Same with `NODE_OPTIONS=--expose-gc` (enables heap bound test)
npm run test:nightly     # Full unit suite + stress:gc (nightly / pre-prod)
npm run test:all         # `test` + `test:stress` (no GC)
npm run test:watch
# HTTP load (k6): see test/load/README.md — requires running server + session cookie
```

- **~2960+ default tests** including crisis HTTP/UI coverage (`server/crisisRoutes.test.ts`, `server/routing.test.ts`, `CrisisBanner.test.tsx`, `use-crisis-events.test.tsx`).
- **`npm run verify:routes`** — quick regression for `/health` and `/api` JSON routing.
- **`test/stress/`** — deterministic high iteration counts, **async concurrency** (`communication-board.concurrent.test.ts`), optional **heap** test (`communication-board.memory.test.ts` with `--expose-gc`). These complement but do **not** replace **k6** load tests.
- **`test/load/k6-session-logs.js`** — optional **parallel HTTP** load against `POST /api/session-logs` (see `test/load/README.md`).
- **`client/src/pages/child/ChildTablet.functional.test.tsx`** — RTL + MSW; writes **`test-results/frontend-functional-flow.jsonl`** (gitignored).
- **`server/security/hackingAttempts.test.ts`** — “red team” style checks: malformed emails, oversize API query params, IDOR-style `assertOwnsChild`, session/password/token abuse patterns, rate-limit bursts, and `MemoryStorage` lookups with injection-like strings (DB uses parameterized queries; no live penetration of external hosts).
- Client hooks use **MSW** where applicable (`test/setup.ts`).

---

## Manual QA & beta

| Doc | Use |
| --- | --- |
| **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** | End-to-end smoke: auth → profile → tablet → logs → assessment |
| **[docs/VISUAL_QA.md](./docs/VISUAL_QA.md)** | **Route-by-route** visual checklist (logo, layouts, themes) |
| **[docs/BETA_TESTING.md](./docs/BETA_TESTING.md)** | Beta cohort structure and feedback template |

---

## Documentation index

| File | Contents |
| ---- | -------- |
| **README.md** (this file) | Project hub, **functional components** guide, setup, env, security ops |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | System diagram, Component Registry, platform appendix |
| **[CONTRIBUTING.md](./CONTRIBUTING.md)** | Documentation sync requirements when architecture changes |
| **[docs/EVENTS.md](./docs/EVENTS.md)** | Redis Streams domain events, transactional outbox, consumer contracts |
| **[docs/REDIS.md](./docs/REDIS.md)** | Redis hosting by stage: Docker (dev) → Upstash (beta) → ElastiCache (scale) |
| **[docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md)** | OpenTelemetry, Prometheus/Tempo/Grafana, local HTTPS via Caddy |
| **[docs/OBSERVABILITY_BEHAVIOR.md](./docs/OBSERVABILITY_BEHAVIOR.md)** | Behavioral learning observability gaps vs Grafana dashboards |
| **[docs/BEHAVIORAL_LEARNING.md](./docs/BEHAVIORAL_LEARNING.md)** | Closed-loop behavioral learning map (events → outcomes → crisis) |
| **[docs/GOVERNANCE.md](./docs/GOVERNANCE.md)** | Ownership, RFC classes, DB privileges, contracts, extraction gates |
| **[docs/SERVICE_BOUNDARIES.md](./docs/SERVICE_BOUNDARIES.md)** | Reserved schemas / NOLOGIN roles (no table moves yet) |
| **[docs/ML_PLATFORM.md](./docs/ML_PLATFORM.md)** | Offline ML warehouse scaffold (`mlplatform` schema + Python package); [ADR 001](./docs/adr/001-mlplatform-schema-objects.md) |
| **[docs/SERVICE_CI.md](./docs/SERVICE_CI.md)** | Per-service CI template + privilege-guard |
| **[docs/SERVICE_CONTRACTS.md](./docs/SERVICE_CONTRACTS.md)** | Zod → JSON Schema contracts (floor + refine caveats) |
| **[docs/TESTING.md](./docs/TESTING.md)** | Vitest commands, stress suite, functional logs |
| **[docs/VOICE.md](./docs/VOICE.md)** | Voice enrollment wizard, TTS modes, prepare-speakable, warmup, `VOICE_TTS_SERVICE_URL` proxy |
| **[docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md)** | Coqui XTTS v2 microservice (MPS/CUDA), enroll latents, ops |
| **[docs/VOICE_ELITE.md](./docs/VOICE_ELITE.md)** | Streaming TTS, prosody, latent cache, scaling notes |
| **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** | Integration contract & smoke checklist |
| **[docs/SECURITY.md](./docs/SECURITY.md)** | Security levels & verification |
| **[docs/OPERATIONS.md](./docs/OPERATIONS.md)** | Host security, pen tests, safety ops |
| **[docs/BETA_TESTING.md](./docs/BETA_TESTING.md)** | Beta protocol |
| **[docs/VISUAL_QA.md](./docs/VISUAL_QA.md)** | Visual regression checklist |
| **[docs/RESEARCH_ROADMAP.md](./docs/RESEARCH_ROADMAP.md)** | Research & innovation backlog |
| **[docs/BACKLOG.md](./docs/BACKLOG.md)** | AUX / TODO completion matrix |

---

## Project structure

```
HelpAccessible/
├── client/                 # React app (Vite root)
│   ├── public/             # favicon.svg, static assets
│   └── src/
│       ├── components/     # AppLogo, PolkaBackground, child boards, voice wizard, UI
│       ├── hooks/
│       ├── lib/            # voiceTts, enrollmentClipQuality, aacTileIcons, …
│       └── pages/
├── server/                 # Express, routes, storage, security, pronunciation/, voice*
├── shared/                 # Drizzle schema, routes, config, tests
│   ├── behavior/           # Pattern taxonomy, detection, intervention rules, recommendations
│   ├── communicationBoards/  # AAC board pack registry, phrases, validation
│   └── pronunciation/      # Layered prepareSpeakableText + seed exceptions
├── voice-service/          # FastAPI + Coqui XTTS (enroll / synthesize / stream / warmup)
├── scripts/                # start-voice-service.sh, operator scripts
├── healthcheck.sh          # Probe Node (+ optional voice) /health for LB/containers
├── migrations/             # SQL (incl. 030_pronunciation_overrides)
├── test/                   # Vitest setup (MSW, etc.)
├── docs/                   # Deep-dive documentation
├── drizzle.config.ts
├── vite.config.ts
└── package.json
```

---

## Common commands

```bash
npm run dev        # Dev server + Vite (see package.json for PORT)
./scripts/start-voice-service.sh  # Optional Coqui XTTS on :8080
./healthcheck.sh   # Probe Node /health (and voice when configured)
npm run check      # TypeScript
npm test           # Full Vitest suite
npm run verify:routes  # /health + /api routing regression
npm run test:watch
npm run db:push    # Push Drizzle schema to Postgres
npm run build      # Production bundle (client + server)
npm start          # Rebuilds via prestart, then runs dist/index.cjs
```

---

## Troubleshooting

| Symptom | What to check |
| --------|---------------|
| **`/health` or `/api` returns HTML** | Stale production bundle or wrong process on the port. Run `npx kill-port 3000 && npm run build && npm start`, then `curl -i http://localhost:3000/health` — expect `Content-Type: application/json`. `npm start` runs `prestart` (rebuild) automatically. |
| **“Failed to fetch”** | `npm run dev` running; correct origin; no mixed-content blocking HTTPS API from HTTP page. |
| **Port in use** | `PORT=5001 npm run dev` (or any free port). |
| **localhost refused to connect** | No server running — start `npm run dev` or `npm start` and keep the terminal open. |
| **DB errors** | `DATABASE_URL` correct; database reachable; `npm run db:push` run once. |
| **Voice enroll “request entity too large”** | Restart Node after pull — Express JSON limit must cover base64 clips (`server/index.ts`). |
| **Cloned voice slow / silent first Speak** | Start `./scripts/start-voice-service.sh`, set `VOICE_TTS_SERVICE_URL`, open Configuration (warmup) or wait for tablet warmup; `curl :8080/health` should show `model_loaded: true`. |
| **Redirect to `/login`** | Session expired or cookie blocked; sign in again. |
| **401 spam in logs when logged out** | Expected for `/api/auth/me` — client treats as signed-out; see INTEGRATION. |
| **Password reset email missing** | Set **`EMAIL_FROM`** plus **Mailgun** (`MAILGUN_API_KEY`, `MAILGUN_DOMAIN`) or an SMTP / Resend fallback. In **development**, if mail isn’t configured, the **OTP is printed in the server console**. |

---

## Production build & run

```bash
npm start          # prestart runs npm run build, then node --import ./dist/instrumentation.cjs dist/index.cjs
# or explicitly:
npm run build && NODE_ENV=production node --import ./dist/instrumentation.cjs --env-file=.env dist/index.cjs
```

**Docker (Compose profile `app`):**

```bash
docker compose --profile app build app
# Needs DATABASE_URL + PUBLIC_APP_URL=https://… in `.env` — see docs/OPERATIONS.md
docker compose --profile app up -d app
curl -sS http://127.0.0.1:3000/health
```

**Verify routing after deploy:**

```bash
curl -i http://localhost:3000/health    # 200 application/json
curl -i http://localhost:3000/api         # 404 application/json (not HTML)
curl -i http://localhost:3000/            # 200 text/html (SPA)
```

Serve behind HTTPS termination at your reverse proxy (local: Caddy in Compose — [docs/OBSERVABILITY.md](./docs/OBSERVABILITY.md)). Production **refuses to start** without **`PUBLIC_APP_URL=https://…`** and Secure cookies ([`server/security/transportPolicy.ts`](./server/security/transportPolicy.ts)); Node binds **`127.0.0.1`** by default (`LISTEN_HOST` to override; Compose app sets `0.0.0.0` + `ALLOW_PUBLIC_BIND=1`). Also set **`NODE_ENV=production`**, **`DATABASE_URL`**, and secrets.

---

## License

MIT (see **package.json** / repository policy).

---

*Last expanded: native AAC tile boards, Coqui XTTS enrollment/warmup/MPS, pronunciation overrides, Voice Analytics TTFA, ARCHITECTURE.md refresh, and behavioral closed-loop roadmap.*
