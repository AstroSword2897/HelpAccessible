# AV-01: Adaptive reducer and baseline verification

Part of the AuXel Engineering Verification Initiative, package **AV-01** (priority: critical).

**What this is.** It verifies that the existing code does what its requirements say. It does not rewrite or change
production code. Where the code and a requirement disagree, the disagreement is recorded for the owner to decide.

**What this is not.** This is engineering verification: correctness, consistency, determinism and constraints. It is
**not clinical validation**. Whether these state values are clinically appropriate, psychometrically valid or of
benefit to autistic children is a separate evidence requirement. Passing AV-01 must not be presented as clinical
validation.

## 1. Scope

| In scope | Code |
|---|---|
| Every `AdaptiveEventEnvelope` type (16) through `reduceAdaptiveState()` | `shared/adaptive/reducer.ts`, `events.ts` |
| Baseline initialisation | `deriveAdaptiveStateFromBaseline()`, `createAdaptiveStateVector()` (`model.ts`, `reducer.ts`) |
| Baseline reconciliation | `reconcileAdaptiveStateWithBaseline()` (`model.ts`) |

**Out of scope here:**
- policies and landscapes (AV-02);
- support level and the UI contract (AV-03);
- the server commit path in `server/adaptiveEngine.ts` (AV-03 or AV-12). This doc only notes what the engine does
  before calling the functions above.

**Dimensions:** functional correctness, data integrity, determinism, and safety and constraints are covered.
Operational reliability (persistence, failures) is covered later, by the integration packages. The sixth dimension,
measurement and interpretation validity, is **not** assessed: AV-01 checks the arithmetic, not what the numbers mean.

## 2. Method
1. **Requirements.** Section 3 takes them from the owner's specification (§2.1–2.2), the code comments,
   `docs/ADAPTIVE_UI_NOTES.md` and READY-1 §4.1. Each has an id.
2. **An independent reference.** `test/verification/adaptive/referenceReducer.ts` and `referenceBaseline.ts` are
   written from this doc, not from the code.
   - They import **no** production functions or constants, only types. A test enforces this by reading their imports.
   - The reference uses its own transition table and its own clamping.
3. **A case registry.** `test/verification/adaptive/cases.ts` holds the controlled input states and the event
   payloads:
   - every event type, from a mid state (the owner's ADP-001 state), a near-0 state and a near-1 state;
   - payload variants: count 1, 3, 20 and 50; intensity 0, 0.5 and 1; correct true and false; each channel;
   - invalid payloads, each of which must be refused.
4. **Execution.** The tests in `test/verification/adaptive/av01.*.test.ts` compare the production output with the
   reference for every case. `scripts/verification/av01-matrix.ts` writes the evidence matrix
   (`docs/verification/AV-01-matrix.md`) from the same cases, so the evidence can be regenerated and compared.
5. **Mutation checks.** Deliberately broken copies of the reducer and the baseline code must each fail a test
   (section 6).
6. **Reviewers.** The technical reviewer independently derives expected values for chosen rows. The operational
   reviewer is not needed for AV-01, because nothing here is observable in the app. The reviewer columns stay
   **Pending** until a reviewer fills them in. Only the reviewers may change them.

**Numbers.** Values are compared within an absolute tolerance of **1e-9**. The code doesn't round, so results carry
ordinary floating-point error: for example 0.4 + 0.08 = 0.48000000000000004. That is recorded as a finding, not
treated as a failure.

**Verdicts:** VERIFIED, PARTIALLY VERIFIED, FAILED, BLOCKED, INCONCLUSIVE, NOT TESTED, as defined by the initiative.

## 3. Requirements

### 3.1 State transitions (`reduceAdaptiveState`)
Every scalar is in [0, 1]. A "clamped change" means the field becomes `clamp(value + delta)`, applied in the order
listed. "Settle s" means every sensory channel becomes `clamp(channel − s)`.

| Id | Event | Required change (all other fields unchanged) |
|---|---|---|
| ADP-REQ-01 | `BASELINE_INITIALIZED` | No change |
| ADP-REQ-02 | `SESSION_STARTED` | sessionDemand set to 0.2; transitionReadiness +0.05; settle 0.3 |
| ADP-REQ-03 | `COMMUNICATION_SUCCEEDED` | Repeated `count` times (default 1): communicationAccess +0.08; regulationStability +0.03; settle 0.05 |
| ADP-REQ-04 | `VOICE_PLAYBACK_REQUESTED` | No change |
| ADP-REQ-05 | `PROMPT_STARTED` | sessionDemand +0.12; transitionReadiness −0.08; executiveFunctionSupportNeed +0.04 |
| ADP-REQ-06 | `PROMPT_COMPLETED` | sessionDemand −0.05; regulationStability +0.04 if correct, else −0.04; communicationAccess +0.02 if correct, else −0.01 |
| ADP-REQ-07 | `GAME_STARTED` | sessionDemand +0.10; interactionTolerance −0.02 |
| ADP-REQ-08 | `GAME_COMPLETED` | sessionDemand −0.04; regulationStability +0.03 if correct, else −0.03 |
| ADP-REQ-09 | `MODE_SWITCH_REQUESTED` | transitionReadiness −0.02 |
| ADP-REQ-10 | `REGULATION_ENTER_REQUESTED` | regulationStability +0.05; sessionDemand −0.05; transitionReadiness +0.08 |
| ADP-REQ-11 | `REGULATION_EXIT_REQUESTED` | transitionReadiness +0.14; regulationStability +0.10; interactionTolerance +0.05; sessionDemand −0.04; settle 0.3 |
| ADP-REQ-12 | `BREAK_REQUESTED` | sessionDemand −0.05 |
| ADP-REQ-13 | `STOP_REQUESTED` | sessionDemand −0.05 |
| ADP-REQ-14 | `SENSORY_OVERLOAD_DETECTED` (channel c, intensity i) | sensoryLoad[c] = max(sensoryLoad[c], i) (ADP-2 §3.4: a reading only raises load); regulationStability −0.2·i; interactionTolerance −0.15·i; sessionDemand +0.1·i |
| ADP-REQ-15 | `STABILITY_SIGNAL_RECORDED` | Each provided field (regulationStability, transitionReadiness, interactionTolerance) is set to its value; others unchanged |
| ADP-REQ-16 | `BASELINE_RECONCILED` | No change in the reducer (the engine reconciles instead; see 3.3) |

Cross-cutting requirements:

| Id | Requirement |
|---|---|
| ADP-REQ-20 | **Clamping:** every scalar output is in [0, 1], including from states near 0 and near 1 |
| ADP-REQ-21 | **Invalid events refused:** a wrong payload, unknown event type, wrong schema version or bad envelope throws, and no state is returned |
| ADP-REQ-22 | **Invalid input state refused:** a scalar outside [0, 1], NaN, a missing field or a wrong choice cap throws |
| ADP-REQ-23 | **No mutation:** the input state and event are unchanged afterwards, and the returned state is deep-frozen |
| ADP-REQ-24 | **Determinism:** the same state and event give equal output every time; no clock or randomness is involved |
| ADP-REQ-25 | **v1 states:** a stored v1 state (`schemaVersion: 1`, `cognitiveProcessingSpeed`) is migrated before reducing; the output is version 2 |
| ADP-REQ-26 | **`count` semantics (READY-1 §4.1):** an event with `count: N` gives the same state as N separate single events; no `count` equals `count: 1`; 0, 51 and non-integers are refused |
| ADP-REQ-27 | **Owner's ADP-001 example:** from communicationAccess 0.40, regulationStability 0.50 and sensory 0.30/0.40/0.20, one success gives 0.48, 0.53 and 0.25/0.35/0.15 |

### 3.2 Baseline initialisation (`deriveAdaptiveStateFromBaseline`)
A domain score s ∈ {1, 2, 3} is inverted to `(4 − s) / 3`, so a score of 1 (most support) gives 1, and 3 gives 1/3.

| Id | Requirement |
|---|---|
| BASE-REQ-01 | communicationAccess = score / 3 for the communication score (ADP-2 §3.1: 1 = "Limited / rarely" is low) |
| BASE-REQ-02 | regulationStability = score / 3 for the social score (ADP-2 §3.1) |
| BASE-REQ-03 | executiveFunctionSupportNeed = invert(adaptive score), a need, so limited means high (unchanged) |
| BASE-REQ-04 | interactionTolerance = score / 3 for the play score (ADP-2 §3.1) |
| BASE-REQ-05 | A missing domain score gives the placeholder 0.5 and lists the field in `unscoredFields`; no policy, heuristic or metric uses it, and a live event that changes it makes it real data (ADP-2 §3.2, Q3) |
| BASE-REQ-06 | presentationPacePreset = complexity / 3, where complexity is `recommendedComplexity` if given, else `complexityLevel` (default 1) |
| BASE-REQ-07 | supportLevel = `assessmentSupportLevel` if given, else 4 − complexity. transitionReadiness = invert(supportLevel); choiceLimitCap = 5 − supportLevel, within [1, 4] |
| BASE-REQ-08 | Sensory start values: sound 0.2 if sound is on, else 0.65; visual 0.25 / 0.55; haptic 0.2 / 0.5. The `supports` toggles mirror the input |
| BASE-REQ-09 | sessionDemand starts at 0.2; schemaVersion is 2; physical and advanced scores don't change the state |
| BASE-REQ-10 | **Invalid input refused:** a score or level of 0, 4, 1.5 or a string throws |
| BASE-REQ-11 | **Determinism and freezing:** equal input gives equal output; `createAdaptiveStateVector` returns a frozen state |

### 3.3 Reconciliation (`reconcileAdaptiveStateWithBaseline`)
The engine calls this for `BASELINE_RECONCILED`, after migrating the stored state (`shared/adaptive/snapshots.ts`).

| Id | Requirement (as the code comments and the owner's §2.2 describe it) |
|---|---|
| REC-REQ-01 | **Kept from the live state:** sessionDemand; regulationStability and interactionTolerance when scored (a placeholder takes the new baseline; ADP-2 §3.3) |
| REC-REQ-02 | **Taken from the new baseline:** presentationPacePreset, executiveFunctionSupportNeed, supports; communicationAccess = new baseline + `aacCommunicationGain` (Talk gains kept, Playtime changes dropped; ADP-2 §3.3, Q4) |
| REC-REQ-03 | **Sensory load:** the higher of the live and the baseline value, per channel (a reconcile never lowers live sensory load) |
| REC-REQ-04 | **transitionReadiness:** the average of the live and the baseline value |
| REC-REQ-05 | **Reproducible:** equal inputs give equal output; the inputs are not mutated |

## 4. Owner's specification compared with the code
These were found while writing section 3. Each is a question for the owner ("which is intended?"), not a defect
until the owner says so.

| # | Finding | Question |
|---|---|---|
| Q1 | The reducer accepts **16** event types; the owner's table (§2.1) lists 12 transitions across 6 of them. `REGULATION_ENTER_REQUESTED` also does sessionDemand −0.05 and transitionReadiness +0.08. `PROMPT_COMPLETED` also does communicationAccess +0.02 / −0.01. `REGULATION_EXIT_REQUESTED` also changes 4 more fields | Is the code's full list (3.1) the intended specification? |
| Q2 | **No rounding.** 0.40 + 0.08 is stored as 0.48000000000000004 | **Decided (owner, 2026-12-21): keep values unrounded; that is preferred.** Comparisons use the 1e-9 tolerance |
| Q3 | **A missing domain score counts as 2** (the middle level), so an unanswered domain looks like "some support needed" | **Decided (owner, 2026-12-21): an unanswered domain is marked for review later and not included.** Built in ADP-2 §3.2 |
| Q4 | **Reconcile replaces communicationAccess and executiveFunctionSupportNeed** with the baseline values, which drops what live events added (for example `COMMUNICATION_SUCCEEDED` +0.08 each). regulationStability and interactionTolerance, which also come from the baseline, are kept | **Decided (owner, 2026-12-21): Talk (AAC) gains are kept, Playtime gains are not.** Built in ADP-2 §3.3 |
| Q5 | **`SENSORY_OVERLOAD_DETECTED` sets the channel to the intensity**, so a reading lower than the current load lowers it (intensity 0 sets it to 0) | **Decided (owner, 2026-12-21): a reading only raises the load.** Built in ADP-2 §3.4 |
| Q6 | **`count`, numerically:** N successes in a row. **Semantically:** the tablet groups up to 20 taps within 3 seconds into one event, and still records each tap separately as `communication_tap` (READY-1 §4.1) | The numbers are verified here. Whether the tablet groups correctly is a client behaviour, verified in AV-03/AV-12 |

## 5. Results (2026-12-21, main at 513ba8b9)
- **Tests.** `test/verification/adaptive/`: 3 files, **304 tests, all passed**.
  - Transitions: 51 payload variants across the 16 event types, from each of the 5 controlled states (255 cases).
    Every case is compared with the reference, and also checked for range, determinism, no clock and no randomness,
    an unchanged input and a frozen output.
  - `count` 1–50 from every state. 25 refused events, 8 refused states, and a v1 migration case.
  - Baseline: 16 domain-level cases, the 256-input domain grid and the 512-input settings grid. 10 refused inputs.
  - Reconcile: 6 live states × 3 inputs, plus the v1 case.
  - Independence: the 3 reference files.
- **Matrix.** `docs/verification/AV-01-matrix.md`: **108 rows, 108 PASS, 0 FAIL**. Regenerating it gives an identical
  file (`--check`).
- **The owner's ADP-001 example** holds within 1e-9:
  - one success gives 0.48000000000000004, 0.53 and 0.25 / 0.35000000000000003 / 0.15000000000000002;
  - `count: 3` gives 0.64, 0.5900000000000001 and 0.15000000000000002 / 0.25000000000000006 / 0.05000000000000002.
- **Mutation checks, 32 of 32 caught.** Each of these one-line changes to the production code makes a verification
  test fail:
  - 22 in the reducer: every event's deltas, `count`, the settles, a flipped `correct`, a stop that does nothing, the
    overload rule, clamping, freezing and the v1 migration;
  - 1 in the event schema: the count limit;
  - 8 in the baseline and reconcile: the missing-score default, pace, complexity precedence, choice cap, a sensory
    start value, reconcile overwriting a live field, min instead of max, and no averaging;
  - 1 in the reference: importing a production function.

## 6. Mutation checks
`~/HelpAccessible-local-ci/av01/mutate.sh` (local tooling, outside the repo). Each mutant changes one thing in a
temporary copy of the production code and must make a verification test fail. Afterwards the files are restored and
checked.

## 7. Verdicts
**The code conforms to every requirement in section 3, and no test failed.** Where a verdict is less than VERIFIED,
the reason is an open owner decision or reviewer step, not a failure.

| Area | Requirements | Verdict | Why | Technical reviewer | Operational reviewer |
|---|---|---|---|---|---|
| Transitions in the owner's table (§2.1, 12 rows) | parts of ADP-REQ-03, 05, 06, 07, 10, 11 | **VERIFIED** | All 12 match, from 5 states | Pending | Not applicable |
| Transitions beyond the owner's table | the rest of ADP-REQ-01 to 16 | **PARTIALLY VERIFIED** | The code matches its own documented behaviour; whether that is intended is Q1 (owner) | Pending | Not applicable |
| Clamping, refusals, no mutation, determinism, v1 migration | ADP-REQ-20 to 25 | **VERIFIED** | | Pending | Not applicable |
| `count` | ADP-REQ-26 | **VERIFIED** (numbers); grouping on the tablet **NOT TESTED** here (Q6) | | Pending | Not applicable |
| ADP-001 example | ADP-REQ-27 | **VERIFIED** within 1e-9 | Unrounded values, as the owner prefers (Q2) | Pending | Not applicable |
| Baseline mapping | BASE-REQ-01 to 04, 06 to 11 | **VERIFIED** | 784 inputs | Pending | Not applicable |
| Unanswered domain excluded | BASE-REQ-05 | **VERIFIED** against the ADP-2 contract (Q3) | 256-input domain grid, plus `shared/adaptive/adp2.test.ts` | Pending | Not applicable |
| Reconciliation | REC-REQ-01 to 05 | **VERIFIED** against the ADP-2 contract (Q4) | | Pending | Not applicable |
| Sensory overload only raises load | ADP-REQ-14 | **VERIFIED** against the ADP-2 contract (Q5) | | Pending | Not applicable |
| Measurement and interpretation validity | — | **NOT TESTED** (out of scope) | | — | — |

**AV-01 overall: PARTIALLY VERIFIED.** The implementation conforms. Still open:
- the owner's decision on Q1;
- independent derivation of chosen matrix rows by the technical reviewer.


**Update (ADP-2, 2026-12-21).** Q3, Q4 and Q5 are built (`docs/backlog/ADP-2-baseline-direction-unscored-reconcile.md`),
and so is the score-direction fix: a limited answer gives low communicationAccess, regulationStability and
interactionTolerance. The reference, the requirements above and the matrix follow the ADP-2 contract.

**Next.** AV-02 (policies and landscapes) is not started; it begins only once the owner says so.
