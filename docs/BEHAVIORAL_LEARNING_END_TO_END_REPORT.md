# AuXel behavioural learning, adaptive engine and Playtime: end-to-end intent and gap report

Status: 2026-10-07. Repository: `main` @ `9167fcc` plus the open branches named in §9.

## How to read this report

- **Intent** is quoted or paraphrased from a named source: the Jira export, a doc, or an ADR.
- **Today** is what the code on `main` does, with a file reference.
- **Gap** is the difference between the two.
- **Proposal** marks my design recommendations; they're not existing requirements.
- **TO CONFIRM** marks a product, clinical, safety or privacy decision that belongs to an owner.

**Sources**
- Jira export (`AUX-90`, `97`, `120`, `128`, `129`, `130`, `137`–`146`).
- [ML_TARGET_PLAN.md](ML_TARGET_PLAN.md) and [ML_SYSTEMS_REVIEW.md](ML_SYSTEMS_REVIEW.md).
- [BEHAVIORAL_LEARNING.md](BEHAVIORAL_LEARNING.md) and [PLAYTIME_STATUS.md](PLAYTIME_STATUS.md).
- [ADR-004](adr/004-instructional-safety-decision.md).
- The code under `shared/behavior`, `shared/adaptive`, `shared/instructional-safety`, `server/` and
  `client/src/`.

---

## 1. Summary

AuXel has three systems that learn from or respond to a child, plus one planned learning layer. They
deliberately touch each other only at fixed points.

| System | Who it serves | What it decides | How it decides today | Intended end state |
|---|---|---|---|---|
| **Behavioural learning module** | Caregiver (and therapist read access) | Which patterns are present and which interventions to suggest | Deterministic rules B1–B7, no model | Deterministic and auditable. Adds generalization, prompt-fading and FCT insight (AUX-129) and an additive forecast that never alters existing confidence (AUX-97) |
| **Adaptive engine** | Child (the tablet's layout) | Landscape, choice count, sensory intensity, visible modes | Event-sourced reducer, then fixed policy rules, then the safety gate | The same deterministic chain stays final authority. A learning policy may *propose* through the gate (AUX-90) |
| **Playtime** | Child (game world) | World state, activities, reinforcement, session ending | Partly built; behaviour-blind by rule | A persistent world with caregiver-bounded choice, non-clinical reinforcement, predictable endings and a caregiver-led real-world bridge (AU-PLAY-01…10) |
| **Learning layer (planned)** | Proposes to the adaptive engine and the AAC ranker | Which support, ranking or prompt level to propose next | Nothing runs. The only trained artifact is a count model that can't load by default | A **sequential reinforcement-learning** policy (ML_TARGET_PLAN §4) that only proposes candidates through `evaluate()`, learns from observable outcomes, and is proven in shadow first |

The non-negotiable rule from ML_TARGET_PLAN §1 and ADR-004: **any model is a proposer, never an
authority.** Every change to what a child sees must pass `evaluate()` → `commit()`. Crisis and SOS
stay outside that gate.

**The five findings that matter most for this plan:**
1. **No learning loop exists.** No captured candidate sets, no dataset versions, no loadable model,
   no shadow evidence (ML_SYSTEMS_REVIEW scorecard). A sequential RL policy can't be trained or
   evaluated until the capture contract (ML_TARGET_PLAN Phase 0.1) ships.
2. **Today's logging can't support off-policy RL.**
   - The current system chooses deterministically and logs no action probabilities, so logged data
     covers only the actions that policy took.
   - No offline method can show that a different policy would do better, outside that coverage.
   - Learning a better sequential policy needs logged propensities and *some* controlled
     exploration. Allowing exploration on children is a clinical and safety decision (§4.6).
3. **An approved proposal still can't reach the child.**
   - Review-queue approval (`registerInstructionalSafetyRoutes.ts:112`) writes a decision row.
   - The adaptive engine never reads that row back. It calls `resolveGatedAdaptiveView` without
     `reviewQueueApproved`.
   - So even a reviewer-approved ML proposal never changes the layout (AUX-91 DR-17). The planned
     "advisory, then reviewer-approved" path has no delivery step.
4. **Child-facing adaptation is narrower than the design suggests.**
   - Under every flag setting, only `ADAPTIVE_DEFAULT` and `MINIMAL_OVERLOAD` reach the child.
   - Once sound or visual load reaches 0.85, `MINIMAL_OVERLOAD` doesn't clear on its own (AUX-91
     golden, DR-17 and DR-18).
5. **Playtime must stay outside any learning loop.**
   - AU-PLAY-06, 07 and 08 forbid inferring interest from play frequency, engagement-maximising
     mechanics, and automatic behavioural events.
   - A learning policy must therefore never optimise Playtime engagement or read Playtime telemetry
     as evidence.

---

## 2. The whole system in one picture

```
                         ┌──────────────────────── caregiver ────────────────────────┐
                         │ ABC log · care plan · outcomes · journey · crisis banner   │
                         └───────────▲───────────────────────────┬────────────────────┘
                                     │ recommendations           │ ABC events, completions,
                                     │ (deterministic)           │ real-world observations (AU-PLAY-08)
┌──────────── child tablet ───────────┴──────────┐   ┌────────────▼─────────────────────────────┐
│ Talk (AAC board) · Learn · Playtime (My World) │   │ BEHAVIOURAL LEARNING MODULE              │
│ Break / Stop / Help · regulation mode          │   │ B1 window → B2 match → B3 score →        │
└──┬───────────────┬──────────────────┬──────────┘   │ B4 infer → B6 recommend → B7 adverse     │
   │ tablet events │ adaptive events  │ Playtime     └────────────▲─────────────────────────────┘
   │               │                  │ (behaviour-blind)         │ tablet_events, behavior_events
   │               ▼                  ▼                           │
   │   ┌──────────────────────┐  ┌──────────────────────┐        │
   │   │ ADAPTIVE ENGINE      │  │ PLAYTIME             │        │
   │   │ reducer → policies → │  │ world · missions ·   │  never reads behavioural data,
   │   │ GATE → uiContract    │  │ reinforcement ·      │  never writes it
   │   └──────────▲───────────┘  │ session machine      │
   │              │ candidates   └──────────────────────┘
   │   ┌──────────┴───────────────────────────────────────────┐
   │   │ INSTRUCTIONAL SAFETY GATE  evaluate() → commit()      │◀── ML candidates only
   │   │ instructional_decisions (every decision, rejects too)  │    {source:"ml", mlTargetLabel}
   │   └───────────────────────────────────────────────────────┘
   │                                        ▲
   ▼                                        │ proposals (advisory)
 outbox → Redis stream → event warehouse → dataset → features → SEQUENTIAL RL POLICY (planned)
                                                           ▲            │
                                                    observable rewards  └→ shadow → canary → serve
 CRISIS (outside the gate): SOS · child safety signal · pattern threshold → delivery
```

---

## 3. Behavioural learning module

### 3.1 Intent

- **Caregiver-facing closed loop** (BEHAVIORAL_LEARNING.md): events → patterns → recommendations →
  care plan → outcomes, then back into the next computation.
- **Recommendation ranking is deterministic TypeScript**, with no LLM.
- **Function hypotheses** from the learner journey are never `confirmed: true`.
- **Every recommendation traces** to a deterministic rule (AUX-97 AC).
- **The loop is meant to grow** (Jira):
  - **AUX-129, behavioural intelligence:**
    - **(a) generalization tracking:** independent use by context (clinic, home, school, community),
      flagging gaps such as "BREAK established in clinic, not at school";
    - **(b) prompt-fading intelligence:** where the child sits on the hierarchy (independent → visual
      cue → gesture → verbal → model → full assistance), with an *independence rate* (independent
      responses ÷ communication opportunities) as the core progress metric;
    - **(c) functional communication replacement (FCT):** detect sequences such as transition →
      escalation → demand removed, and suggest replacement phrases for caregivers to teach.
  - **AUX-130, developmental growth engine:**
    - a language ladder for the same function at rising complexity ("MORE" → "MORE TIME" → "FIVE MORE
      MINUTES" → "Can we do this after lunch instead?");
    - an interest-based expansion chain: naming → commenting → favourites → questions → facts →
      reciprocal exchange;
    - tiered applicability measurement in place of blended adoption percentages.
  - **AUX-97, forecast:** a *separate* model writes a new field, such as `forecasted_plateau_risk`.
    It never changes existing confidence, and detection stays deterministic.

### 3.2 Today

| Stage | Code | Behaviour |
|---|---|---|
| Ingest | `POST /api/tablet/events`, `POST /api/behavior-events` | Tablet events deduplicated by `client_event_id`. ABC events (antecedent, behaviour, consequence, severity, context tags, familiarity, `analysis_period`) go to the outbox |
| B1 Window | `windowing.ts` | 28-day window split into recent and prior halves |
| B2 Match | `patternDetection.ts`, `engine/matchers/*` | 10 pattern IDs, conflict resolution, cap of 10 |
| B3 Score | `scorePatterns`, `outcomeCalibration.ts` | Confidence from counts, calibrated by outcomes |
| B4 Infer | `inferenceEngine.ts` | Rule narratives R1–R7, at most 4 |
| B6 Recommend | `interventionRules.ts` | Pattern → catalog intervention, with cooldowns, contraindications and `effectivePriority` (which folds in `pattern.confidence`, `:280-288`) |
| B7 Adverse | `detectPossibleAdverse` | Flags rising high severity after recent completions |
| Care plan | `carePlanPatch.ts`, `behaviorAuditService.ts` | Append-only items with `interventionId`, `sourcePatternId` and an idempotency key |
| Journey | `shared/behavior/journey/*` | Prompt levels `full / partial / gesture / independent`; gates such as `GATE_ACCURACY_STABLE` (≥ 70 % over 5 sessions) and `GATE_PROMPT_REDUCED` |
| Crisis | `crisisEngine.ts` | Triggers `pattern_threshold`, `caregiver_sos`, `recommendation_neglect` and `child_safety_signal`, with suppression windows |

### 3.3 Gaps to the intended module

| Intended | Today | Gap |
|---|---|---|
| Generalization by context (AUX-129a) | ABC has `context_tags` and familiarity, and tablet events carry no context | Neither has a setting dimension (clinic / home / school / community) |
| Prompt-fading hierarchy (AUX-129b) | 4 journey levels (`full`, `partial`, `gesture`, `independent`) | The intended hierarchy has 6 levels, with visual cue, verbal and model distinct. No independence-rate metric, and no definition of "communication opportunity" (the denominator) |
| FCT replacement suggestions (AUX-129c) | A→B correlation patterns and the `PAIR_ESCAPE_LOOP_WITH_REQUESTING` intervention | No sequence detector for transition → escalation → demand removed; no phrase suggestions |
| Language ladder (AUX-130) | Communication board, complexity levels 1–3 | No function-by-complexity ladder |
| Additive forecast (AUX-97) | Nothing | Needs DR-08 (is a child-level forecast allowed, on which observable target, who sees it). An invariance test is planned (AUX-97 F-1a, the next ticket) |

**Boundary that must hold:** the behavioural module is not where reinforcement learning acts.
- Its recommendation ranking is promised to be deterministic and traceable.
- A learning policy may add a separate field (AUX-97), or propose supports through the gate.
- It must never change `pattern.confidence` or `effectivePriority`.

---

## 4. The learning layer: sequential reinforcement learning

ML_TARGET_PLAN §4 names **sequential RL** as the primary recommendation. **Inconsistency to fix in
that doc:** §3.2, §5 and line 153 still say "contextual bandit (or light RL)". This section assumes
sequential RL, as requested, and says where a bandit is the safer first step.

### 4.1 Why sequential and not a one-step bandit

- A bandit treats each decision as independent. That fits *one* ranking of AAC tiles.
- Most of what AuXel wants to improve plays out over a sequence:
  - prompt fading (each prompt level changes how the next trial goes);
  - landscape and support choices across a session;
  - the language ladder and generalization over weeks.
- In those decisions the action now changes the state later, which is the defining property of an
  MDP.
- **Proposal:** ship the AAC ranker as a contextual bandit first. It's a single step, has the
  shortest feedback and the least risk. Model prompt fading and session supports as a constrained
  MDP once the capture contract and shadow infrastructure exist.

### 4.2 Formulation (proposal)

**A constrained MDP per child**, with these elements:
- **Episode:** one tablet session (`SESSION_STARTED` → end or timeout). For prompt fading, one skill
  target across sessions.
- **Time step:** one decision point, for example: a trial is about to start; a board is about to
  render; a support could be offered.
- **State `s_t`** (observable features only):
  - recent tablet events (taps, mode switches, prompt starts and completions, Break/Stop);
  - the current prompt level and recent responses per skill target;
  - board and catalog version, time of day, session elapsed;
  - caregiver observations (ABC fields, real-world observations from AU-PLAY-08);
  - the deterministic adaptive vector, as features. **TO CONFIRM:** some of its names
    (`regulationStability`, `executiveFunctionSupportNeed`) read like inner states. They're computed
    from events, but they must never become *targets* (banned list).
- **Action `a_t`:** one candidate from a fixed, safe action set, for example:
  - a tile ranking within safety tiers;
  - a prompt level for the next trial (the next step on the hierarchy);
  - offering a support (visual schedule, break offer, fewer choices, lower sound);
  - "no change". This is always allowed, and is the default.
- **Action mask:** applied *before* the policy chooses. It removes actions that would:
  - hide Talk;
  - go below `choiceLimitCap`;
  - cross safety tiers;
  - leave the caregiver's configured bounds.

  These mirror `evaluate()`, so the policy never even scores an illegal action. `evaluate()` still
  checks again.
- **Reward `r_t`:** observable outcomes only. D-2 decides which. Candidates from ML_TARGET_PLAN §4:
  - time-to-tap;
  - acceptance of a proposed support;
  - a later *independent* response (prompt level `independent` and correct);
  - an independence rate trending up (AUX-129b).
- **Constraints (not rewards):**
  - Break/Stop rate, fallback rate, crisis signals.
  - These are bounded by a budget rather than optimised. Rewarding fewer Break/Stop presses would
    teach the policy to discourage children from asking for a break, which is unsafe.
  - **TO CONFIRM (D-2):** whether Break/Stop are constraints or rewards. I recommend constraints.
- **Never in the reward:**
  - engagement, time in app, session length;
  - any banned inner-state label (engagement, anxiety, motivation, cognitive load, frustration,
    attention, cognitive ability, intent, non-compliance, stimming, internal state);
  - anything from Playtime.
- **Discount `γ`:**
  - short horizons in-session (γ ≈ 0.9 over trials);
  - prompt fading across sessions needs a longer horizon;
  - the clinical team decides what "later independence" window counts (TO CONFIRM).

### 4.3 How it would learn (proposal)

1. **Offline first.** Train from logged data only, never by acting on children.
2. **Behaviour-cloning baseline.** Fit the current deterministic policy plus the count model. That's
   the reference every candidate must beat.
3. **Conservative offline RL.** Use a method that stays close to logged behaviour (CQL, BCQ or
   IQL-style constraints) and refuses actions with little data support. Children's data is small
   and sparse.
4. **Pooled model with per-child adaptation.** Hierarchical or partial pooling: a population policy,
   adjusted per child as data accumulates. A per-child-only model won't have enough data.
5. **Off-policy evaluation** before any shadow: weighted importance sampling and doubly-robust
   estimates against logged propensities. Report confidence intervals, and promote only when the
   lower bound beats the baseline. ADR 005's promotion bars apply.
6. **Shadow** (ML_TARGET_PLAN Phase 2.1): the policy proposes, the gate logs, the child sees the
   deterministic choice. Compare proposals with what happened.
7. **Canary and review** (D-4): a hashed cohort, with proposals still going through review or a
   consented pilot (D-6).
8. **Retrain loop** (Phase 3.4): weekly and drift-triggered, through dataset → train → evaluate →
   register → shadow.

### 4.4 What the data must contain for this to be possible

Extending the capture contract (ML_TARGET_PLAN §3):

| Field | Why sequential RL needs it | Today |
|---|---|---|
| Ordered candidate set shown | The action space at each step | Not stored |
| Action taken, and by which policy | Credit assignment | Partly: `instructional_decisions` logs gate decisions; tile rankings aren't stored |
| **Propensity**: the probability the logging policy gave the action | Off-policy evaluation is impossible without it | Not stored anywhere. The current policy is deterministic (propensity 1 or 0) |
| Model version and confidence | Reproducibility, drift | Returned by inference, not stored |
| Outcome events with timestamps | Reward and next state | Tablet events exist; prompt levels exist in the journey; no setting/context field |
| Episode boundaries | Returns over a session | `SESSION_STARTED` exists; no session end on the tablet; Playtime's session machine is separate and has no client caller (AUX-137 D4) |

### 4.5 Integration with the safety gate (required, exists today)

The policy emits `{ source: "ml", actionId, mlTargetLabel, payload }`, then:
1. `evaluate()` checks the permitted label first. Only `observable_independent_accuracy`,
   `observable_prompt_level` and `observable_self_latency_change` are permitted.
2. No shortcut approvals for ML, and the halts apply.
3. `canAutoApply` applies ML only with reviewer approval (PR #184).
4. Every decision is written to `instructional_decisions`.

**Missing delivery step (finding 3):** approval never reaches the child. The adaptive engine
recomputes the view without `reviewQueueApproved` and never reads approved rows.

**Proposal:** a reviewed-approval read path, so an approved, unexpired proposal is applied on the
next view. It needs its own tests and safety review (DR-17).

### 4.6 Exploration: the decision RL can't avoid

A policy can learn only about actions it has seen tried.
- Today's system is deterministic, so a learned policy can at best copy it.
- The options, all TO CONFIRM (clinical, safety, legal):
  - **(a) No exploration.** The policy only re-ranks within what the deterministic system already
    does. That's safe but has a low ceiling.
  - **(b) Clinician-defined safe set.** A small randomisation among actions all judged clinically
    equivalent (for example, which of two approved visual supports to offer first), with logged
    propensities. Needs consent.
  - **(c) Caregiver- or therapist-chosen actions logged as natural variation.** No randomisation,
    weaker identification.
- **Recommendation:** (b), inside a consented pilot (D-6), or (c) if consent isn't obtained.

### 4.7 Where the policy may and may not act

| Surface | May the learning policy propose here? | Basis |
|---|---|---|
| AAC tile ranking within safety tiers | Yes, after D-1 decides whether it goes through `evaluate()` | ML_TARGET_PLAN §1 gap, D-1 |
| Adaptive supports and landscape | Yes, as advisory candidates (AUX-90); needs DR-05 for the target and DR-17 for delivery | ADR-004, AUX-90 |
| Prompt level / instructional ladder | Yes: `observable_prompt_level` is a permitted target | `mlTargetLabels.ts`, AUX-129b |
| Caregiver recommendations (behavioural module) | Only as a separate additive field, never changing ranking or confidence | AUX-97 AC, BEHAVIORAL_LEARNING guarantees |
| Crisis | No. Outside the gate, and halts must never suppress `child_safety_signal` | ADR-004 §4 |
| Playtime | No. Behaviour-blind; no inferred interest; no engagement optimisation | AU-PLAY-01, 06, 07, 08 |

---

## 5. Adaptive engine

### 5.1 Intent

- **Deterministic.** A child's event stream maps to a UI contract (ARCHITECTURE.md L3), so the tablet
  becomes simpler, calmer or more structured when the child needs it.
- **Talk is always available.**
- **Safety is never bypassed:**
  - the reducer's safety-override path is the sole authority (AUX-120);
  - a model may only propose (AUX-90).

### 5.2 Today (verified by the AUX-91 golden test)

1. **Reducer** (`shared/adaptive/reducer.ts`): 16 event types adjust a state vector of 7 scalars,
   a 3-channel sensory load and a block of supports. Examples:
   `SENSORY_OVERLOAD_DETECTED` sets the channel load and lowers regulation; `PROMPT_STARTED` raises
   session demand.
2. **Policies** (`policies.ts`): 8 rules in priority order (safety 400, stability 300, support 200,
   defaults 100). Each target key is claimed once.
3. **Gate** (`gate.ts`): policy and heuristic candidates → `evaluate()` → `canAutoApply` → filtered
   evaluation → landscape → `uiContract`.
4. **What actually reaches the child:**
   - only the safety allowlist (critically low regulation, or sound ≥ 0.85 → `MINIMAL_OVERLOAD`
     and/or lower audio);
   - the choice floor;
   - learner requests.
5. **Why the rest never applies:**
   - every registry strategy is `emerging` evidence with `requiresHumanReview`;
   - the engine never passes `reviewQueueApproved`.
   - So `CALM_REGULATION`, `STRUCTURED_AAC`, `FOCUSED_LEARNING`, single focus and transition gating
     are logged but never applied, under every flag setting (DR-17).
6. **Sticky overload:**
   - after sound or visual reach 0.85, the layout stays `MINIMAL_OVERLOAD` across sessions until a
     lower reading arrives on that channel;
   - neither session start nor a baseline reconcile lowers it (DR-18).

### 5.3 Defects confirmed in code (from the AUX-124 list)

| Finding | Evidence | Effect |
|---|---|---|
| `clampChoiceLimit(NaN)` returns the *maximum* | `model.ts:107-108`; `clampAdaptiveValue` returns the minimum (`:103`) | Fails open on bad input |
| The choice "limit" policy raises the ceiling | `uiContract.ts:63-69` uses `Math.max(raw, cap)` | `support-high-executive-need` sets 4, which can only raise, never lower |
| `SET_INTERACTION_DENSITY` is never read | `uiContract.ts` sets density from the landscape or single focus only | The `support-slow-processing` rule has no effect |
| Visual and haptic sensory actions are dropped | `selectedSensoryIntensity` reads only the `all` and `audio` channels | — |
| `vibrationEnabled`, `forbiddenActions`, `sensoryIntensity` | Never read on the child tablet; the last two only on the caregiver dashboard | No defence in depth |
| No screen-reader announcement | The transition-gate toast (`ChildTablet.tsx:561-565`) calls `toast` directly, not `announce` | A screen-reader user misses the "tap again" step |
| Tautological tests | `maxSimultaneousChoices <= 4` is asserted in 3 files although the schema guarantees it; `l123Inventory.test.ts` asserts `expect.any(Number)` | They can't fail |

### 5.4 Intended end state (proposal)

- **Fix the fail-open paths first:** `clampChoiceLimit`, the `Math.max` ceiling, and the dead density
  action. They change what the child sees, so update the golden file deliberately.
- **Decide DR-17 and DR-18** before adding any learned proposals. Otherwise learned proposals would
  be optimised against a layout set that never changes.
- **Keep the AUX-91 golden as the oracle.** Any service extraction or policy change must reproduce
  it, or update it on purpose with review.

---

## 6. Playtime: the intended complete interactive experience

### 6.1 The child's session, end to end (intent from AU-PLAY-01…10)

1. **Caregiver sets the bounds** (AU-PLAY-02):
   - Playtime on or off per child;
   - allowed worlds, domains and communication modalities;
   - session length, sensory intensity, reduced motion, sound;
   - required activities.
   - Caregiver settings always win.
2. **Child mode** (AU-PLAY-01, 02):
   - the tablet is pinned to one child;
   - child mode can't cross into caregiver areas;
   - every Playtime API uses the pinned child, never a client-supplied id;
   - the global kill switch and the per-child flag are both enforced on the server.
3. **Session starts** (AU-PLAY-01 state machine): `AVAILABLE → STARTING → ACTIVE → ENDING →
   COMPLETED`, with heartbeat and time limits.
4. **My World** (AU-PLAY-03):
   - one persistent universe with **Train Station** and **Dino Dig**;
   - the child returns to the same world with non-clinical progress kept.
5. **Interactive environments** (AU-PLAY-04):
   - Train Station: choosing, manipulating, sequencing, communication, exploration, structured
     activities;
   - Dino Dig: exploration, manipulation, discovery, communication, embedded activities.
6. **Missions** (AU-PLAY-06):
   - a Zod-validated activity contract: interaction type, communication mode, context, duration,
     trial structure, success criteria, retry, accessibility, reinforcement, optional real-world
     extension;
   - lifecycle `AVAILABLE → SELECTED → STARTED → ACTIVE → COMPLETED / ABANDONED`;
   - availability precedence: caregiver settings → *established* interest → defaults;
   - interest is never inferred from how often the child plays something.
7. **Choice and reinforcement** (AU-PLAY-07):
   - the child chooses among caregiver-approved activities, locations and elements;
   - reinforcement is deterministic and non-clinical: build, discover, collect, unlock;
   - prohibited: XP, leaderboards, streaks, loot boxes, infinite reward chains, stopping penalties,
     retention manipulation.
8. **Communication is always there:** the AAC shadow row (I / Want / Help / More / Stop / Go) and
   Neutral Stop stay usable over every layer (PLAYTIME_STATUS).
9. **Predictable ending** (AU-PLAY-07): finish, stop or break; no punishment; earned progress kept.
10. **Real-world bridge** (AU-PLAY-08):
    - a mission may suggest "Try this during snack time";
    - the caregiver decides, does it with the child, and records an observation;
    - no automatic inference of compliance, frustration, overload or mastery;
    - no automatic `createBehaviorEvent`.
11. **Telemetry** (AU-PLAY-09, 10):
    - product events (`WORLD_ENTERED`, `ACTIVITY_SELECTED`, …) and performance RUM;
    - neither may become clinical evidence.
    - Performance targets:
      - cached load ≤ 2.5 s, cold load ≤ 4.0 s;
      - ≥ 30 FPS;
      - interactive p95 ≤ 4,000 ms.
    - Rollback when more than 15 % of sessions run below 30 FPS, or interactive p95 exceeds 4,000 ms.

### 6.2 Today

| Step | State | Evidence |
|---|---|---|
| Caregiver bounds | Settings route and card exist (`registerPlaytimeSettingsRoutes.ts`) | AU-PLAY-02 estimates about 20 % of its scope |
| Child mode and binding | Settings and session routes pin the child-mode child (session routes since #182, AUX-137 D1) | `registerPlaytimeSessionRoutes.ts` (`assertChildModeChild`) |
| Kill switch on the server | Added for the session, world-state and settings routes in #182 | AUX-137 |
| Session state machine | Server routes exist; **no client caller**. The lifecycle UI waits on DR-11 | AUX-137 D4 |
| My World | World-state routes and a universe map exist (`/api/learn-and-play/world-state`) | AU-PLAY-03 estimates about 15 % |
| Environments | Themed `StorybookFrame` layers and trials; not fully interactive environments | AU-PLAY-04 |
| Missions | `activityDefinition.ts`, `MissionCard` built inline on the caregiver dashboard | AU-PLAY-06 |
| Reinforcement | A star jar and an append-only `lap_star_ledger` (migration 062) | **TO CONFIRM (product):** is the star jar (`nextMilestone=150`) compatible with AU-PLAY-07's ban on infinite reward chains and retention mechanics? |
| Real-world bridge | Not built | AU-PLAY-08 |
| Telemetry | RUM measures interactive time, FPS, load-cache split and trial transitions (AUX-146 branch). Product events are a DEV-only shim | AU-PLAY-09, 10 |
| Isolation | `check:playtime-blm`, `scoringIsolation.test.ts`, banned-field CI | Rule 2 |
| Rollout | Illustrated percent is 0; the kid path is dark until the legal gate signs; household gates are pending | PLAYTIME_STATUS |

### 6.3 How Playtime relates to the learning layer

- It doesn't, by design: Playtime is a separate product surface.
- **What is allowed:** a caregiver's *recorded* real-world observation (AU-PLAY-08) can later enter a
  separate, governed clinical workflow. Only explicitly, never automatically.
- **Requirement for the learning layer:** the training pipeline must exclude Playtime telemetry, and
  CI should enforce that (proposal: extend `check:playtime-blm` to the `mlplatform` dataset builder).

---

## 7. Cross-cutting requirements

| Area | Requirement | State |
|---|---|---|
| Safety gate | Single permission check and single writer | Exists; delivery of approved proposals missing (finding 3) |
| Crisis | Outside the gate; halts never suppress child safety signals | Exists. Multi-instance issues are tracked as MI-1 and MI-2 |
| Privacy | Hashed ids only in training data; deletion per child | The training export writes raw `child_id` (ML_SYSTEMS_REVIEW). A deleted child's `skill_assessments` rows remain on every database (AUX-79 DR-15) |
| Data contracts | Runtime-validated contracts between services | The inference zod schemas only generate JSON Schema; neither side validates at runtime. Python lacks the length caps and `extra="forbid"` (AUX-75 findings) |
| Observability | Every alert able to fire; per-instance identity | Fixed on PR 188 / AUX-146 branches. Inference metrics are two gauges with no HELP/TYPE |
| Evidence quality | Tests that can fail | Tautologies found in `shadowScoring.test.ts:43`, adaptive tests, and the auth hash-parity test |

---

## 8. Sequenced roadmap (proposal, aligned to ML_TARGET_PLAN phases)

| Order | Work | Unblocks | Needs decision |
|---|---|---|---|
| 1 | Capture contract, **including propensity, episode boundaries and context/setting** | Everything after | D-2 (what counts as an opportunity or outcome) |
| 2 | No raw ids in exports; deploy the event consumer; dataset versions | Training on real data | D-5, D-7 |
| 3 | Fix the adaptive fail-open paths; decide DR-17/18; reviewed-approval delivery path | Any learned proposal reaching a child | DR-17, DR-18 |
| 4 | Count model real end to end (registry, delivery, metrics); AAC ranker as a contextual bandit in shadow | First real model and shadow evidence | D-1, D-4 |
| 5 | Offline RL for prompt fading (`observable_prompt_level`) with off-policy evaluation | Sequential policy evidence | D-2, D-3, DR-05 |
| 6 | Shadow → consented pilot with a clinician-defined safe exploration set | Live learning | D-6, exploration choice (§4.6) |
| 7 | AUX-129 metrics (independence rate, generalization by setting) as rewards and caregiver insight | The behavioural intent | Clinical definitions |
| 8 | Playtime AU-PLAY-03…08, kept isolated from 1–7 | The child experience | DR-11, DR-12, DR-13, legal gate |

---

## 9. Decisions the owners must make (TO CONFIRM)

| ID | Question | Owner |
|---|---|---|
| D-1 | Do AAC rankings go through `evaluate()`? | Architecture + product safety |
| D-2 | Which observable outcomes form the reward, and are Break/Stop constraints or rewards? | Product + clinical + ML |
| D-3 / DR-05 | Which permitted target label(s) may the policy use? | Product + safety |
| D-4 | Who approves shadow → canary → expansion? | Product + clinical |
| D-5 | Access, retention and deletion for training data and logs | Privacy / legal |
| D-6 | Is there ever a consented auto-apply pilot? | Product + clinical + legal |
| D-7 | Where the warehouse, MLflow and inference run | Infrastructure |
| New | Is controlled exploration (§4.6) allowed, and in what form? | Clinical + safety + legal |
| New | Horizon and discount: what time window of "later independence" counts as success? | Clinical |
| DR-16 | Definition of "unchanged from the child's perspective" (AUX-91) | Product / architecture |
| DR-17 | Should a review-queue approval ever change the child's layout? | Safety / product |
| DR-18 | How does a high sensory load clear? | Safety / product / clinical |
| New | Is the star jar compatible with AU-PLAY-07's prohibitions? | Product |

**Branch state referenced in this report:**
- PR 188 `fix/otel-instance-identity`;
- PR 189 `feat/aux-60-voice-observability`;
- `feat/aux-146-playtime-rum`;
- `test/aux-79-assessment-060-move`;
- `test/aux-91-adaptive-golden-fixture-conformance`.
