# Behavioral Learning Module — architecture notes (inventory snapshot)

Personal system-map snapshot as of **30 Aug 2026**. This is **not** a replacement for [`ARCHITECTURE.md`](../ARCHITECTURE.md) (Component Registry), [`BEHAVIORAL_LEARNING.md`](./BEHAVIORAL_LEARNING.md) (closed-loop workflow map), or [`README.md`](../README.md). It records what a walk of the repo actually showed: what the behavioral learning module *does*, where the code lives, and how a change in one place hits the rest of the codebase.

---

## What this module actually does

The **Behavioral Learning Module** is AuXel’s deterministic closed loop for caregiver-facing “what to do next.” It ingests **ABC logs** (`behavior_events`) and **tablet events** (`tablet_events`), runs a pure TypeScript pipeline (window → pattern match → score → infer → recommend → adverse check), and surfaces ranked **interventions** on the caregiver Overview and ABC Log. Caregivers **apply** recommendations (append-only care-plan patch + `outcome_snapshots` audit) and **complete** interventions (`intervention_completions` feeds cooldown/adherence on the next recompute). A parallel **learner journey** path (`shared/behavior/journey/`) produces skill-state and function-hypothesis narratives — hypotheses are never `confirmed: true`.

**No LLM ranks interventions.** OpenAI is limited to optional assessment narrative elsewhere; the pipeline in `shared/behavior/engine/` is the sole ranking authority. Recommendations are **computed on read**, not stored — CI (`check:behavior-recs-sot`) enforces that no `behavior_recommendations` table exists.

**Crisis** is a sibling path, not a submodule: `server/crisisEngine.ts` evaluates pattern thresholds, recommendation neglect, caregiver SOS, and child safety signals (Mental Health board tiles). Crisis can call `loadBehaviorRecommendations` for the neglect trigger — that is the tightest cross-module coupling. **Adaptive UI** is another parallel track: ABC create may emit `SENSORY_OVERLOAD_DETECTED` best-effort without failing the ABC write; pattern detections do **not** yet write `STABILITY_SIGNAL_RECORDED`.

Default analytics window: **28 days** (`DEFAULT_ANALYTICS_CONFIG.windowDays`).

---

## Blast radius

| Change | Hits |
|--------|------|
| Rename a **pattern ID** | `patternTaxonomy.ts`, matchers, `interventionRules.ts`, Overview copy, `behavior-evidence-map.md`, generated `engine-behavior-inventory.md`, golden tests |
| Change **intervention catalog** or cooldown rules | `interventionCatalog.ts`, `interventionRules.ts`, care-plan patch, Overview “Add to care plan” |
| Tweak **pipeline thresholds** | `analytics/config.ts`, pattern firing rates, golden `pipeline.golden.test.ts` |
| Change **ABC or tablet ingest** | `registerBehaviorRoutes`, `registerSessionTabletRoutes`, storage `behavior.ts`, outbox envelopes, crisis/adaptive side effects |
| Add a **crisis trigger** | `crisisEngine.ts`, suppression rules, Mailgun copy, Phase-4 routes |
| Relax **idempotency** on care-plan apply | Duplicate goals, broken audit trail |

Because `shared/behavior/` is imported by **client and server**, any new field on recommendation or pattern shapes typechecks dashboard hooks immediately.

---

## What each folder / file group actually does

### `shared/behavior/` (~6k lines) — domain core; highest coupling

Isomorphic TypeScript: client hooks and server adapters import the same types and Zod schemas.

| Area | Paths | Role |
|------|-------|------|
| **Pipeline** | `engine/pipeline.ts`, `engine/matchers/*`, `engine/scorePatterns.ts`, `engine/outcomeCalibration.ts` | B1–B7 stages; golden tests lock ranking |
| **Patterns** | `patternTaxonomy.ts`, `patternDetection.ts`, `conflicts.ts`, `windowing.ts`, `analytics/config.ts` | 10 pattern IDs, conflict resolution, tunable thresholds |
| **Recommendations** | `recommendations.ts`, `interventionCatalog.ts`, `interventionRules.ts`, `carePlanPatch.ts` | 10 intervention IDs, mapping, append-only care-plan derivation |
| **Outcomes** | `outcomes.ts`, `inferenceEngine.ts` | Adherence 7d, frequency/regulation trends (API-time, not all persisted) |
| **Journey** | `journey/*` | Skill targets, function hypothesis (never confirmed), progression |
| **Crisis copy** | `crisisCopy.ts`, `crisisDeliveryCopy.ts`, `phase4Schemas.ts` | Email/UI strings for crisis events |
| **Facade** | `behaviorPatterns.ts`, `phase3Schemas.ts` | Pattern summary for Visit Packet; HTTP wire shapes |

**Impact.** Golden tests (`pipeline.golden.test.ts`, `matchers.equivalence.test.ts`) exist so ranking cannot silently change. Changing `PATTERN_INTERVENTION_MAP` without updating evidence map breaks clinical traceability.

### `server/` adapters — trust boundary orchestration

| File | Role |
|------|------|
| `behaviorPhase3.ts` | `loadBehaviorRecommendations`, `buildRecommendationEngineContext` (adherence, cooldowns) |
| `behaviorPipelineCache.ts` | Optional Redis cache keyed by `(childId, max(occurredAt))`; invalidate on new events |
| `behaviorAuditService.ts` | Idempotent `applyRecommendationsWithAudit` → care plan + outcome snapshot |
| `journeyEngine.ts` | Thin adapter for `/api/behavior/journey` |
| `crisisEngine.ts` | Trigger eval, suppression windows, persist `crisis_events` |
| `crisisAlerts.ts` / `crisisEmail.ts` | Mailgun delivery + retry backoff `[0, 60s, 5m, 30m]` |
| `routes/registerBehaviorRoutes.ts` | ABC, recommendations, care-plan, outcomes, intervention complete |
| `routes/registerSessionTabletRoutes.ts` | Tablet batch ingest (1–50), registry validation |
| `routes/registerPhase4Routes.ts` | Crisis + therapist APIs |
| `storage/db/behavior.ts` + `memory/behavior.ts` | CRUD parity; tablet idempotency; optional AAC dual-write (same txn) |

### `client/` — read-mostly surfaces + event producers

| Surface / hook | Path | API |
|----------------|------|-----|
| AbcLog | `pages/dashboard/AbcLog.tsx` | POST/GET behavior-events, patterns, recs |
| Overview | `pages/dashboard/Overview.tsx` | Recs, journey, SOS, CrisisBanner, care-plan apply |
| Visit Packet | `pages/dashboard/VisitPacket.tsx` | Read-only pattern/ABC aggregation |
| ChildTablet | `pages/child/ChildTablet.tsx` | Tablet event producer, safety signal |
| `use-behavior-events` | `hooks/use-behavior-events.ts` | ABC CRUD |
| `use-behavior-recommendations` | `hooks/use-behavior-recommendations.ts` | GET recommendations |
| `use-behavior-phase3` | `hooks/use-behavior-phase3.ts` | Apply + complete + outcomes |
| `use-tablet-events` | `hooks/use-tablet-events.ts` | Offline queue → POST tablet/events |
| `use-crisis-events` | `hooks/use-crisis-events.ts` | Crisis list + transitions (~60s poll) |

---

## Database tables (current home: `public`)

| Domain | Tables | Representative migrations |
|--------|--------|---------------------------|
| Learning core | `behavior_events`, `tablet_events`, `care_plan_items`, `intervention_completions`, `outcome_snapshots` | `011`–`015`, `012`, `020`, `021`, `026`, `034` |
| Journey | `learner_profile`, `skill_targets`, `skill_session_logs` | `023`–`025` |
| Crisis | `crisis_events`, `crisis_alert_deliveries`, `crisis_suppression_rules`, `crisis_signal_snapshots` | `018`, `019`, `028`, `029` |
| Plumbing | `outbox_events` | `031`, `032` |

Schema: [`shared/schema.ts`](../shared/schema.ts). During AAC dual-run, `tablet_events` may also shadow to `aac.tablet_events` — see [AAC_DUAL_RUN.md](./AAC_DUAL_RUN.md).

**Intentionally absent:** `behavior_recommendations` (recommendations are ephemeral API responses).

---

## HTTP surface

Registrar: `registerBehaviorRoutes`, `registerSessionTabletRoutes`, `registerPhase4Routes`. Contracts: [`shared/routes.ts`](../shared/routes.ts).

| Method | Path | Notes |
|--------|------|-------|
| GET/POST | `/api/behavior-events` | ABC list/create; create → outbox + adaptive/crisis side effects |
| GET | `/api/behavior-events/patterns` | Pattern summary |
| GET | `/api/behavior/recommendations` | Pipeline output (`windowDays` default 28) |
| GET | `/api/behavior/journey` | Learner journey |
| GET | `/api/behavior/outcomes` | Adherence + trends |
| POST | `/api/care-plan/apply-recommendations` | Idempotent apply + audit |
| POST | `/api/behavior/interventions/complete` | Completion → cooldown |
| GET/POST | `/api/care-plan/items` | Manual care-plan CRUD |
| POST/GET | `/api/tablet/events` | Batch ingest (max 50); `clientEventId` UNIQUE |
| POST/GET | `/api/crisis/*` | SOS, child-signal, list, acknowledge/escalate/resolve |

Auth: caregiver `assertOwnsChild` on child-scoped routes; therapists 403 unless Phase-4 helper.

---

## Feature flags & env

| Var | Effect |
|-----|--------|
| `REDIS_URL` | Optional pipeline result cache + outbox relay (not required for recommendations API) |
| `DATABASE_URL` | Required in production; MemoryStorage banned |
| `OUTBOX_RELAY_INTERVAL_MS` | Default ~2000ms publish to Redis Streams |

No dedicated “behavior module” feature flag — the loop is always on when the app runs.

---

## Coupling map

```text
Child tablet tap
  → validateTabletEventPayload (shared/communicationBoards)
  → POST /api/tablet/events
  → tablet_events (+ optional aac shadow) + outbox communication_tap.logged.v1
  → Mental Health safety tile → POST /api/crisis/child-signal
  → (read path) GET recommendations ← pipeline(ABC + tablet window)

ABC log (caregiver)
  → POST /api/behavior-events
  → behavior_events + outbox behavior_event.created.v1
  → applyAdaptiveEvent(SENSORY_OVERLOAD_DETECTED) best-effort
  → evaluateCrisisTriggers best-effort
  → GET recommendations on Overview refresh

Apply recommendation
  → POST /api/care-plan/apply-recommendations
  → care_plan_items append + outcome_snapshots (atomic)
  → next GET recommendations sees adherence/cooldown context

Crisis neglect trigger
  → crisisEngine reads loadBehaviorRecommendations
  → compares against care-plan apply / completion history
```

**Must NOT:** store ranked recommendations in Postgres; use LLM for ranking; set journey function hypothesis `confirmed: true`; block ABC write on adaptive/crisis failure.

---

## Tests & CI

| Command | Protects |
|---------|----------|
| `npm test` | `shared/behavior/engine/pipeline*.test.ts`, `recommendations*.test.ts`, `registerBehaviorRoutes.test.ts`, `behaviorAuditService.test.ts`, `crisis*.test.ts` |
| `npm run check:behavior-recs-sot` | No `behavior_recommendations` table / storage writes |
| `npm run check:engine-inventory` | Generated inventory matches code |
| `test/system/behavior-closed-loop.system.test.ts` | Postgres closed loop (ci-deep, not default PR) |
| `npm run test:stress` | High-volume deterministic loops |

Fixtures: [`docs/samples/behavioral-learning/`](./samples/behavioral-learning/). Export: `npx tsx scripts/export-behavior-samples.ts`.

---

## Open questions

- When will `STABILITY_SIGNAL_RECORDED` be wired from pattern detection into adaptive (today ABC-only overload path)?
- Are learning-effectiveness metrics (adherence → severity delta) ever leaving API responses for Grafana? See [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md).
- Has recommendation neglect crisis trigger been validated against real caregiver neglect patterns in pilot data?

---

## Related documentation

| Doc | Role |
|-----|------|
| [BEHAVIORAL_LEARNING.md](./BEHAVIORAL_LEARNING.md) | Full closed-loop workflow, B1–B7, pattern/intervention tables |
| [behavior-evidence-map.md](./behavior-evidence-map.md) | Citation keys per pattern/intervention |
| [OBSERVABILITY_BEHAVIOR.md](./OBSERVABILITY_BEHAVIOR.md) | Infra vs learning-effectiveness metrics gap |
| [EVENTS.md](./EVENTS.md) | Outbox + Redis Streams |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Component Registry L3–L4 |
| [ARCHITECTURE_NOTES.md](../ARCHITECTURE_NOTES.md) | Repo-wide inventory snapshot |
