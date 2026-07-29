# Behavioral Learning Module — End-to-End Analysis

Read-only map of the shipped closed loop (events → patterns → recommendations → care plan → outcomes → crisis/adaptive). This document does **not** authorize refactors. Ownership and extraction rules: [GOVERNANCE.md](./GOVERNANCE.md). Metrics/Grafana: [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md).

## End-to-end workflow

```text
[Child tablet]  useTabletEvents (offline queue, ~2s flush)
[Caregiver UI]  AbcLog / Overview / CrisisBanner / AdaptiveExplainability
        │
        ▼ HTTP + session cookie
[Express]
  POST /api/tablet/events/ingest  → tablet_events (+ outbox communication_tap.logged.v1)
  POST /api/behavior-events       → behavior_events (+ outbox behavior_event.created.v1)
                                  → adaptive SENSORY_OVERLOAD_DETECTED
                                  → async crisis evaluation
  GET  /api/behavior/recommendations → loadBehaviorRecommendations
       → buildRecommendationEngineContext → runBehaviorPipelineCached
       → shared/behavior/engine/pipeline.ts (window → match → score → infer → recommend)
  POST /api/care-plan/apply-recommendations → care_plan_items + outcome_snapshots (atomic)
  POST /api/behavior/interventions/complete → intervention_completions
  GET  /api/behavior/outcomes | /api/behavior/journey
  GET/POST /api/adaptive/* | /api/crisis/*
        │
        ├─ Outbox relay ~2s → Redis Streams (auxel:events)
        ├─ Crisis sweep ~6h
        └─ Crisis email retry ~5m
```

Job intervals are the literal values in [`server/index.ts`](../server/index.ts) (`OUTBOX_RELAY_INTERVAL_MS` default 2000; crisis sweep `6 * 60 * 60 * 1000`; email retry `5 * 60 * 1000`).

## Event inventory

### Tablet (`shared/schema.ts` — `tabletEventTypeSchema`)

| Type | Notes |
|------|--------|
| `communication_tap` | AAC tile; outbox `communication_tap.logged.v1` |
| `mode_switch` | Tablet mode change |
| `prompt_started` / `prompt_answered` / `prompt_completed` | Learn path |
| `game_started` / `game_completed` | Play path |
| `voice_playback_requested` | TTS request |
| `regulation_enter_requested` / `regulation_exit_requested` | Regulation mode |
| `asl_opened` | ASL board |

Table: `tablet_events` (`client_event_id` UNIQUE — see migration `034`).

### ABC / behavior

Table `behavior_events`: `antecedent`, `behavior`, `consequence`, `severity` (`low|medium|high`), `contextTags`, `durationMs`, familiarity, `analysisPeriod`, `occurredAt`.

Outbox: `behavior_event.created.v1` (`observedBehavior` maps from DB `behavior`).

### Adaptive (`shared/adaptive/events.ts`)

`BASELINE_INITIALIZED`, `SESSION_STARTED`, `COMMUNICATION_SUCCEEDED`, `VOICE_PLAYBACK_REQUESTED`, `PROMPT_*`, `GAME_*`, `MODE_SWITCH_REQUESTED`, `REGULATION_*`, `SENSORY_OVERLOAD_DETECTED`, `STABILITY_SIGNAL_RECORDED`.

Persisted: `adaptive_state_snapshots`, `adaptive_audit_events`.

### Domain outbox / Redis (`shared/events/schemas.ts`)

| `type` | When |
|--------|------|
| `communication_tap.logged.v1` | Tablet communication tap accepted |
| `behavior_event.created.v1` | ABC created |
| `crisis.fired.v1` | New crisis event persisted |

Envelope: `{ type, eventId (UUID), occurredAt, childId, payload }`. Stream entry shape: single `json` field (see [EVENTS.md](./EVENTS.md)).

### Crisis

Triggers: `pattern_threshold`, `caregiver_sos`, `recommendation_neglect`, `child_safety_signal`.  
Tables: `crisis_events`, `crisis_alert_deliveries`, `crisis_suppression_rules`, `crisis_signal_snapshots`.

## Tables (current home: `public`)

| Domain | Tables |
|--------|--------|
| Learning core | `behavior_events`, `tablet_events`, `care_plan_items`, `intervention_completions`, `outcome_snapshots` |
| Journey | `learner_profile`, `skill_targets`, `skill_session_logs` |
| Adaptive | `adaptive_state_snapshots`, `adaptive_audit_events` |
| Crisis | `crisis_*` |
| Plumbing | `outbox_events` |

Reserved empty schemas (no table moves yet): [SERVICE_BOUNDARIES.md](./SERVICE_BOUNDARIES.md).

## API routes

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
| POST/GET | `/api/tablet/events/ingest`, `/api/tablet/events` | `registerSessionTabletRoutes` |
| GET/POST | `/api/adaptive/state`, `history`, `apply-event` | `registerAdaptiveRoutes` |
| Crisis/therapist | `/api/crisis/*`, `/api/therapist/*` | `registerPhase4Routes` |

## Modules

| Concern | Location |
|---------|----------|
| Pipeline | `shared/behavior/engine/pipeline.ts`, `matchers/`, `scorePatterns.ts`, `outcomeCalibration.ts` |
| Taxonomy / rules | `patternTaxonomy.ts`, `interventionRules.ts`, `interventionCatalog.ts`, `carePlanPatch.ts`, `outcomes.ts` |
| Journey | `shared/behavior/journey/*`, `server/journeyEngine.ts` |
| Server orchestration | `behaviorPhase3.ts`, `behaviorPipelineCache.ts`, `behaviorAuditService.ts`, `adaptiveEngine.ts`, `crisisEngine.ts`, `crisisAlerts.ts` |
| Events | `server/events/outboxEnvelopes.ts`, `outboxRelay.ts` |
| Storage | `server/storage/db/behavior.ts` (+ memory parity) |

## Background jobs

| Job | Interval | Code |
|-----|----------|------|
| Outbox relay | ~2s (`OUTBOX_RELAY_INTERVAL_MS`) | `startOutboxRelay` |
| Crisis sweep | 6 hours | `runCrisisSweep` |
| Crisis email retry | 5 minutes | `retryFailedCrisisEmails` |
| Session cleanup | 1 hour | `deleteExpiredSessions` |

## Client

Hooks: `use-behavior-events`, `use-behavior-patterns`, `use-behavior-recommendations`, `use-behavior-phase3`, `use-learner-journey`, `use-crisis-events`, `use-adaptive-state`, `use-tablet-events`.  
Surfaces: `AbcLog`, Overview, `AdaptiveExplainability`, `ChildTablet`, `CrisisBanner`.

## Samples

Sanitized fixtures: [`samples/behavioral-learning/`](./samples/behavioral-learning/).  
Aggregate export: `npx tsx scripts/export-behavior-samples.ts` (requires `DATABASE_URL` for live aggregates; otherwise prints fixture paths).
