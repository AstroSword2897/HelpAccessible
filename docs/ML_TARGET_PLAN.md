# AuXel ML Target Architecture and Play

This document covers two things:
- **The target architecture:** a safety-gated, closed behavioral-learning loop for AuXel.
- **The phased plan:** how to get there from today's state, which has no actual model.

It is the forward-looking companion to [ML_SYSTEMS_REVIEW.md](ML_SYSTEMS_REVIEW.md), which records the current state and its evidence. Repository references are to `main` @ `514d913`.

**Goal:** a real, safety-gated model that turns observations into ranked supports, proves lift in shadow, and improves through a closed loop, without ever bypassing the instructional safety gate.

---

## Contents

- [Part I — Target architecture](#part-i--target-architecture)
  1. [Core principle](#1-core-principle)
  2. [System layout](#2-system-layout)
  3. [Data capture contract](#3-data-capture-contract-root-fix)
  4. [Model type for the closed loop](#4-model-type-for-the-closed-loop)
  5. [Target pipeline stages](#5-target-pipeline-stages)
  6. [Safety integration](#6-safety-integration-non-negotiable)
  7. [What done looks like](#7-what-done-looks-like)
- [Part II — Phased plan](#part-ii--phased-plan)
  - [Phase 0 — Foundation](#phase-0--foundation)
  - [Phase 1 — Make the existing count model real](#phase-1--make-the-existing-count-model-real)
  - [Phase 2 — Prove it is safe and better](#phase-2--prove-it-is-safe-and-better)
  - [Phase 3 — Closed behavioral-learning loop](#phase-3--closed-behavioral-learning-loop)
  - [Phase 4 — Governance, hardening and expansion](#phase-4--governance-hardening-and-expansion)
- [Part III — Priority, success metrics, decisions and tickets](#part-iii--priority-success-metrics-decisions-and-tickets)

---

# Part I — Target architecture

## 1. Core principle

**Nothing that changes what a child sees can bypass the instructional safety gate.**

```
Any model (rules, counts, bandit, RL, LLM)
  → emits only InstructionalSafetyCandidate
  → evaluate()
  → Decision (eligible / requiresHumanReview / reason)
  → commit() only if allowed
  → instructional_decisions log (always, including rejects)
```

The model is never an authority. It is only a proposer.

**What exists today:**
- `evaluate()`, `filterEvaluationByDecisions`, `canAutoApply` and `commit()` are in `shared/instructional-safety/`.
- Since PR #184 (AUX-90), an ML candidate must carry a permitted observable target. It gets no shortcut approvals, it is stopped by the safety-critical halt, and it applies only after reviewer approval.
- Every decision, rejects included, is written to `instructional_decisions` (migration 043).

**Gap against this principle:** the AAC tile ranker does not go through `evaluate()` today. aac-service reorders tiles itself, within safety tiers (`reorderTilesWithinTiers`), whenever confidence is ≥ 0.55. This is a defect to close, not an option to keep: no ranking reaches a child (canary included) until the ranker emits candidates through `evaluate()` ([Phase 2.0](#phase-2--prove-it-is-safe-and-better)). [D-1](#decisions-required) decides only how it is routed.

## 2. System layout

```
┌─────────────────────────────────────────────────────────────┐
│                     Child Tablet / AAC                      │
│  - Shows board (catalog or ranked within tiers)             │
│  - Captures full context on every tap                       │
│  - Emits learner_support events (Break / Stop / Help)       │
└───────────────────────────┬─────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                     Monolith (AuXel)                        │
│  - Stores tablet_events + full capture contract             │
│  - Outbox → Redis                                    │
│  - Adaptive engine + Behavioral engine                      │
│  - Always routes through instructional-safety gate          │
└─────────────┬───────────────────────────────┬───────────────┘
              │                               │
              ▼                               ▼
┌─────────────────────────┐     ┌─────────────────────────────┐
│   Event Warehouse       │     │  Instructional Safety Gate  │
│   (mlplatform)          │     │  evaluate → Decision        │
│   - events_raw          │     │  commit (only writer)       │
│   - hashed child ids    │     │  instructional_decisions    │
│   - dataset_versions    │     └─────────────────────────────┘
└─────────────┬───────────┘
              │
              ▼
┌─────────────────────────────────────────────────────────────┐
│              Closed Behavioral-Learning Feedback Loop                │
│                                                             │
│  1. Dataset version (window + content hash)            Discarded after usage     │
│  2. Feature materialization                                 │
│  3. Model training / update                                 │
│  4. Offline validation (real candidates + tiers)            │
│  5. Registry (MLflow)                                       │
│  6. Shadow ranking                                                                                      │
│  7. Pinned serving                                          │
│  8. Online monitoring + drift                               │
│ 9. Retrain trigger                                         │
└─────────────────────────────────────────────────────────────┘
```

| Box | Exists in the repository | Missing |
|---|---|---|
| Child Tablet / AAC | Board rendering; learner-support taps (`BREAK_REQUESTED`, `STOP_REQUESTED`) | Full capture contract (section 3) |
| Monolith | `tablet_events` + outbox in one transaction; `outboxRelay` → `auxel:events`; adaptive and behavior engines; gate | Capture contract fields |
| Event Warehouse | `EventConsumer`, `events_raw`, `event_id_registry`, `dataset_versions` table (migration 038), `hash_child_id` | Consumer deployment; dataset builds |
| Instructional Safety Gate | Complete (section 1) | Tile ranker routing (Phase 2.0; mechanism is [D-1](#decisions-required)) |
| Closed loop | Count model, `evaluate_rows`, `gate`, `MLflowRegistryService`, `ModelStore` | Steps 1–10 working end to end (see the review) |

## 3. Data capture contract (root fix)

The unit of capture is the **exposure**: one board shown to a child, in one order. Every exposure is recorded
when the board is shown, whether or not the child taps. A tap references the exposure it came from. A tap-only
contract would record nothing for a board the child looked at and did not use, so evaluation would silently drop
exactly the cases where an ordering failed.

Every exposure records the fields below; every communication tap records `exposure_id`, `tile_id` and
`occurred_at`. An exposure with no tap before the board changes or a timeout is an outcome too ("no tap").

| Field | Purpose | Today |
|---|---|---|
| `exposure_id` | Joins taps (and "no tap") to what was shown | Not recorded |
| `candidate_tile_ids` (ordered) | What was actually shown | Sent by aac-service to inference only; not stored |
| `shown_order_source` | `catalog`, `ranking` or `exploration`, and the propensity of the shown order when it was chosen at random | Not stored |
| `catalog_version` | Baseline order | Stored (`payload.catalogVersion`) |
| `ranking_applied` | Boolean | Not stored |
| `model_version` | Which model produced the ranking | Returned by inference; not stored |
| `confidence` | Score at ranking time | Returned by inference; not stored |
| `board_id` | Which board the exposure was on, so a no-tap outcome can be grouped by board | Stored on taps only |
| `shown_at` | When the board was shown; the no-tap timeout counts from here | Not recorded (taps carry `occurred_at`) |
| `shadow_ranking` + `shadow_model_version` | What the model would have shown (shadow only) | Not stored |
| `child_id_hash` only | Privacy | The warehouse stores hashes; the bootstrap export also writes the raw `child_id` |

**Without this, evaluation remains impossible, and no model can ever be proven better than catalog.**

## 4. Model type for the closed loop

**Primary recommendation:** sequential RL

**Why this fits the original goal:**
- **Context:** caregiver observations, recent tablet events, board state and time features.
- **Arms / actions:** allowed supports or tile rankings, constrained to safety tiers.
- **Reward:** observable outcomes only, such as time-to-tap, acceptance, subsequent independent communication, caregiver rating, or Break/Stop frequency.
- **Closed loop:** every action that was actually shown produces a reward that updates the policy. A shadow ranking was not shown, so the tap that followed is an outcome of the catalog order, not a reward for the shadow ranking (see "Shadow outcomes" below).

**Hard constraints the policy must respect:**
- Never hide Talk / communicate.
- Never drop choices below `choiceLimitCap`.
- Never cross safety tiers.
- Never auto-apply instructional changes without the gate plus, for ML, human review or a consented pilot.
- Only permitted observable target labels.

**Where each constraint is enforced today:**

| Constraint | Enforced by |
|---|---|
| Talk stays available | `evaluate()` step "would hide Talk" → reject |
| Choice floor | `evaluate()` → `choice_limit_violation` |
| Safety tiers | `reorderTilesWithinTiers` (serving); offline tier check is not real yet |
| No auto-apply for ML | `canAutoApply` (only after reviewer approval) |
| Permitted targets | `PERMITTED_INSTRUCTIONAL_ML_TARGET_CLASSES`: `observable_independent_accuracy`, `observable_prompt_level`, `observable_self_latency_change` |

**Shadow outcomes.** In shadow mode the child sees the catalog order. The observed tap tells us about the
catalog order only; it is not a known reward for the shadow ranking, and it must never be written as one or
used to update the policy. Shadow data supports two things:
- agreement measures (did the shadow ranking put the tapped tile high?), reported as biased toward the catalog,
  never as lift; and
- off-policy estimates of the shadow policy, only for exposures whose shown order was chosen at random with a
  logged propensity (`shown_order_source = exploration`), using an estimator that states its variance (for example
  inverse propensity scoring).

Lift is claimed only from exposures where the ranking was actually shown: the gated canary against its control.

The current count-based unigram/bigram model can remain as a strong baseline and cold-start fallback. The learning system itself should be a bandit/RL policy that can improve from real outcomes. Choosing the reward and the target label is [D-2](#decisions-required) and [D-3](#decisions-required).

## 5. Target pipeline stages

| Stage | What happens | Output | Gate / check | Builds on |
|---|---|---|---|---|
| Capture | Full contract on every exposure; taps reference `exposure_id` | Valid event | Schema test fails if missing | `tablet_events`, `server/events/outboxEnvelopes.ts`, aac-service `predictTiles` |
| Warehouse | `EventConsumer` → `events_raw` (hashes only) | Immutable events | No raw `child_id` | `mlplatform/etl/event_consumer.py`, `mlplatform/Dockerfile` |
| Dataset | Extract by window + ingestion cutoff; hash over the exact event ids and contents | `dataset_versions` row | Same version id → same contents and hash | `dataset_versions` (migration 038), `LineageService` |
| Features | Materialize from dataset version | `feature_values_raw` | Quality gate | `FeaturePipeline`, `DataQualityService` |
| Train | Bandit / count model on a pinned image | Artifact + params + dataset hash + git SHA | Deterministic | `train_tile_baseline.py`, `baseline_model.py` |
| Offline eval | Real candidates, per-child split, real tiers, slices | Eval report | Promotion bars must pass | `evaluate_rows`, `gate`, `PromotionBars` (ADR 005) |
| Registry | MLflow log + create version + transition | Model version | Production only after shadow | `MLflowRegistryService`, `MLflowTrackingService` |
| Shadow | Rank but serve catalog; log both per exposure | Agreement metrics; off-policy estimates only on logged-propensity exposures | Zero tier violations; agreement not reported as lift | `confidence`, `modelVersion`, `fallbackReason` in responses |
| Canary | Gated rankings (Phase 2.0) for a hashed small cohort vs control | Live lift evidence | No regression on safety metrics | aac-service flags, `evaluate()` |
| Serve | Pinned version loaded in inference-service | Live ranking (within tiers) | Hot reload / re-pin rollback | `ModelStore` |
| Monitor | Scraped metrics + drift + alerts | Dashboards + pages | Fallback spike, model missing, tier violation | inference `/metrics`, Prometheus, Grafana |
| Retrain | Weekly + drift trigger | New dataset → full loop | Fully automated | Training job |

## 6. Safety integration (non-negotiable)

```
ML policy
  → emits candidate { source: "ml", actionId, mlTargetLabel, payload }
  → evaluate()  (permitted labels first, no borrowed shortcuts, halt flags apply)
  → if eligible + requiresHumanReview → review queue
  → if eligible + canAutoApply (only after reviewer approval or consented pilot)
  → commit() → applied = true + instructional_decisions row
```

**Banned forever:** any target that infers inner state. `BANNED_INSTRUCTIONAL_ML_TARGETS` lists engagement, anxiety, motivation, cognitive_load, frustration, attention, cognitive_ability, intent, noncompliance, stimming and internal_state.

**Today's state:** the flow above matches the code after PR #184. The "consented pilot" path does not exist yet. `canAutoApply` applies ML only with `reviewQueueApproved`, and ADR-004 keeps auto-landscape off until a consented pilot plus registry approval.

## 7. What done looks like

- A real model is loaded in inference-service in every environment.
- Every exposure is logged with what was shown and the tap or no-tap that followed.
- Shadow evidence shows zero tier violations and good agreement before any child sees a ranking; lift is shown by the gated canary against its control.
- Every ranking a child sees has passed `evaluate()`; there is no ungated ranking path.
- Caregiver observations and tablet events continuously improve the policy through the closed loop.
- The instructional safety gate remains the single authority that can change learner-facing state.
- Artifacts are treated as personal data: access control, retention, per-child deletion.

---

# Part II — Phased plan

## Phase 0 — Foundation

**Duration focus:** 1–2 weeks.
**Outcome:** evaluation becomes possible and privacy is fixed.

| # | Work | Owner area | Done when | Builds on |
|---|---|---|---|---|
| 0.0 | G6 minimum controls before any training data exists ([D-5](#decisions-required)) | Privacy + mlplatform | Access control, retention limits and per-child deletion are implemented and tested for `events_raw`, dataset versions, feature values and model artifacts; deleting a child removes their rows and marks every dataset and artifact built from them for rebuild | GOVERNANCE G6, `hash_child_id`, account deletion (`server/accountDeletion/`) |
| 0.1 | Capture contract on every exposure (section 3) | aac-service + monolith | A schema test fails if an exposure lacks `exposure_id`, `candidate_tile_ids` (ordered), `shown_order_source`, `ranking_applied`, `model_version`, `confidence` or `catalog_version`, or a tap lacks `exposure_id`; a board shown with no tap still produces an exposure | `shared/events/schemas.ts` (`communication_tap.logged.v1`), `server/events/outboxEnvelopes.ts`, `aac-service/src/routes/boards.ts` |
| 0.2 | Stop writing raw `child_id` to any training export | mlplatform | A test fails if any training file contains a raw id | `mlplatform/scripts/bootstrap_events_from_db.py` `tablet_row_to_tap` |
| 0.3 | Deploy `EventConsumer` (after 0.0) | mlplatform + infra | `events_raw` is populated from the Redis stream; the consumer is in compose | `mlplatform/Dockerfile`, `docker-compose.yml` |
| 0.4 | Dataset versioning from `events_raw` | mlplatform | A dataset version pins its contents, not just its window: it records the window, an ingestion cutoff (events ingested after it are excluded), and the sorted list of event ids; its hash covers those ids and their contents. Rebuilding the same version id gives the same contents and hash; a late event for an already-extracted window goes into a new version with a different hash | migration 038, `LineageService` |

**Exit criteria:** a real dataset can be built from production-like events with full exposure records and hashed ids only, and the G6 controls in 0.0 are in place before the first dataset or artifact is created.

## Phase 1 — Make the existing count model real

**Duration focus:** 2–3 weeks.
**Outcome:** an actual model can be trained, evaluated, registered and loaded.

| # | Work | Owner area | Done when | Builds on |
|---|---|---|---|---|
| 1.1 | Fix offline evaluation | mlplatform | Uses real candidates; per-child time split; real tier-violation count; slices reported | `taps_to_eval_rows`, `evaluate_rows` |
| 1.2 | Pinned training image + parameter recording | mlplatform | Same commit + dataset id → identical artifact hash | `mlplatform/Dockerfile`, `confidence.py` settings |
| 1.3 | Real MLflow registration | mlplatform (AUX-75) | `mlflow` installed; artifact, metrics, params and lineage logged; model version created | `mlplatform/mlflow/registry.py`, `tracking.py`, `lineage.py` |
| 1.4 | Delivery path | inference-service + compose | Model loads from a pinned version or read-only volume; no more `503 model_not_loaded` by default | `ModelStore`, compose service `inference` |
| 1.5 | Inference observability | observability | Prometheus scrapes inference and aac metrics; basic dashboard; "model not loaded" alert | `deploy/observability/prometheus.yml`, inference `/metrics` |

**Exit criteria:**
- A model version exists in the registry.
- inference-service loads it.
- aac-service can request rankings (still behind flags).
- Evaluation on real candidate sets is valid.

## Phase 2 — Prove it is safe and better

**Shadow, then canary.**

**Duration focus:** 2–4 weeks.
**Outcome:** evidence that the model is better than catalog, with zero safety violations.

| # | Work | Owner area | Done when |
|---|---|---|---|
| 2.0 | Route the ranker through the gate ([D-1](#decisions-required) decides the mechanism) | aac-service + instructional-safety | Every ranking that could be shown, exploration orders included, is emitted as a `source: "ml"` candidate and passes `evaluate()` (permitted target, tier and choice checks, halt flags) before display; a rejected or unevaluated ranking falls back to catalog order; `reorderTilesWithinTiers` is no longer reachable without a decision; tests prove a rejected ranking is never shown |
| 2.1 | Shadow ranking | aac-service + inference | The rank is computed and logged per exposure (section 3), but catalog order is still shown. Shadow taps are never written as rewards |
| 2.2 | Shadow metrics + alerts | observability | Agreement (Hit@1 / Hit@3 / MRR of the tapped tile under the shadow ranking), reported as biased toward catalog; tier violations = 0; fallback rate tracked |
| 2.3 | Canary cohort (requires 2.0) | aac-service + flags | A hashed small % of children receive **gated** rankings; a control group stays on catalog; a small, logged-propensity exploration share allows off-policy estimates. An exploration order is drawn only within safety tiers, goes through the 2.0 path and `evaluate()` like any ranking, and its propensity is logged after the gate; a refused exploration order falls back to catalog |
| 2.4 | Promotion decision | Product + clinical | Named review of shadow and canary results; decision recorded ([D-4](#decisions-required)) |

**Entry criterion for 2.3:** 2.0 is merged and its tests pass. No ranking reaches a child before then.

**Exit criteria:** positive lift on live data from the canary against its control (not from shadow agreement), zero tier violations, every shown ranking has an `instructional_decisions` row, and no increase in Break/Stop or fallback rate → approved to expand.

## Phase 3 — Closed behavioral-learning loop

**This is the real goal.**

**Duration focus:** 4–8 weeks.
**Outcome:** observations continuously improve the policy through a proper learning loop.

| # | Work | Owner area | Done when |
|---|---|---|---|
| 3.1 | Define observable reward signals | Product + clinical + ML | Documented reward (time-to-tap, acceptance, subsequent independent use, caregiver rating, etc.). No inner-state labels ([D-2](#decisions-required)) |
| 3.2 | Contextual bandit (or light RL) policy | mlplatform | Context = observations + recent events + board state; actions = rankings or supports constrained by tiers and the safety gate |
| 3.3 | Online update path (optional, incremental) | mlplatform | New outcomes update a **candidate** policy state, never the served one. Serving reads only a pinned, promoted version (per-child state included); a candidate becomes servable only after it passes shadow evaluation, the promotion bars and `evaluate()`. A test proves an online update cannot change the next child's ranking before promotion. Only outcomes of shown rankings update the policy |
| 3.4 | Full automated retrain loop | mlplatform + infra | Weekly and drift-triggered runs go dataset → train → validate → register → shadow with no hand steps |
| 3.5 | Safety gate integration for the new model | instructional-safety | The bandit's candidates use the Phase 2.0 path: `source: "ml"`, permitted observable targets only; still advisory until review or pilot ([D-3](#decisions-required)) |

**Exit criteria:** a living policy that improves from real outcomes, still fully gated, with an automated lifecycle.

## Phase 4 — Governance, hardening and expansion

**Duration focus:** ongoing after Phase 3.

| # | Work | Done when |
|---|---|---|
| 4.1 | G6 privacy review, ongoing | The minimum controls are already in place from 0.0; this records the full review and re-checks them as the loop grows ([D-5](#decisions-required)) |
| 4.2 | CI completeness | mlplatform tests, voice tests, and a train → evaluate → load → predict smoke test run on every relevant PR |
| 4.3 | Instructional pilot (if auto-apply is ever desired) | Consented cohort + registry approval + both halt flags + live monitoring ([D-6](#decisions-required)) |
| 4.4 | Expand context / actions carefully | Only after the current loop is stable and monitored |

---

# Part III — Priority, success metrics, decisions and tickets

## Priority order

1. **G6 minimum controls** (Phase 0.0). No training data or artifact exists before them.
2. **Capture contract per exposure** (Phase 0.1). Nothing else works without it.
3. **No raw ids + `EventConsumer` + content-pinned dataset versions** (0.2–0.4).
4. **Valid evaluation + real registry + delivery** (Phase 1). This is when you first have an actual model.
5. **Ranker through the gate** (2.0), **then shadow → canary** (2.1–2.4). This is when you know it is safe and useful.
6. **Bandit / closed loop** (Phase 3). This is when the original goal is achieved.

**Until Phase 1.4 is complete, the system has no actual model.**

## Success metrics (north star)

- The model is loaded in every environment: no more permanent 503.
- Canary lift > control, with tier violations = 0; shadow agreement is reported but is not lift.
- Every exposure is logged with what was shown, and the tap (or no tap) that followed.
- Retraining runs without human intervention.
- No path exists for ML to change learner-facing state without the instructional safety gate.

## Decisions required

**The plan cannot proceed past these points until the named role decides.** No owner is recorded in the repository or the Jira export, so every owner below is to be confirmed. The instructional strategy registry lists reviewer names on its approved rows, but no approval record backs them (they were added with the registry on 2026-08-31), so they are not evidence of review and do not name an owner here.

| ID | Question | Why it is a decision | Blocks | Owner |
|---|---|---|---|---|
| D-1 | How do AAC tile rankings go through `evaluate()`? (Staying as an ungated within-tier reorder is not an option: Core principle.) For example, one candidate per ranking at serve time, or one reviewed decision per model version plus a per-ranking check of tiers, choice floor and halt flags | The mechanism sets latency, what is logged per exposure, and the review workload | Phase 2.0 (and so 2.3), 3.5 | Architecture + product safety, TO CONFIRM |
| D-2 | Which observable outcomes form the bandit reward (3.1)? | Reward defines what the system optimises for children. For example, whether Break/Stop frequency is a reward or a guardrail, and how a caregiver rating would be collected (no rating UI exists) | Phase 3.1–3.4 | Product + clinical + ML, TO CONFIRM |
| D-3 | Which permitted target label does the policy use, and are new observable targets needed? | Only three targets are permitted (ADR-004); adding one needs registry approval and a consented pilot (AUX-90 DR-05) | Phase 3.5, AUX-90 | Product + safety, TO CONFIRM |
| D-4 | Who approves promotion from shadow to canary to expansion? | ADR 005 requires a named approver for Production | Phase 2.3–2.4 | Product + clinical, TO CONFIRM |
| D-5 | Access, retention and deletion rules for training data, artifacts and shadow logs | Per-child behavioural data keyed by pseudonym is personal data (GOVERNANCE G6) | Phase 0.0, and so every ingest, dataset and artifact from 0.3 on; shadow logs in 2.1 | Privacy / legal, TO CONFIRM |
| D-6 | Whether an instructional auto-apply pilot is ever run, and with which consent | ADR-004 keeps auto-landscape off until a consented pilot plus registry approval | Phase 4.3 | Product + clinical + legal, TO CONFIRM |
| D-7 | Where the consumer, MLflow and inference run outside a laptop | No staging or production environment exists | Phase 0.3, 1.3–1.5, 2 | Infrastructure, TO CONFIRM |

## Mapping to Jira

| Plan item | Jira ticket(s) | Note |
|---|---|---|
| 0.0 G6 minimum controls | AUX-132 (privacy items, related) | New ticket needed; depends on D-5 |
| 0.1 Capture contract (per exposure) | None | New ticket needed |
| 0.2 No raw ids in exports | None | New ticket needed |
| 0.3 Deploy `EventConsumer` | None | New ticket needed; depends on D-7 |
| 0.4 Dataset versions | AUX-117 (shared reconciler, related) | New ticket needed for the ML dataset |
| 1.1 Offline evaluation | None | New ticket needed |
| 1.2 Pinned training image | None | New ticket needed |
| 1.3–1.4 Registry and delivery | AUX-75 | Existing |
| 1.5 Inference observability | AUX-146 (Playtime RUM, related) | New ticket needed for inference |
| 2.0 Ranker through the gate | None | New ticket needed; depends on D-1; blocks 2.3 |
| 2.1–2.4 Shadow and canary | None | New tickets needed; 2.3 depends on 2.0; 2.4 depends on D-4 |
| 3.1–3.5 Closed loop | AUX-90 (advisory bandit), AUX-97 (forecast), AUX-129, AUX-130 | AUX-90 and AUX-97 also depend on D-2 / D-3 |
| 3.5 Gate integration | AUX-90 (merged as PR #184), AUX-120 (review gate) | |
| 4.1 G6 review | AUX-132 (privacy items) | Depends on D-5 |
| 4.2 CI completeness | None | New ticket needed |
| 4.3 Instructional pilot | AUX-90 AC (advisory release cycle) | Depends on D-6 |
