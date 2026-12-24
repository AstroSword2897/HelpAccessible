# Behavioral Learning Module — End-to-End Analysis

Read-only map of the shipped closed loop (events → patterns → recommendations → care plan → outcomes → crisis/adaptive). This document does **not** authorize refactors. **Inventory snapshot** (folder blast radius, coupling): [BEHAVIORAL_LEARNING_NOTES.md](./BEHAVIORAL_LEARNING_NOTES.md). Ownership and extraction rules: [GOVERNANCE.md](./GOVERNANCE.md). Metrics/Grafana gap: [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md). Evidence citations: [behavior-evidence-map.md](./behavior-evidence-map.md). Component contracts: [ARCHITECTURE.md](../ARCHITECTURE.md) (§ L3–L4, Platform overview § Key data flows).

**Guarantees:** Recommendation ranking is deterministic TypeScript (no LLM). Function hypotheses from the learner journey are never `confirmed: true`. Adaptive UI adaptation is a **parallel** event-sourced track — not the recommendation audit trail.

---

## End-to-end workflow

```text
[Child tablet]  useTabletEvents → localStorage queue → flush ~2s → POST /api/tablet/events
[Caregiver UI]  AbcLog | Overview | CrisisBanner | AdaptiveExplainability | Visit Packet
        │
        ▼ HTTP + cookie auxel_session + assertOwnsChild (caregiver) / therapist link checks
[Express]
  POST /api/tablet/events
       → validateTabletEventPayload (shared/communicationBoards)
       → tablet_events (client_event_id UNIQUE)
       → outbox communication_tap.logged.v1 (taps only)
       → optional POST /api/crisis/child-signal (Mental Health safety tile kinds)

  POST /api/behavior-events
       → behavior_events
       → outbox behavior_event.created.v1
       → applyAdaptiveEvent(SENSORY_OVERLOAD_DETECTED) best-effort (log on fail; ABC write still succeeds)
       → evaluateCrisisTriggers async / best-effort

  GET  /api/behavior/recommendations?childId=&windowDays=
       → loadBehaviorRecommendations (server/behaviorPhase3.ts)
       → buildRecommendationEngineContext (adherence7d, lastCompletedAtByIntervention, cooldowns)
       → runBehaviorPipelineCached (Redis optional; default windowDays=28, usePatternRegistry=true)
       → shared/behavior/engine/pipeline.ts
            B1 window → B2 match → B3 score → B4 infer → B6 recommend → B7 adverse check

  POST /api/care-plan/apply-recommendations
       → applyRecommendationsWithAudit (behaviorAuditService)
       → care_plan_items append (non-destructive) + outcome_snapshots (atomic)

  POST /api/behavior/interventions/complete
       → intervention_completions (feeds cooldown / adherence on next recompute)

  GET  /api/behavior/outcomes | /api/behavior/journey
  GET  /api/adaptive/state | history    POST /api/adaptive/event
  POST /api/crisis/sos | child-signal   GET /api/crisis/events
  POST /api/crisis/events/:id/{acknowledge,escalate,resolve,viewed}
        │
        ├─ Outbox relay ~2s (OUTBOX_RELAY_INTERVAL_MS=2000) → Redis Streams auxel:events
        ├─ Crisis sweep every 6h (runCrisisSweep)
        └─ Crisis email retry every 5m (retryFailedCrisisEmails; backoff [0, 60s, 5m, 30m])
```

Job intervals are the literal values in [`server/index.ts`](../server/index.ts).

**Default analytics window:** 28 days (`DEFAULT_ANALYTICS_CONFIG.windowDays` / `loadBehaviorRecommendations(..., 28)`).

---

## Pipeline stages (B1–B7)

Implemented in [`shared/behavior/engine/pipeline.ts`](../shared/behavior/engine/pipeline.ts) via `runBehaviorPipeline`.

| Stage | Code | What it does |
|-------|------|----------------|
| **B1 Window** | `computeWindowBounds` (`windowing.ts`) | Split events into recent vs prior half-windows over `windowDays` (default 28). |
| **B2 Match** | `computePatternMetrics` + `detectPatternsWithRegistry` | Build metrics from ABC + tablet events; fire heuristics; resolve conflicts; **cap 10** patterns. |
| **B3 Score** | `scorePatterns` | Attach engine confidence / severity / evidence metadata; optional outcome feedback. |
| **B4 Infer** | `generateInferences` | Rule-based narratives R1–R7 (R5–R7 gated unless `inferenceRulesPhase4b`); max **4** inferences. |
| **B6 Recommend** | `evaluateInterventionRecommendations` | Map patterns → catalog interventions; apply cooldown / contraindication / blocked-by-pattern / merge. |
| **B7 Adverse** | `detectPossibleAdverse` | Flag possible adverse trend when high-severity count rises after recent completions. |

**Registry vs legacy matchers** (`engine/matchers/registry.ts`): when `usePatternRegistry=true` (API default), dedicated matchers run for `SEVERITY_RISING`, A→B correlation (+ escalating), `LOW_RECOVERY_RATE`, `ENGAGEMENT_GAP`; remaining taxonomy IDs still come from legacy `detectBehaviorPatterns`. Equivalence tests: `matchers.equivalence.test.ts`, golden master: `pipeline.golden.test.ts`.

Server cache: [`server/behaviorPipelineCache.ts`](../server/behaviorPipelineCache.ts) keys by `(childId, behaviorDataRevision, windowDays, dimensions hash)` — not only `max(occurredAt)`. Invalidate on ABC/tablet/apply/complete/profile writes; revision bump is the SoT identity.

---

## Pattern taxonomy (10 IDs)

Source: [`shared/behavior/patternTaxonomy.ts`](../shared/behavior/patternTaxonomy.ts). Severities: `info` | `watch` | `action`.

| Pattern ID | Category | Label |
|------------|----------|-------|
| `A_B_HIGH_CORRELATION` | trigger | Same before-and-behavior entry logged repeatedly (descriptive; no order or function is checked) |
| `A_B_HIGH_CORRELATION_ESCALATING` | trigger | Same before-and-behavior entry logged repeatedly, often rated high |
| `SEVERITY_RISING` | severity | Rising high-severity frequency |
| `SEVERITY_EASING` | severity | Easing high-severity frequency |
| `HIGH_CONTEXT_TAG_LOAD` | trigger | Context tag linked to intensity |
| `LOW_RECOVERY_RATE` | regulation | Talk use after logged hard moments (abstains with no Talk channel; not a measure of recovery) |
| `HIGH_PROMPT_DEPENDENCY` | learning | Lessons started more than completed |
| `ENGAGEMENT_GAP` | engagement | ABC logged without tablet communication |
| `ENGAGEMENT_STEADY` | engagement | Steady Talk use on the tablet |
| `REGULATION_REQUESTS_FREQUENT` | regulation | Calm break opened often (counted per opening) |
| `SUPPORT_REQUESTS_FREQUENT` | engagement | Help, Break, More time or Stop asked for on Talk at least 3 times (V1-18) |

Since `blm-ruleset-3`, a pattern below its own sample threshold is held back and the pipeline warns `INSUFFICIENT_SAMPLE`, and loaders read 2 × the window for trend metrics. See [BLM_MEASUREMENT_FIXES.md](behavior/BLM_MEASUREMENT_FIXES.md).

**Legacy aliases** (historical snapshots): `A_B_ESCAPE_LOOP` → `A_B_HIGH_CORRELATION`; `A_B_ESCAPE_LOOP_ESCALATING` → `A_B_HIGH_CORRELATION_ESCALATING`.

**Conflicts** ([`conflicts.ts`](../shared/behavior/conflicts.ts)) — loser dropped when both fire:

| Pair | Winner |
|------|--------|
| `ENGAGEMENT_STEADY` vs `HIGH_PROMPT_DEPENDENCY` | `HIGH_PROMPT_DEPENDENCY` |
| `SEVERITY_EASING` vs `HIGH_CONTEXT_TAG_LOAD` | `HIGH_CONTEXT_TAG_LOAD` |
| `SEVERITY_EASING` vs `SEVERITY_RISING` | `SEVERITY_RISING` |
| `ENGAGEMENT_STEADY` vs `ENGAGEMENT_GAP` | `ENGAGEMENT_GAP` |

**Tunable thresholds** ([`analytics/config.ts`](../shared/behavior/analytics/config.ts)): e.g. `severityRateDelta=0.05`, `escalatingHighSeverityFraction=0.3`, `recoveryRateThreshold=0.5`, `maxRecoveryWindowMs=24h`, `confidenceReferenceScale=20`.

---

## Intervention catalog (10 IDs)

Source: [`shared/behavior/interventionCatalog.ts`](../shared/behavior/interventionCatalog.ts). Mapping + priority/cooldown: [`interventionRules.ts`](../shared/behavior/interventionRules.ts) (`PATTERN_INTERVENTION_MAP`).

| Intervention ID | Caregiver title | Default deep link |
|-----------------|-----------------|-------------------|
| `PRE_TRANSITION_VISUAL_SCHEDULE` | Show what's coming before a change | `/dashboard/config` |
| `REDUCE_TABLET_COMPLEXITY` | Show fewer choices on the tablet for now | `/dashboard/config` |
| `PRACTICE_COMMUNICATION_PHRASES` | Practice Talk phrases on the tablet | `/child` |
| `START_SHORT_LEARN_LESSON` | Finish one short Learn lesson | `/child` |
| `ENABLE_REGULATION_MODE` | Offer the calm break on the tablet | `/child` |
| `PREPARE_QUIET_SPACE` | Set up a quiet spot | `/dashboard/abc-log` |
| `LOG_ABC_WITH_CONTEXT_TAGS` | Log the next hard moment, with tags | `/dashboard/abc-log` |
| `REVIEW_SENSORY_ENVIRONMENT` | Check noise, light, and what's being asked | `/dashboard/config` |
| `CELEBRATE_STEADY_COMMUNICATION` | Praise Talk use | `/child` |
| `PAIR_ESCAPE_LOOP_WITH_REQUESTING` | Practice asking for a break before hard moments | `/child` |

Example gates: `SEVERITY_RISING` → `REDUCE_TABLET_COMPLEXITY` contraindicates `START_SHORT_LEARN_LESSON`; cooldowns are per-intervention hours from `lastCompletedAtByIntervention` in engine context.

**Caregiver wording (owner decision, 2026-10-27).** Everything a caregiver reads about a suggestion is in plain words:
the title, the action, the goal, the reason and the status. No "antecedent", "escape behavior", "regulation mode",
"adherence" or pattern ids.
- **Goals:** goal text is version 1.1.0 (`GOAL_TEXT_VERSION`). Goals saved under 1.0.0 still hold the old wording.
  `currentGoalText` shows them in the new wording, and the stored record is not rewritten. A goal the caregiver
  typed is shown as typed.
- **Why we suggest this:** names each pattern behind the idea with `PATTERN_PLAIN_NAMES`
  (`shared/behavior/patternTaxonomy.ts`). These are the same names the crisis alerts and the ABC Log use.
- **Progress line:** says "You marked N of these M ideas done in the last 7 days". It counts only the ideas shown on
  the page, not ones hidden by the sign-off gate (auditor finding F10).
- **Unsigned rules outside production:** labelled "Not yet checked by a behavior specialist".
- **Clinical review:** the BCBA reviews the new goal wording in the sign-off packet (`npm run blm:signoff-packet`).
  The rule fingerprint is unchanged, because wording is not a rule.

Care-plan write path: [`carePlanPatch.ts`](../shared/behavior/carePlanPatch.ts) → append-only goals with `interventionId` / `sourcePatternId` / digest; applied via [`server/behaviorAuditService.ts`](../server/behaviorAuditService.ts) with idempotency key.

---

## Event inventory

### Tablet (`shared/schema.ts` — `tabletEventTypeSchema`)

Persisted in `tablet_events`. Ingest: **`POST /api/tablet/events`** (batch 1–50; `clientEventId` required; duplicate → `deduped`). List: **`GET /api/tablet/events`**. Registrar: `registerSessionTabletRoutes`. Client: `use-tablet-events` (offline queue ~2s flush).

| Type | Notes |
|------|--------|
| `communication_tap` | AAC tile; payload validated via `validateTabletEventPayload`; outbox `communication_tap.logged.v1` |
| `mode_switch` | Tablet Talk/Learn/Play (etc.) mode change |
| `prompt_started` / `prompt_answered` / `prompt_completed` | Learn path |
| `game_started` / `game_completed` | Play path |
| `voice_playback_requested` | TTS request |
| `regulation_enter_requested` / `regulation_exit_requested` | Regulation mode |
| `asl_opened` | ASL board |

Constraint: `client_event_id` UNIQUE — migration `034_tablet_events_client_event_id_unique.sql`.

### ABC / behavior

Table `behavior_events` columns (Drizzle):

| Column | Type / notes |
|--------|----------------|
| `child_id` | FK-scoped child |
| `antecedent`, `behavior`, `consequence` | Required text (ABC) |
| `severity` | `low` \| `medium` \| `high` (default `medium`) |
| `context_tags` | `string[]` JSONB |
| `notes` | optional |
| `duration_ms`, `ended_at` | optional episode timing |
| `setting_familiarity`, `person_familiarity` | familiarity enums (default `known`) |
| `analysis_period` | `baseline` \| `intervention` (default `intervention`) |
| `occurred_at` | event time (indexed) |

**When it happened (D-14, 2026-10-27).** `occurred_at` is the time the moment happened, not when it was typed.

**Problem:** the ABC form always sent the time of saving, so a moment logged that evening was filed hours late. That
moved it in the list and could shift it into the wrong pattern window. The server accepted any date, including one in
the future or years old.

**Form:** the form asks "When did it happen?", defaulting to now. It offers a "1 hour ago" shortcut and a date-time
field.

**Accepted range:** the server accepts a time no more than 5 minutes ahead of its clock (device clock drift) and no
older than 90 days (the longest pattern window `GET /api/behavior-events/patterns` offers; an older moment could never
count toward a pattern). Outside that range the entry is refused with 400 and a plain message, and nothing is stored.

**One rule:** both sides check through the same rule, `abcOccurredAtProblem` in `shared/routes.ts`. The form shows the
message before sending. A failed save says "Entry not saved" and keeps what the caregiver typed. The 90-day limit is
adjustable by the owner.

### Analysis-period and measurement rules

- Caregiver recommendations analyze `intervention` ABC observations only. `baseline` observations are counted
  separately and never increase pattern confidence or make an intervention eligible.
- A baseline is descriptive context, not proof of causation. AuXel does not claim pre/post improvement until a
  future comparison can account for observation opportunities and comparable collection conditions.
- `skillState` may add contextual journey inferences when those rules are enabled. It does not select, rank, or
  authorize BLM recommendations.
- Prompt level is measured only when a tablet event explicitly records `full`, `partial`, `gesture`, or
  `independent`. A missing or unrecognized value is `unknown`; it is never treated as independent performance.
  The five counts are returned in `measurementQuality.promptLevelObservations` for review.
- The pipeline abstains when its loaded history was truncated or when the active window contains no valid
  intervention observations. An abstention returns no patterns or recommendations and includes machine-readable
  reason codes in `measurementQuality.abstentionReasons`.
- Counts in `measurementQuality` include valid timestamps inside the active window. Rows outside the window and
  malformed timestamps cannot satisfy the observation requirement.

Outbox: `behavior_event.created.v1` — payload field `observedBehavior` maps from DB column `behavior`.

Create/list: `POST`/`GET` `/api/behavior-events`. Patterns summary: `GET /api/behavior-events/patterns`.

### Adaptive (`shared/adaptive/events.ts`)

Event types (13): `BASELINE_INITIALIZED`, `SESSION_STARTED`, `COMMUNICATION_SUCCEEDED`, `VOICE_PLAYBACK_REQUESTED`, `PROMPT_STARTED`, `PROMPT_COMPLETED`, `GAME_STARTED`, `GAME_COMPLETED`, `MODE_SWITCH_REQUESTED`, `REGULATION_ENTER_REQUESTED`, `REGULATION_EXIT_REQUESTED`, `SENSORY_OVERLOAD_DETECTED`, `STABILITY_SIGNAL_RECORDED`.

Persisted: `adaptive_state_snapshots` (unique `(childId, sequenceNumber)`), `adaptive_audit_events` (unique `eventId` — migration `033`). Apply path: `storage.createAdaptiveStateTransition` with `pg_advisory_xact_lock(childId)` / Memory per-child queue. Server adapter: `server/adaptiveEngine.ts`. Routes: `GET /api/adaptive/state`, `GET /api/adaptive/history`, `POST /api/adaptive/event` (`registerAdaptiveRoutes`).

ABC create may emit `SENSORY_OVERLOAD_DETECTED` without failing the ABC write if adaptive apply errors.

### Domain outbox / Redis (`shared/events/schemas.ts`)

| `type` | When | Producer |
|--------|------|----------|
| `communication_tap.logged.v1` | Validated Talk tile tap ingested | tablet ingest |
| `behavior_event.created.v1` | ABC created | behavior create |
| `crisis.fired.v1` | New crisis event persisted | crisis engine |

Envelope: `{ type, eventId (UUID), occurredAt, childId, payload }`. Stream: Redis key `auxel:events` (prefixable); entry field **`json` only**. Relay: `server/events/outboxRelay.ts` claiming `outbox_events` (`FOR UPDATE SKIP LOCKED`). Details: [EVENTS.md](./EVENTS.md). Without `REDIS_URL`, rows accumulate; APIs still succeed (dual-path until Phase 6 stream consumers).

### Crisis

Triggers (`CrisisTriggerType`): `pattern_threshold`, `caregiver_sos`, `recommendation_neglect`, `child_safety_signal`.

Suppression cooldowns (hours) in [`crisisEngine.ts`](../server/crisisEngine.ts): pattern_threshold **72**, caregiver_sos **24**, recommendation_neglect **48**, child_safety_signal **12**.

| Route | Role |
|-------|------|
| `POST /api/crisis/sos` | Caregiver SOS |
| `POST /api/crisis/child-signal` | Tablet Mental Health safety tile (kind resolved **server-side** from AAC registry) |
| `GET /api/crisis/events` | List (CrisisBanner polls ~60s) |
| `GET /api/crisis/health` | Health |
| `POST /api/crisis/events/:id/acknowledge` | Transition → `acknowledged` |
| `POST /api/crisis/events/:id/escalate` | → `escalated` |
| `POST /api/crisis/events/:id/resolve` | → `resolved` |
| `POST /api/crisis/events/:id/viewed` | Mark viewed |

Tables: `crisis_events`, `crisis_alert_deliveries`, `crisis_suppression_rules`, `crisis_signal_snapshots`. Delivery: `crisisAlerts.ts` + Mailgun-only `crisisEmail.ts` (requires `EMAIL_FROM` + Mailgun). Copy: `shared/behavior/crisisCopy.ts`, `crisisDeliveryCopy.ts`. Registrar: `registerPhase4Routes.ts`.

---

## Tables (current home: `public`)

| Domain | Tables | Migrations (representative) |
|--------|--------|------------------------------|
| Learning core | `behavior_events`, `tablet_events`, `care_plan_items`, `intervention_completions`, `outcome_snapshots` | `011`–`015`, `012`, `020`, `021`, `026`, `034` |
| Journey | `learner_profile`, `skill_targets`, `skill_session_logs` | `023`–`025` |
| Adaptive | `adaptive_state_snapshots`, `adaptive_audit_events` | `007`, `033` |
| Crisis | `crisis_events`, `crisis_alert_deliveries`, `crisis_suppression_rules`, `crisis_signal_snapshots` | `018`, `019`, `028`, `029` |
| Plumbing | `outbox_events` | `031`, `032` |

Schema declarations: [`shared/schema.ts`](../shared/schema.ts). Storage: [`server/storage/db/behavior.ts`](../server/storage/db/behavior.ts) + [`memory/behavior.ts`](../server/storage/memory/behavior.ts); adaptive: `storage/{db,memory}/adaptive.ts`. Reserved empty service schemas (no table moves yet): [SERVICE_BOUNDARIES.md](./SERVICE_BOUNDARIES.md).

**Care plan item provenance columns:** `intervention_id`, `source_pattern_id`, `source_rule_id`, `applied_at`, `source` (`manual` vs recommendation apply).

**Outcome snapshot fields:** `window_days`, `pattern_ids`, `severity_counts` `{low,medium,high}`, `abc_event_count`, `recommendation_ids`, `adherence_7d`.

---

## API routes (exact)

Contracts live in [`shared/routes.ts`](../shared/routes.ts) (`api.behaviorEvents`, `behaviorRecommendations`, `applyRecommendations`, …). Wire Zod for Phase 3/4: `shared/behavior/phase3Schemas.ts`, `phase4Schemas.ts`. HTTP OpenAPI-ish fixtures: `contracts/http/behaviorRecommendations.schema.json`, `crisisEventListResponse.schema.json`.

| Method | Path | Registrar | Handler / notes |
|--------|------|-----------|-----------------|
| GET | `/api/behavior-events` | `registerBehaviorRoutes` | List by `childId` (+ optional severity) |
| POST | `/api/behavior-events` | same | Create ABC; side effects adaptive + crisis |
| GET | `/api/behavior-events/patterns` | same | Pattern summary (`behaviorPatternSummarySchema`) |
| GET | `/api/behavior/recommendations` | same | `loadBehaviorRecommendations` → `behaviorRecommendationsSchema` |
| GET | `/api/behavior/journey` | same | `assessLearnerJourney` / `journeyEngine` |
| GET | `/api/behavior/outcomes` | same | Adherence + frequency/regulation trends |
| POST | `/api/care-plan/apply-recommendations` | same | Idempotent apply + audit |
| POST | `/api/behavior/interventions/complete` | same | Record completion |
| GET/POST | `/api/care-plan/items` | same | Manual care-plan CRUD |
| POST | `/api/tablet/events` | `registerSessionTabletRoutes` | Batch ingest (max 50) |
| GET | `/api/tablet/events` | same | List |
| GET | `/api/adaptive/state` | `registerAdaptiveRoutes` | Read model |
| GET | `/api/adaptive/history` | same | History |
| POST | `/api/adaptive/event` | same | Apply envelope |
| * | `/api/crisis/*`, `/api/therapist/*` | `registerPhase4Routes` | Crisis + therapist read APIs |

Auth: caregiver session + `assertOwnsChild` on child-scoped routes; therapist routes use `requireTherapist` + `assertTherapistAccessToChild`.

---

## Modules (file map)

| Concern | Paths |
|---------|--------|
| Pipeline | `shared/behavior/engine/pipeline.ts`, `types.ts`, `index.ts`, `scorePatterns.ts`, `outcomeCalibration.ts`, `evidenceMeta.ts`, `matchers/*`, `fixtures/*` |
| Detection | `patternDetection.ts`, `patternTaxonomy.ts`, `windowing.ts`, `normalize.ts`, `severityScope.ts`, `recoveryConfidence.ts`, `conflicts.ts`, `analytics/*` |
| Recommendations | `recommendations.ts`, `interventionCatalog.ts`, `interventionRules.ts`, `carePlanPatch.ts`, `outcomes.ts`, `inferenceEngine.ts` |
| Journey | `shared/behavior/journey/{index,types,skillState,progression,functionHypothesis,feedback}.ts` → `server/journeyEngine.ts` |
| Crisis copy | `crisisCopy.ts`, `crisisDeliveryCopy.ts`, `phase4Schemas.ts` |
| Server orchestration | `behaviorPhase3.ts`, `behaviorPipelineCache.ts`, `behaviorAuditService.ts`, `adaptiveEngine.ts`, `crisisEngine.ts`, `crisisAlerts.ts`, `crisisEmail.ts`, `phase4Middleware.ts` |
| Routes | `server/routes/registerBehaviorRoutes.ts`, `registerAdaptiveRoutes.ts`, `registerSessionTabletRoutes.ts`, `registerPhase4Routes.ts` |
| Events | `server/events/outboxEnvelopes.ts`, `outboxRelay.ts`; `shared/events/*` |
| Storage | `server/storage/{db,memory}/behavior.ts`, `adaptive.ts` |
| Facade | `shared/behaviorPatterns.ts` (summary helpers used by Visit Packet / patterns API) |

---

## Background jobs

| Job | Interval | Entry | Purpose |
|-----|----------|-------|---------|
| Outbox relay | ~2s (`OUTBOX_RELAY_INTERVAL_MS`) | `startOutboxRelay` | Publish unpublished `outbox_events` → Redis Streams |
| Crisis sweep | 6 hours | `runCrisisSweep` | Re-evaluate open triggers per child |
| Crisis email retry | 5 minutes | `retryFailedCrisisEmails` | Backoff delivery `[0, 60s, 5m, 30m]` |
| Session cleanup | 1 hour | `deleteExpiredSessions` | Expire stale sessions (platform; not behavior-specific) |

Started once via `globalThis.__auxelCronsStarted` in `server/index.ts`.

---

## Client

| Hook | File | Primary API |
|------|------|-------------|
| `useBehaviorEvents` / create mutation | `use-behavior-events.ts` | `/api/behavior-events` (invalidates patterns + recommendations) |
| `useBehaviorPatterns` | `use-behavior-patterns.ts` | `/api/behavior-events/patterns` |
| `useBehaviorRecommendations` | `use-behavior-recommendations.ts` | `/api/behavior/recommendations` |
| `useBehaviorOutcomes` / apply / complete | `use-behavior-phase3.ts` | outcomes + care-plan apply + intervention complete |
| `useLearnerJourney` | `use-learner-journey.ts` | `/api/behavior/journey` |
| `useCrisisEvents` | `use-crisis-events.ts` | `/api/crisis/events` + transitions (~60s poll) |
| `useAdaptiveState` | `use-adaptive-state.ts` | `/api/adaptive/state` (+ history / apply) |
| `useTabletEvents` | `use-tablet-events.ts` | offline queue → `POST /api/tablet/events` |
| `useTabletEventsList` | `use-tablet-events-list.ts` | `GET /api/tablet/events` |
| `useChildSafetySignal` | `use-child-safety-signal.ts` | `POST /api/crisis/child-signal` |

| Surface | Path | Role |
|---------|------|------|
| AbcLog | `client/src/pages/dashboard/AbcLog.tsx` | `/dashboard/abc-log` — ABC form + patterns + recs |
| Overview | `client/src/pages/dashboard/Overview.tsx` | `/dashboard` — recs, journey, SOS, CrisisBanner |
| AdaptiveExplainability | `…/AdaptiveExplainability.tsx` | `/dashboard/adaptive` — landscape / policy / history |
| CrisisBanner | `client/src/components/CrisisBanner.tsx` | Embedded alert chrome |
| ChildTablet | `client/src/pages/child/ChildTablet.tsx` | `/child` — tablet events + safety signal + adaptive |
| Visit Packet | dashboard Visit Packet page | Printable patterns/ABC summary |

---

## Outcomes computed (not Prometheus)

| Signal | Code | Persisted? |
|--------|------|------------|
| Adherence 7d | `outcomes.computeAdherence7d` | `outcome_snapshots.adherence_7d` on apply |
| ABC frequency trend | `computeFrequencyTrend` | Request-time API |
| Regulation trend | `computeRegulationTrend` | Request-time API |
| Pattern confidence | pipeline / `scorePatterns` | API body |
| Journey gates / hypotheses | `journey/*` | API (`confirmed` always false for hypotheses) |

Infra counters (outbox/crisis/adaptive conflicts) only — see [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md).

---

## Samples & tests

Sanitized fixtures: [`samples/behavioral-learning/`](./samples/behavioral-learning/)

| File | Contents |
|------|----------|
| `abc-event.request.json` | Sample ABC create body |
| `recommendations.response.json` | Sample recommendations payload |
| `outcomes.response.json` | Sample outcomes payload |
| `crisis-events.response.json` | Sample crisis list |
| `outbox-behavior-event.envelope.json` | Sample `behavior_event.created.v1` |

Export helper: `npx tsx scripts/export-behavior-samples.ts` (needs `DATABASE_URL` for live aggregates; otherwise prints fixture paths). Operator dashboard script: `scripts/behavior-outcome-dashboard.ts`.

Key automated coverage:

- Unit / golden: `shared/behavior/engine/pipeline*.test.ts`, `matchers*.test.ts`, `phase3.test.ts`, `recommendations*.test.ts`
- Server: `behaviorPhase3.helpers.test.ts`, `behaviorPipelineCache.test.ts`, `behaviorAuditService.test.ts`, `registerBehaviorRoutes.test.ts`, `crisis*.test.ts`, `adaptiveEngine.test.ts` (overload persists `instructional_decisions` and keeps Talk)
- System: `test/system/behavior-closed-loop.system.test.ts`

---

## Related docs

| Doc | Role |
|-----|------|
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Component contracts + platform flows |
| [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md) | What is / isn’t in Grafana |
| [behavior-evidence-map.md](./behavior-evidence-map.md) | Citation keys per pattern/intervention |
| [EVENTS.md](./EVENTS.md) | Outbox + Streams contract |
| [GOVERNANCE.md](./GOVERNANCE.md) | Ownership / extraction rules |
