# BLM audit and program review (C0)

| | |
|---|---|
| Audit date | 2026-11-04 |
| Baseline | `origin/main` @ `aff2104fbf564f3de3766ff4d345c78e7b55c69a` (clean worktree; no application, schema, migration or configuration change) |
| Scope | The Behavioral Learning Module (BLM), plus only the parts of RAG, the evidence foundation, the proposed knowledge graph and the observation workstream that touch it. Not a repository-wide audit. |
| Program reviewed | "AuXel production-readiness program", owner plan v5 (Workstreams A, B, C; Phases 0–7) |
| Status vocabulary | PASS / FAIL / PARTIAL / NOT_TESTED / NOT_APPLICABLE; findings are CONFIRMED / PARTIAL / REJECTED / NOT_TESTED |

**Who the BLM serves.** The parent of an autistic child aged about 6–12 whose skills, learned in structured settings, don't carry over reliably to home, school, transitions and hard moments. The BLM should show, in a way the parent can understand and without constant logging:
- what it observed;
- why a suggestion appeared;
- what the suggestion supports;
- what is missing;
- what the limits are;
- when to involve a professional.

**How every finding was established.**
- **Code reading** at the baseline SHA, with file:line references.
- **Reproduction tests**, run in the audit worktree only: `shared/behavior/__audit__/c0Reproductions.test.ts`, 17 tests, all pass. They are not merged; they pin today's behaviour, defects included, on purpose. A copy is kept at `~/.auxel/blm-audit/`.
- **Baseline runs:**

| Run | Result |
|---|---|
| `tsc --noEmit` | exit 0 |
| BLM and RAG suites (`shared/behavior`, `server/behavior*`, `server/crisisBehaviorInput`, `server/blmVerification`, `server/routes/registerBehaviorRoutes*`, `shared/rag`, `server/rag`) | 49 files, 406 tests passed |
| Full `vitest run` | 440 files passed, 4 skipped; 5,640 tests passed, 16 skipped; exit 0 |

  `node_modules` was shared from the main checkout. The dependency lockfile matches `main`; `package.json` differs only by four script entries.
- **Nothing here was measured in real use with families.** Every statement about real-world validity is marked NOT_TESTED.

> **Update 2026-11-05.** Four stacked PRs (rulesets `blm-ruleset-3` to `-6`) fix the measurement defects that have a clear correct answer: B-01, B-02, B-03, B-04, B-05, B-07 (root cause), B-06 (bookkeeping), the overclaiming labels, the calm-break counting unit, `SEVERITY_EASING` sufficiency, and the unreachable R2. They also guard R1 against missing tablet data, which this audit missed: R1 raised an urgent review from a recovery rate of 0 when there was no tablet data. Intended behaviour, results and the deferred list are in [BLM_MEASUREMENT_FIXES.md](../behavior/BLM_MEASUREMENT_FIXES.md); per-finding status is in section B.4. The safety verdict below stays **DO NOT APPROVE (yet)** until H-1 (minimums for real use), H-2 (escape mapping) and caregiver comprehension are settled.

---

## A. Executive verdict

| Question | Decision | Why |
|---|---|---|
| Is the existing BLM architecturally sound? | **APPROVE WITH CONDITIONS** | The core is a pure, deterministic, cache-keyed pipeline with clear stages, an independent server-side safety gate, fail-closed clinical sign-off, and RAG joined after the BLM at the route. Rank and priority are stable under event reordering (property test, 1,500 cases). The conditions are the findings below on data sufficiency, loader windows, rule-scope consistency and the sign-off key. |
| Is it safe enough for a caregiver-facing role? | **DO NOT APPROVE (yet)** | Patterns with **confidence 0** still drive suggestions (B-02). `LOW_RECOVERY_RATE` reports "unrecovered" episodes when there is no tablet channel to observe at all, and suggests regulation steps (B-01). Two logged events can raise an "action" pattern and the clinician-review flag (B-03). Today's production is protected only because `release/blm-signoffs.json` is empty, so no pair is signed and production shows no actionable BLM suggestions (`server/behavior/signedPairs.ts`). The crisis engine reads BLM patterns regardless of sign-off, so B-03/B-04 reach a shipped feature now. |
| Is the proposed audit process sufficient? | **APPROVE WITH CONDITIONS** | C0's structure found real defects that the existing 406 BLM tests don't catch. Three additions are needed: real-world validity of thresholds as an explicit evidence task, a crisis-path check, and caregiver-comprehension testing of the actual copy. |
| Is the proposed upgrade plan complete? | **APPROVE WITH CONDITIONS** | The direction is right. It misses the data-sufficiency gate, the loader/trend-window mismatch, a total precedence order for safety restrictions, catalogue typing, and a crisis-input invariant. C1–C5 carry too many documents relative to fixes (see F). |
| Is the knowledge graph justified? | **DO NOT APPROVE now; revisit after A3** | No reviewed support records exist (the corpus is empty, no `support_*` tables, no graph tables). Every listed graph use can be met first by A3's relational tables plus `support_claim_citations`. Build it only when a concrete navigation or traceability need is shown that those joins can't meet (see section 5). |
| Is the overall program ready for implementation? | **APPROVE WITH CONDITIONS** | Start P0 (section G) and A1. Hold the graph, Workstream B code, and any BLM threshold change until the owner decisions in H are made. |

No single readiness percentage is given. Two items block a "production-ready" verdict for the BLM: the untested caregiver comprehension of suggestion copy, and the unvalidated thresholds.

---

## B. BLM flaw inventory (prioritised)

Severity runs Critical / High / Medium / Low. "Today" says whether the defect reaches families on the current production configuration.

### B.1 Confirmed defects

| ID | Component | Flaw | Evidence | Consequence | Severity | Recommended resolution |
|---|---|---|---|---|---|---|
| B-01 | `LOW_RECOVERY_RATE` (`engine/matchers/lowRecoveryRate.ts:14-21`; `patternDetection.ts:104-160`) | Fires when there is **no tablet communication channel at all**. Its own confidence rule says "recovery timing cannot be assessed" (`recoveryConfidence.ts:31-35`), yet the summary reports "2 unrecovered" and the rules suggest `PREPARE_QUIET_SPACE`, `ENABLE_REGULATION_MODE` and `PRACTICE_COMMUNICATION_PHRASES`. Missing data becomes a negative finding. | Repro "fires… when there is no tablet data at all" | The parent is told their child is slow to return to communication when the app simply wasn't used (school, speech, paper). Violates INV-8. | **High** (today: suppressed in production by empty sign-offs; visible in dev and staging) | Abstain when `recoveryConfidenceRuleId ∈ {no_communication_channel, near_miss_exposure_uncertainty}`, and show it as missing context. This changes detection behaviour, so it needs owner and clinical sign-off. Regression test: the repro, inverted. |
| B-02 | B6 eligibility (`interventionRules.ts:271-343`) | **No minimum-confidence or minimum-sample gate.** `confidenceFromCount` returns 0 below its threshold (`patternDetection.ts:84`), but matchers still emit the pattern, and B6 maps any emitted pattern to rules. Confidence only nudges priority by up to +10. | Repro "fires with confidence 0 on a single episode…" | One logged episode can produce suggestions, with nothing telling the parent how thin the basis is. | **High** | Add an explicit sufficiency rule: a pattern below its sample threshold is reported as "not enough information yet" and produces no suggestion. The threshold set per pattern is an owner/clinical decision (H-1). Property test: confidence 0 never yields a recommendation. |
| B-03 | `SEVERITY_RISING` (`engine/matchers/severityRising.ts:15-27`) and `clinicianReview.ts:8` | Fires on **two events**: one low in the prior window, one high in the recent window. The rate jumps from 0% to 100%, which crosses the "action" threshold (prior + 0.10). Confidence is 0 (`recentHigh` = 1 < 2). "Action" alone sets `clinicianReviewRequired`. | Repro "two logged events… produce an 'action' pattern and clinician review" | A false "clinician review required" message on almost no data, which feeds the crisis engine's action-pattern triggers (`server/crisisEngine.ts:105,218`). It also trains parents to ignore the flag. | **High** (crisis ships in V1) | Severity must require a minimum count in both halves as well as the rate delta. The clinician-review flag should depend on sufficiency-gated patterns. Owner/clinical decision on the minimums (H-1). |
| B-04 | Event loaders vs trend window (`server/behaviorPhase3.ts:153-200, 247-272`; `windowing.ts:35-36`; `server/crisisBehaviorInput.ts:23`) | The trend patterns (`SEVERITY_RISING`, `SEVERITY_EASING`, the communication-trend metrics) compare **[now−56d, now−28d)** with **[now−28d, now)**. Two loaders feed them differently:<br>• `loadPipelineEvents` loads only `[now−28d, now]`, so the prior half is always empty and trend patterns **can never fire**. It is used **always** by the crisis input, and by the recommendations route when `BEHAVIOR_WINDOW_LOADER=active`.<br>• The default `legacy` loader takes the latest **200** events with no date filter, so whether trends work depends on how much a family logs. | Repro "Loader window vs trend window"; code | The crisis engine's two triggers see **different pattern sets** for the same child (line 183 uses the windowed loader, line 218 the legacy-loaded route result). Switching the loader to `active`, as the shadow plan intends, would silently disable trend detection. | **High** | Load `2 × windowDays` for trend metrics in `loadPipelineEvents`, or compute trends from a separate bounded query. Give both crisis triggers one loader. Add an invariant that every BLM caller supplies the window its patterns need (proposed INV-19). |
| B-05 | Conflict table (`conflicts.ts:14-45`) | There is no conflict pair for `INTERACTION_DATA_GAP` (no overlap between logs and taps: "check speech, paper, another device") vs `LOW_RECOVERY_RATE`. Both are emitted together. | Repro "a data-gap signal and LOW_RECOVERY_RATE fire together" | The same screen tells the parent "we have no overlapping data" and "your child is slow to recover". | **Medium** | Add the pair with the data-gap signal as winner, or fold it into B-01. A data-shape change, so owner sign-off. |
| B-06 (F2) | Cooldown scope (`interventionRules.ts:291-308`) | Cooldown is checked **per rule**, and 4 interventions have different cooldown hours across rules (`ENABLE_REGULATION_MODE`, `LOG_ABC_WITH_CONTEXT_TAGS`, `PREPARE_QUIET_SPACE`, `PRE_TRANSITION_VISUAL_SCHEDULE`). One response can contain the same intervention under `suppressed` (cooldown) **and** `recommendations`. Suppression entries repeat per path. | Repro F2 (4 tests) | Contradictory explanation data. The shortest cooldown always wins, which may or may not be intended. | **Medium** | Decide intervention-level semantics (H-3): one cooldown per intervention, or "shortest path wins" stated explicitly. Dedupe suppressions, and never list an emitted intervention as suppressed. |
| B-07 (F1) | Gate sign-off key (`server/behaviorGate.ts:53`; `carePlanPatch.ts` `sourceRuleId`) | The gate checks sign-off for `rec.trace[0].ruleId` only. When the A→B antecedent counts tie, which pattern instance comes first, and so which `pattern→intervention` pair is checked, follows event order. The order is deterministic for a given database state, keyset `(occurred_at, id)`, but semantically arbitrary. | Repro "with tied antecedent counts, event order changes trace[0].ruleId" | If only one of two pairs is signed, the intervention's eligibility can flip when a new event arrives. The care-plan item records whichever pair came first. | **Medium** | Choose the sign-off rule (H-4): eligible if **any** triggering pair is signed, or only if **all** are. Evaluate every pair in the trace, not `trace[0]`. |
| B-08 (F5) | Limit of 6 (`interventionRules.ts:257, 352`) | Candidates beyond 6 are dropped **without a suppression entry**. Safety signals are not lost: `clinicianReviewRequired` and the adverse signal are computed independently (`pipeline.ts:240, 267`). | Repro F5 | The parent and the audit trail can't see that more ideas qualified. A higher-priority eligible item can't be dropped (the sort comes first), but an item refused later by the server gate still occupies a slot. | **Medium** | Record `reason: "limit"` suppressions. Apply the limit **after** the server gate, so refused items don't consume slots. Keep safety and review signals outside the cap (already true). |
| B-09 | `A_B_HIGH_CORRELATION*` → `PAIR_ESCAPE_LOOP_WITH_REQUESTING` (`interventionRules.ts:31-36, 52-56`) | A frequency association (antecedent X often precedes a behaviour) triggers a **function-based** strategy for escape, i.e. teaching a break request (FCT for escape). The code itself says true escape-loop detection needs consequence classification (`patternDetection.ts:388`), and the evidence key is `geiger2010_fct_escape`. | Code | An association silently becomes an explanation: the pattern → explanation slide the brief prohibits. The copy is mild ("ask for a break"), but the selection logic presumes function. | **Medium** | Owner and clinical decision (H-2): keep it as a "may be worth considering" general strategy with explicit "we don't know why this happens", require consequence data, or route it to professional review. |
| B-10 (F4) | Legacy matcher (`patternDetection.ts:531-560`; `engine/matchers/registry.ts:58-61`) | The legacy detector **runs on every registry call**; its output for registry-owned IDs is discarded. Its `LOW_RECOVERY_RATE` title differs from the registry title. Equal confidence and thresholds are confirmed. | Repro F4; code | Double maintenance. A threshold fix in one copy would silently diverge from the other. `usePatternRegistry=false` (the pipeline default at `pipeline.ts:178`) would serve the old copy. | **Low–Medium** | Move the remaining legacy-only patterns into registry matchers, delete the duplicated branches, and default `usePatternRegistry` to true. `matchers.equivalence.test.ts` protects the move. |
| B-11 | Intervention catalogue (`interventionCatalog.ts`) | No content-type field. It mixes app configuration (`REDUCE_TABLET_COMPLEXITY`, `ENABLE_REGULATION_MODE`), environmental accommodation (`PREPARE_QUIET_SPACE`, `REVIEW_SENSORY_ENVIRONMENT`), evidence-based-practice-derived strategies (`PRE_TRANSITION_VISUAL_SCHEDULE`, `PAIR_ESCAPE_LOOP_WITH_REQUESTING`), reinforcement (`CELEBRATE_STEADY_COMMUNICATION`), a learning activity (`START_SHORT_LEARN_LESSON`, whose feature is out of V1) and an observation task (`LOG_ABC_WITH_CONTEXT_TAGS`). No professional-referral type exists. | Code | The card can't tell the parent what kind of suggestion this is. A3's `knowledge_type` has nothing to map to. | **Low–Medium** | Add `knowledgeType` per catalogue entry, using A3's enum (documentation-level, no behaviour change). |
| B-12 | Engine-level ordering (`interventionRules.ts:349`) | A sort on `effectivePriority` only. Exact ties follow input pattern order. The pipeline fixes matcher order, so it is stable in practice (property: rank and priority invariant under event shuffle, 5 × 300 cases), but the exported function is order-sensitive. | Repro F1 engine-level | Latent: a new caller, or reordering the matcher list, changes tie order. | **Low** | A documented tie-breaker (for example catalogue order, then intervention ID), **only with owner approval** of the ordering meaning (H-5). |

### B.4 Status after the measurement fixes (rulesets 3–6)

| ID | Status | Fix (PR) |
|---|---|---|
| B-01 | **FIXED** | M4 abstains with `no_communication_channel` / `near_miss_exposure_uncertainty`; M5 relabel (PR 2) |
| B-02 | **FIXED** | M2: a below-sample pattern is held back, with an `INSUFFICIENT_SAMPLE` warning (PR 1) |
| B-03 | **FIXED** | M2 (one recent high no longer gives "action" or clinician review); M3 for `SEVERITY_EASING` (PR 1) |
| B-04 | **FIXED** | M1: the windowed loader reads 2 × window; legacy truncation reported over the trend range (PR 1) |
| B-05 | **FIXED** | Covered by M4: the data-gap case has no Talk channel, so the recovery pattern abstains (PR 2) |
| B-06 | **PARTIAL** | M12: no duplicates, and nothing is both emitted and suppressed (PR 4). Cooldown meaning awaits H-3. |
| B-07 | **PARTIAL** | M10: deterministic loop order, so `trace[0]` no longer follows event order (PR 4). "Any vs all" signed pairs awaits H-4. |
| B-08 | OPEN | Needs an HTTP contract change (`limit` reason) |
| B-09 | OPEN (copy fixed) | M7: copy is descriptive (PR 3). The FCT mapping awaits H-2. |
| B-10 | OPEN | P1-2 refactor; the legacy copy carries the same fixes |
| B-11 | OPEN | Catalogue typing (P1-3) |
| B-12 | OPEN (latent) | H-5 |
| New: R1 | **FIXED** | M4: R1 requires `LOW_RECOVERY_RATE` itself (PR 2) |
| New: R2 | **FIXED** | M11: reachable via trigger loops (PR 4) |
| New: calm-break unit | **FIXED** | M6: openings, not enter + exit (PR 2) |

### B.2 Concerns that need a decision, not yet defects

| ID | Concern | Evidence | Why it matters |
|---|---|---|---|
| C-01 | Thresholds have no recorded empirical basis in the repository: recovery rate < 0.5, median ≥ 60 min, a 24 h pairing window, rate delta 0.05/0.10, correlation counts 2/3, prompt ratio 0.5 | `analytics/config.ts`, constants | Real-world validity is NOT_TESTED. Changing them needs evidence (section 2.2 of the brief), not test pressure. |
| C-02 | `LOW_RECOVERY_RATE` counts **any** communication tap up to 23 h later as "recovery", whatever its content, session or device | Repro "counts any communication tap within 24h" | Name and meaning overstate the measurement (see F3). |
| C-03 | Evidence passage weights computed from caregiver "helpful" marks, in shadow (`server/rag/evidenceWeightsJob.ts`; `shared/rag/evidenceWeights.ts`) | Code | Caregiver preference must never be presented as evidence strength or order evidence as if it were. Keep it in shadow until the owner decides (H-7). It does not reach BLM ranking. |
| C-04 | The comment at `server/rag/evidenceWeightsJob.ts:13` ("…sending over the optimization on to Autism Speaks") describes behaviour the code doesn't have: no egress to Autism Speaks exists | Code, `deploy/egress-allowlist.json` | A misleading comment in a privacy-relevant job. Reword it. |
| C-05 | Status "practising" after a completion | `outcomeCalibration.ts:67-69` | Correct as a status, but the card copy must not read as "this is working" (see F6). Copy NOT_TESTED. |

### B.3 Missing evidence (NOT_TESTED)

- Caregiver comprehension of the card, trace and `humanSummary` copy ("Clinician review required before acting on high-priority items", `pipeline.ts:85`).
- Real-world validity of any pattern.
- Whether `PAIR_ESCAPE_LOOP_WITH_REQUESTING` is appropriate without functional assessment.
- Performance under large histories beyond `docs/behavior/LOAD.md`.

---

## C. F1–F6 investigation

| | F1 Ordering | F2 Block and cooldown scope | F3 `LOW_RECOVERY_RATE` | F4 Legacy matcher | F5 Limit of 6 | F6 Completion as effectiveness |
|---|---|---|---|---|---|---|
| **Status** | **PARTIAL** | **PARTIAL** (cooldown CONFIRMED; block latent) | **CONFIRMED** | **CONFIRMED** (reachable) | **PARTIAL** | **REJECTED** for ranking and confidence |
| **Location** | `interventionRules.ts:349`; `server/behaviorGate.ts:53`; `abCorrelation.ts` instance order | `interventionRules.ts:276, 291-308` | `lowRecoveryRate.ts`; `patternDetection.ts:104-160`; `recoveryConfidence.ts` | `registry.ts:58-61`; `patternDetection.ts:531-560` | `interventionRules.ts:257, 352` | `outcomeCalibration.ts:53-81`; `scorePatterns.ts:7-11` |
| **Reproduction** | Property test (fast-check, shuffled ABC and tablet events, 1,500 cases); a fixed counterexample with tied antecedent counts; an engine-level swap | Two patterns → same intervention, with completions 18 h and 2 h ago; an audit of the rule table | No tablet data; a single episode; a tap 23 h later | Run both on the same metrics | All patterns active | Completion 3 days ago vs none; a stalled care-plan item |
| **Actual** | Rank, priority, suppressions and pattern set are invariant. `instanceKey`, `triggeredByPatterns` order and `trace[0].ruleId` change with event order on ties. | Suppressed and recommended together; duplicate suppressions. Every currently blocked intervention has one rule, so the block bypass isn't reachable today. | Fires with no channel; fires at confidence 0; counts a 23 h-later tap as recovery. | Legacy runs on every call; title differs; confidence equal. | 6 emitted; the rest vanish without an entry. Clinician-review and adverse signals are unaffected. | Completion → status `practising`, priority unchanged, pattern confidence unchanged. Stalled → +25 (stepped back). |
| **Expected** | The sign-off key and care-plan provenance don't depend on arbitrary tie order. | One coherent decision per intervention. | Abstain when the channel is missing or the sample is below threshold. A name that matches what is measured. | One implementation. | Every dropped candidate is accounted for. | Same as actual. |
| **Parent impact** | Possible eligibility flip (B-07) | Contradictory "why" data | Misleading suggestion and explanation | None today; future drift | Can't see that more qualified | None |
| **Safety** | Medium | Low–Medium | High | Low | Low (safety signals sit outside the cap) | None |
| **Correction** | Evaluate all pairs at the gate (B-07); a tie-breaker only with H-5 | B-06 | B-01, B-02, B-05; rename (below) | B-10 | B-08 | None to logic. Copy check (C-05). Keep the `ruleEffectiveness` "associated, never caused" wording (`ruleEffectiveness.ts:4`). |
| **Regression test** | Keep the property; add "gate decision invariant under event order" | "No intervention in both lists"; "suppressions unique" | The three repros, inverted | Equivalence, then deletion | "candidates = recommended ∪ suppressed" | Keep the repros as guards (INV-16) |
| **Owner approval** | Yes (H-4, H-5) | Yes (H-3) | Yes (H-1, H-6) | Yes, through the CODEOWNERS wall | Yes | No |

**F3: what the pattern should become.**
- **Observed:** a high-intensity ABC entry, and whether a communication tap occurred within 24 h.
- **Inferred today:** "recovery", "unrecovered", and the category "regulation".
- **Recommendation:**
  1. **Rename** the caregiver label to "Talk use after logged hard moments". Keep the ID for continuity.
  2. **Re-explain** it: "We looked at whether Talk was used in the 24 hours after hard moments you logged. This doesn't tell us how your child felt or when they calmed down."
  3. **Restrict** it: abstain with no channel or a thin sample (B-01, B-02).
  4. **Re-map** it: a caregiver-entered "calm again by" field, if Workstream B adds one, is the only route to a real recovery measure.
  5. **Retirement** is an owner option (H-6) if the renamed signal adds no caregiver value.
  - No threshold change is recommended without evidence.

---

## D. Pipeline and pattern analysis

### D.1 Current pipeline

```mermaid
flowchart LR
  subgraph Ingest
    A1[POST /api/behavior-events<br/>registerBehaviorRoutes.ts:117] -->|cache bust :167| DB[(behavior_events)]
    A2[POST /api/tablet/events<br/>registerSessionTabletRoutes.ts:151] --> DB2[(tablet_events<br/>client_event_id unique)]
  end
  subgraph Load
    L1[legacy loader: latest 200, no date filter<br/>DEFAULT in prod]
    L2[windowed loader: now-28d..now, keyset paging, cap 8000<br/>crisis always; route when BEHAVIOR_WINDOW_LOADER=active]
  end
  DB --> L1 & L2
  DB2 --> L1 & L2
  L1 & L2 --> P
  subgraph P[runBehaviorPipeline - pure, cached by input identity]
    B1[B1 metrics<br/>window + trend halves 56d] --> B2[B2 registry + legacy matchers<br/>conflicts, cap 10]
    B2 --> B3[B3 scorePatterns<br/>observations only]
    B3 --> B4[B4 inferences]
    B3 --> B6[B6 rules: block, cooldown, priority,<br/>outcome feedback, sort, contraindication, cap 6,<br/>child-free evaluate]
    B3 --> CR[clinicianReviewRequired]
    B6 --> ADV[possibleAdverse - observational]
  end
  P --> G[server gate per child:<br/>instructional safety + sign-off trace0 + feature availability]
  G --> R[GET /api/behavior/recommendations]
  R --> RAG[RAG annotation at route, flag off<br/>ADR-015]
  R --> UI[RecommendationCard]
  UI --> FB[apply / complete / feedback] --> CTX[engine context next run:<br/>lastCompleted, care plan]
  CTX --> B6
  P -.patterns.-> CE[crisisEngine.ts:105 via crisisBehaviorInput<br/>and :218 via route result]
  FB -.-> RE[ruleEffectivenessJob - read-only, associations]
```

### D.2 The 18 stages

| # | Stage | Where | Inputs → outputs | Missing-data and failure behaviour | Safety control | Tests | Status |
|---|---|---|---|---|---|---|---|
| 1 | Ingestion | `registerBehaviorRoutes.ts:117`; `registerSessionTabletRoutes.ts:151` | Validated request → row; cache bust | Zod validation; idempotent tablet events through `client_event_id` | Auth and child scope (cross-account suites exist) | route tests | PASS (scope of this audit) |
| 2 | Validation and normalisation | `normalize.ts`, `windowing.ts` partition | Rows → in-window and skipped lists | Bad timestamps are skipped with a warning code | Skip count surfaced | `windowing.test.ts`, `normalize.test.ts` | PASS |
| 3 | Data quality | `warningCodes.ts`; `INTERACTION_DATA_GAP` | Load meta → warnings | Truncation and incomplete-profile warnings exist. **No sufficiency gate** per pattern (B-02). The data-gap signal doesn't suppress dependent patterns (B-05). | Partial | hardening tests | **PARTIAL** |
| 4 | Metrics | `patternDetection.ts:289` | Events → metrics incl. trend halves | **Needs 56 days of events; the loaders don't guarantee them** (B-04) | none | `patternDetection.test.ts` | **FAIL** (B-04) |
| 5 | Detection | `registry.ts` | Metrics → ≤10 patterns | Fires at confidence 0 (B-02, B-03); fires with no channel (B-01) | Conflict table (incomplete, B-05) | matchers unit and equivalence | **FAIL** |
| 6 | Scoring | `scorePatterns.ts` | Patterns → scored | Observation-only (good); downgrades data-gap severity | INV-16 holds | `scorePatterns.test.ts` | PASS |
| 7 | Inference | `inferenceEngine.ts` | Patterns + profile → inferences | Phase-4b rules only with a complete profile | priority-0 → clinician review | phase3/4 tests | NOT_TESTED in depth (out of scope beyond the clinician flag) |
| 8 | Eligibility | `interventionRules.ts:271-343` | Patterns → candidates | Any emitted pattern is eligible (B-02) | none for sufficiency | `interventionRules.test.ts` | **FAIL** |
| 9 | Contraindication and blocking | `:276`, `:354-377` | Candidates → filtered | Contraindications are checked across all rules for an intervention (consistent). Blocks are per rule (latent). | yes | yes + repro | PARTIAL |
| 10 | Priority | `:310-315` | base + severity + confidence + feedback | Confidence moves priority by ≤10 only | — | yes | PASS (as designed) |
| 11 | Cooldown | `:291-308` | lastCompleted → suppress | Per rule; inconsistent hours (B-06) | partial | repro | **FAIL** |
| 12 | Duplicate suppression | `candidateMap` merge `:329-341` | Same intervention merged; min priority | Suppression list not deduped (B-06) | — | repro | PARTIAL |
| 13 | Limit | `:352` | Top 6 | Silent drop (B-08) | Safety signals outside the cap | repro | PARTIAL |
| 14 | Safety and clinician gates | `clinicianReview.ts`; `server/behaviorGate.ts` | Per child: eligible/reason; sign-off; feature availability | Sign-off fails closed in production; key is `trace[0]` (B-07). Clinician flag on sparse data (B-03). | yes | gate tests | PARTIAL |
| 15 | Serialisation and delivery | `pipelineResultToRecommendations`; route | Result → API | RAG failure returns recommendations without evidence (`registerBehaviorRoutes.ts:117-126`) | ADR-015 | route tests | PASS |
| 16 | Caregiver feedback | apply / complete / feedback routes | Choices → `instructional_decisions`, care plan, completions | Every choice is logged through `commit()` | yes | `.feedback` tests | PASS (scope) |
| 17 | Outcome calibration | `outcomeCalibration.ts` | Care plan + completions → status, ±priority | Completion never raises priority or confidence | INV-16 | repro + unit | PASS |
| 18 | Cache and invalidation | `behaviorPipelineCache.ts` | Input identity + `behaviorDataRevision` | Busted on ABC write. **Crisis path bypasses the cache**: always fresh, but on a different loader (B-04). | — | `cacheIdentity` test | PARTIAL |

**Entry points that invoke BLM logic:**
- `loadBehaviorRecommendations` callers (verified by grep):
  - `server/routes/registerBehaviorRoutes.ts`: recommendations :263, care-plan apply :367, outcomes :572;
  - `server/registerPhase4Routes.ts:130,452,549`: therapist, visit and crisis;
  - `server/blmVerification/runGoldenPath.ts`;
- `crisisBehaviorInput.ts:40`, which calls the pipeline directly;
- `ruleEffectivenessJob`, which reads outcomes and is not an input;
- `blmVerification/runGoldenPath`.

### D.3 Pattern inventory

Abbreviations:
- **Obs type:** O = observed in-app, C = caregiver-entered, D = derived, U = unavailable.
- **Class:** EP = event pattern, AS = association, EX = possible explanation, CA = causal claim.

| Pattern | Claims | Inputs (type) | Window / min sample | Confidence | Main false positives | Main false negatives | Class | Caregiver use | Findings |
|---|---|---|---|---|---|---|---|---|---|
| `A_B_HIGH_CORRELATION` | Antecedent X often precedes a logged behaviour | ABC entries (C) | 28d; ≥2 | count-based | Logging habit (only hard moments get logged) | Unlogged antecedents | AS | Yes, with "this doesn't tell us why" | B-07, B-09 |
| `A_B_HIGH_CORRELATION_ESCALATING` | …and ≥30% are high severity | ABC (C) | 28d; ≥3 | count-based | Severity rating drift | — | AS | Yes, as above | B-09 |
| `SEVERITY_RISING` | Recent share of high-severity entries > prior + 5 pts | ABC (C) | 56d (two halves); **no minimum** | `recentHigh` count (0 if <2) | 2 events → "action" | **Never fires on windowed loads** | EP (rate change) | Only with sufficiency | **B-03, B-04** |
| `SEVERITY_EASING` | Share falling | ABC (C) | 56d | fixed 0.7 | Fewer entries logged | Same as above (B-04) | EP | Yes; must not read as "improving" | B-04 |
| `HIGH_CONTEXT_TAG_LOAD` | A tag recurs on high-intensity entries | ABC tags (C) | 28d; ≥2 / ≥3 | count | Tag habits | Untagged entries | AS | Yes | — |
| `LOW_RECOVERY_RATE` | "Slow return to communication after intensity" | ABC high (C) + taps (O) → D | 28d; **≥1 episode** | count × channel multiplier | No channel; app not used; tap content irrelevant | Recovery without the tablet | presented as EX ("recovery"); really D/AS | **Not as named** | **B-01, B-02, B-05, C-02, F3** |
| `HIGH_PROMPT_DEPENDENCY` | Lessons started more than completed | tablet (O) | ≥3 starts, ratio ≤0.5 | count | Interrupted sessions | — | EP | Learn is out of V1 (feature availability blocks the follow-up) | — |
| `INTERACTION_DATA_GAP` / `ENGAGEMENT_GAP` | Logs and taps don't overlap | ABC + tablet → D | ≥3 ABC | fixed 0.75 / 0.375 | — | — | data quality | Yes, as missing context | should gate B-01 (B-05) |
| `ENGAGEMENT_STEADY` | Steady Talk use | taps (O) | ≥2/day | fixed 0.8 | Repetitive tapping | — | EP | Yes; must not read as "progress" (INV-17) | — |
| `REGULATION_REQUESTS_FREQUENT` | Calm break used often | tablet (O) | ≥2 | count | Exploration taps | — | EP | Yes | — |

Real-world evidence for each threshold: NOT_TESTED (C-01). Order sensitivity: only `instanceKey` and trace order (B-07).

### D.4 Rule inventory

| Pattern → intervention | Base priority | Cooldown h | Contraindications / blocks | Kind (proposed `knowledgeType`) | Semantic fit |
|---|---|---|---|---|---|
| A_B → PRE_TRANSITION_VISUAL_SCHEDULE | 100 | 24 | — | caregiver_strategy (visual supports) | Good for transition antecedents; generic for others |
| A_B → PAIR_ESCAPE_LOOP_WITH_REQUESTING | 120 | 12 | — | evidence_based_intervention (FCT) | **Presumes escape function (B-09)** |
| A_B_ESC → PRE_TRANSITION_VISUAL_SCHEDULE | 50 | 12 | — | caregiver_strategy | Cooldown differs from A_B (B-06) |
| A_B_ESC → PREPARE_QUIET_SPACE | 60 | 12 | — | environmental_accommodation | OK |
| A_B_ESC → PAIR_ESCAPE_LOOP_WITH_REQUESTING | 70 | 12 | — | evidence_based_intervention | B-09 |
| SEVERITY_RISING → REDUCE_TABLET_COMPLEXITY | 40 | 24 | contra START_SHORT_LEARN_LESSON | app_configuration | OK |
| SEVERITY_RISING → ENABLE_REGULATION_MODE | 50 | 12 | — | app_configuration | OK |
| SEVERITY_RISING → LOG_ABC_WITH_CONTEXT_TAGS | 80 | 6 | — | observation_reflection | Good: gathers context |
| SEVERITY_EASING → CELEBRATE_STEADY_COMMUNICATION | 200 | 48 | — | communication_strategy | Weak link (easing ≠ communication) |
| HIGH_CONTEXT_TAG_LOAD → REVIEW_SENSORY_ENVIRONMENT | 90 | 24 | — | environmental_accommodation | Good if the tags are sensory |
| HIGH_CONTEXT_TAG_LOAD → LOG_ABC_WITH_CONTEXT_TAGS | 100 | 12 | — | observation_reflection | OK |
| LOW_RECOVERY_RATE → PREPARE_QUIET_SPACE | 55 | 24 | — | environmental_accommodation | Depends on F3 |
| LOW_RECOVERY_RATE → ENABLE_REGULATION_MODE | 65 | 12 | — | app_configuration | Depends on F3 |
| LOW_RECOVERY_RATE → PRACTICE_COMMUNICATION_PHRASES | 110 | 12 | — | communication_strategy | Depends on F3 |
| HIGH_PROMPT_DEPENDENCY → START_SHORT_LEARN_LESSON | 85 | 24 | contra REDUCE_TABLET_COMPLEXITY; blocked by SEVERITY_RISING | learning_activity | Feature out of V1 |
| HIGH_PROMPT_DEPENDENCY → REDUCE_TABLET_COMPLEXITY | 95 | 24 | — | app_configuration | OK |
| ENGAGEMENT_STEADY → CELEBRATE_STEADY_COMMUNICATION | 220 | 48 | — | communication_strategy | Good |
| REGULATION_REQUESTS_FREQUENT → ENABLE_REGULATION_MODE | 130 | 24 | — | app_configuration | Circular: suggests what is already used |
| REGULATION_REQUESTS_FREQUENT → REVIEW_SENSORY_ENVIRONMENT | 140 | 24 | — | environmental_accommodation | OK |

**Across all rules:**
- Required confidence and minimum observations: **none** (B-02).
- Expiry: none.
- Caregiver goals: these feed feedback status only.
- Professional review: `requiresHumanReview: true` is hard-coded on every item, and clinical sign-off is per pair (0 signed).
- No rule produces a professional referral.

---

## E. Invariant and test assessment

| ID | Relevant | Wording | Existing enforcement | Missing | Test type | Acceptance |
|---|---|---|---|---|---|---|
| INV-1 | yes | precise | S5-2 and talk-lock tests; `behavior.failureInjection` | Inject BLM throw / timeout on the Talk path | integration + failure injection | Talk renders and sends with the BLM failing |
| INV-2 | yes | precise | `check:playtime-blm`, `ci-playtime-blm-untouched.sh` (static) | A runtime test: Playtime events present, BLM output identical | architecture + integration | Byte-identical recommendations with and without Playtime rows |
| INV-3 | yes | add "or pattern confidence/detection" | `ci-rag-isolation.sh`; RAG joined at the route | Order-identity with the flag on vs off; evidence weights never read by B1–B6 | architecture + regression | Identical `recommendations` arrays |
| INV-8 | yes | **needs a definition** of "missing" per pattern | none for patterns (B-01, B-05) | Abstention tests per pattern | property + unit | No pattern fires when its required channel or sample is absent |
| INV-12 | yes, but premature (no graph) | precise | n/a | Hold until a graph exists | architecture | — |
| INV-13 | yes | **narrow it**: "rank, priority, eligibility and the sign-off decision" | golden repeat test; this audit's property | Gate decision under event order (B-07) | property | Invariant across 1,000 shuffles |
| INV-14 | yes | precise | Production sign-off gate (fails closed) | Property over the map × sign-off set; "retired" is undefined in code | property | No unsigned pair is eligible in production mode |
| INV-15 | yes | add "or under cooldown on any path, per H-3" | contraindications consistent | B-06 semantics | property | No intervention in both lists |
| INV-16 | yes | precise | `outcomeCalibration`; repros | Copy check | unit + manual copy review | Completion never lowers the priority number or raises confidence |
| INV-17 | yes | precise | banned copy (partial) | F3 rename; `ENGAGEMENT_STEADY` / `SEVERITY_EASING` copy | copy lint + manual | No caregiver string equates use with progress or recovery |
| INV-18 | yes | duplicate of INV-1 | — | Merge with INV-1 | — | — |

**Missing invariants to add:**
- **INV-19:** every BLM caller supplies the event window its patterns need, and two callers for the same child and time see the same pattern set (B-04).
- **INV-20:** a pattern below its sufficiency threshold yields no suggestion and no "action" severity (B-02, B-03).
- **INV-21:** every candidate is accounted for, recommended or suppressed with a reason, and no intervention appears in both lists (B-06, B-08).

**What tests can and cannot show.** Unit and property tests establish **software correctness** only. Evidence correctness (reviewer-assessed), appropriateness (clinical sign-off), comprehension (caregiver testing) and real-world effectiveness (consented, ethics-reviewed outcome collection) each need their own verification. None of them is shown by this audit.

---

## F. Program critique: what to change, section by section

1. **Invariants table:**
   - merge INV-18 into INV-1;
   - define "missing" for INV-8 per pattern;
   - narrow INV-13 as in E;
   - add INV-19, INV-20 and INV-21;
   - mark INV-12 "dormant until a graph exists".
2. **Phase 1:** good. Add "BLM data contracts" here (stage Zod types). `BLM_DATA_CONTRACTS.md` then isn't a separate C1 document.
3. **Workstream A:**
   - **Correct:** the three layers, permission records, `source_locator`, review classes, multi-role approval.
   - **Missing:**
     - a stated rule that **caregiver marks never order evidence as strength** (C-03);
     - a field on every display unit saying whether it is **general education** (library, FAQ) or **attached to an individual suggestion** (panel). This is the missing distinction the brief asks about, and it should be a column, not an inference.
     - A3's `knowledge_type` should be mirrored onto the catalogue now (B-11), with no table needed.
   - **Premature:** none.
4. **Workstream C:**
   - **Too document-heavy:** C1 lists 8 documents before any fix. Collapse them to 3:
     - `BLM_SYSTEM_SPEC.md`, which absorbs the data contracts, limitations and observability;
     - `BLM_SAFETY_CASE.md` with its risk register as a section;
     - `BLM_TEST_AND_VALIDATION.md`.
     This review is the current-state audit.
   - **Wrong order:** C1 should not block P0 fixes; B-01–B-04 can be fixed behind the wall with sign-off as soon as H-1 is decided.
   - **The graph (C3):** defer, as the plan now says; this review recommends **P2**.
   - **The crisis path:** not in C at all; add it (B-03, B-04).
5. **Workstream B:**
   - **Right:** the observed / derived / unavailable distinction. The BLM today does **not** preserve it: patterns mix caregiver-entered and in-app data without labelling it (D.3 "Obs type").
   - **Envelope gaps:** derived-event lineage (`derived_from[]`, `method_version`) and a `channel_available` notion that B-01 needs.
   - **Patterns that need caregiver or professional context:**
     - `LOW_RECOVERY_RATE`, for real recovery;
     - the A→B patterns, which need consequence data before any function-based suggestion;
     - `SEVERITY_*`, which needs rating consistency.
   - **Don't build automatic capture for these.**
6. **Phase 4:** add "Talk use after hard moments" copy and the abstention states from A1 to the panel. "How to tell if it's helping" must point to caregiver-observed change, not app counts. Good as written otherwise.
7. **Phase 5 (BLM parts):** SLO "recommendation p95 < 2 s" is fine (measured 465 ms at 50 households). Add a sufficiency-gate test and the INV-19 crisis check to `release/test-gates.json`.
8. **Pilot:** add a per-suggestion "Did this make sense? Was it relevant?" capture, kept **out of** BLM ranking. Add a stop criterion: any suggestion judged inappropriate by a clinician reviewer pauses its pair.
9. **Sequencing:**
   - BLM P0 fixes come **before** the evidence foundation goes live (`supportKnowledge` on), because evidence attached to a wrongly raised suggestion makes it more persuasive.
   - They can run **alongside** A1–A3 authoring.
   - The graph comes **after** A4 and a demonstrated need.
   - Workstream B code comes **after** H-6 and the Phase 0 data decisions.

---

## G. Revised implementation sequence

Every BLM package is a branch created with `--no-track`, with a PR into `main`, behind CODEOWNERS. Each states its intended behaviour first (document-before-coding), starts with a failing test, gets a golden diff with a written reason, and carries a `blm-signoffs` / ruleset-version bump where behaviour changes.

### P0: correctness and safety blockers (before any sign-off is added or the crisis engine relies on BLM patterns)

| WP | Objective | Scope / files | Depends on | Tests | Acceptance | Approval |
|---|---|---|---|---|---|---|
| P0-1 | Loader supplies the trend window; one loader for crisis | `server/behaviorPhase3.ts` (`loadPipelineEvents` bounds), `server/crisisBehaviorInput.ts`, `server/crisisEngine.ts:183/218` | — | INV-19 integration (Memory and DB storage); the B-04 repro inverted; crisis trigger parity | Trend patterns identical across loaders; both crisis triggers see one pattern set | Owner |
| P0-2 | Sufficiency gate | `interventionRules.ts` (eligibility), the matchers (`severityRising`, `lowRecoveryRate`), `clinicianReview.ts` | **H-1** (per-pattern minimums) | INV-20 property; the B-02/B-03 repros inverted | No suggestion and no "action" below sufficiency; shown as "not enough information yet" | Owner + clinical |
| P0-3 | `LOW_RECOVERY_RATE` abstains without a channel; data-gap conflict | `lowRecoveryRate.ts`, `conflicts.ts`, taxonomy label and copy | H-1, H-6 | B-01/B-05 repros inverted; INV-8 per pattern | No firing with `no_communication_channel`; label "Talk use after logged hard moments" | Owner + clinical |
| P0-4 | Gate evaluates every triggering pair | `server/behaviorGate.ts:53`, `carePlanPatch.ts` provenance | H-4 | Gate decision invariant under event order (property) | The B-07 counterexample gives the same eligibility both ways | Owner |

### P1: required before the supervised caregiver pilot

| WP | Objective | Scope | Depends on | Tests | Acceptance | Approval |
|---|---|---|---|---|---|---|
| P1-1 | Coherent intervention-level cooldown; deduplicated suppressions; limit accounting | `interventionRules.ts` | H-3 | INV-21 property | Nothing appears in both lists; every candidate is accounted for; limit applied after the gate | Owner |
| P1-2 | Remove legacy duplicates; registry default true | `patternDetection.ts`, `registry.ts`, `pipeline.ts:178` | — | `matchers.equivalence` before, deletion after; golden unchanged | One implementation per pattern | Owner (wall) |
| P1-3 | Catalogue `knowledgeType`; the A→B → FCT decision applied | `interventionCatalog.ts`, `interventionRules.ts` | H-2; A3 enum | Unit; golden diff explained | Every entry typed; B-09 resolved per H-2 | Owner + clinical |
| P1-4 | Caregiver copy pass with the abstention states | taxonomy labels, `humanSummary`, card | A1 charter | Banned-copy additions (INV-17); a manual comprehension session | Parents can say what was observed and what is unknown | Owner; caregiver reviewer |
| P1-5 | Executable invariant suite + mutation testing | `shared/behavior/invariants/*`, Stryker on `interventionRules`, the matchers, `behaviorGate` | P0 | The suite itself; a mutation report naming critical survivors | No surviving mutant on a guard, threshold or gate branch without a written equivalence note | Owner |
| P1-6 | Pilot instrumentation, outside ranking | card "made sense / relevant" capture | Phase 6 consent | Isolation test: no read by B1–B6 | Recorded, never ranked | Owner |
| P1-7 | Evidence weights stay in shadow; fix the misleading comment | `server/rag/evidenceWeightsJob.ts` | H-7 | Isolation test | No ordering read without the owner switch | Owner |

### P2: after the pilot

- **P2-1:** the knowledge graph ADR and schema, only if section 5's gate is met.
- **P2-2:** a total-order tie-breaker, if H-5 says so.
- **P2-3:** threshold review with real-world data, under the Phase 6/7 method.
- **P2-4:** Workstream B automatic observation for the in-app-only patterns.

---

## 4. Evidence and RAG separation

- **Can the split be enforced today? Yes, for the BLM path.**
  - RAG joins at the route after `gateRecommendations` (`registerBehaviorRoutes.ts:109-126`). A RAG failure returns recommendations without evidence.
  - No B1–B6 module imports `shared/rag` or `server/rag`; `ci-rag-isolation.sh` checks this.
  - Retrieval cannot reach detection, eligibility, confidence, priority, order or contraindications in the current code. Status: **PASS** (static), **NOT_TESTED** (runtime order-identity with the flag on, since the corpus is empty).
- **Risks:**
  - evidence passage weights from caregiver marks (C-03);
  - ADR-017 must say layer 2 records may **explain** a suggestion but never add, remove or reorder one;
  - "attached to a suggestion" vs "general library" must be explicit per display unit (F.3).
- **Sufficient for traceability?** A2 and A3, as planned (locator, claim citations, multi-role reviews, conflicts, expiry), are sufficient for traceability. They are **not** sufficient for appropriateness for a given child; only the BLM's sign-off and the parent's judgment cover that. The panel copy must say so.

## 5. Knowledge graph

- **Concrete value today: none demonstrated.**
  - Pattern → reviewed knowledge is a join: `support_records.intervention_id` plus the catalogue.
  - Claim traceability is `support_claim_citations`.
  - Gap finding is a `GROUP BY domain`.
  - Related-topic navigation is the one use a graph serves better, and it needs records to exist first.
- **Design flaws to resolve if it proceeds:**
  - **Polymorphic references:** use per-type nullable FK columns plus a CHECK that exactly one is set, rather than triggers.
  - **History:** append-only rows (`supersedes_id`) **instead of** a mutable `version` column.
  - **Citations:** required only for evidential relations (`SUPPORTED_BY`, `SOURCED_FROM`, `CONTRADICTS`, `LIMITED_BY`), not structural ones (`BELONGS_TO`).
  - **Uniqueness and validity:** a unique key on (from, relation, to, valid) to stop duplicates; a CHECK on allowed triples to stop invalid edges.
  - **Traversal:** recursive CTEs with `CYCLE` detection and a depth limit; `RELATED_TO` symmetric by convention, stored once.
  - **Retirement:** retired or revoked endpoints filtered in one view that every query uses.
  - **Caching:** no cache until measured.
  - **Access:** A4's caregiver authorisation; child sessions refused.
- **Storage:** PostgreSQL tables and recursive CTEs are adequate at this scale. No graph database.
- **Recommendation:** wait until approved records exist **and** a navigation need is shown that joins don't meet (**P2**).

## 6. Observation, as far as it affects the BLM

- **Does the BLM keep the classes apart?** No. It treats caregiver-entered ABC data and in-app taps as interchangeable inputs to one derived signal (`LOW_RECOVERY_RATE`), and it has no "unavailable" class: absence of taps reads as non-recovery (B-01).
- **Can automatic in-app events support each pattern?**
  - **Safe:** `HIGH_PROMPT_DEPENDENCY`, `ENGAGEMENT_STEADY`, `REGULATION_REQUESTS_FREQUENT` and the data-gap signals are in-app facts.
  - **Not alone:** recovery, function, and severity trends.
- **The proposed envelope is mostly sufficient.**
  - Add `derived_from` and `method_version` for lineage, and a per-channel availability record so patterns can abstain.
  - Time semantics: keep `occurred_at` (device) and `received_at` (server) separate; offline sync must not reorder ties in a way that changes the sign-off key (B-07).
  - Deletion must propagate to derived rows and the pipeline cache.

## H. Unresolved owner decisions

| ID | Decision | Inputs needed |
|---|---|---|
| H-1 | Minimum sample per pattern for suggestions and for "action" severity (P0-2) | A BCBA reviewer; this review's D.3 |
| H-2 | Is `PAIR_ESCAPE_LOOP_WITH_REQUESTING` acceptable from a frequency association? Options: keep as a general "may be worth considering" strategy / require consequence data / professional review only | A BCBA reviewer |
| H-3 | Cooldown meaning: one per intervention, or shortest path wins | Owner |
| H-4 | Sign-off meaning for multi-path interventions: any signed pair, or all pairs | Owner + BCBA |
| H-5 | Whether to add a total-order tie-breaker, and its meaning | Owner |
| H-6 | `LOW_RECOVERY_RATE`: rename and restrict (recommended) or retire; whether to add a caregiver "calm again by" field in Workstream B | Owner + BCBA + autistic reviewer |
| H-7 | Whether caregiver evidence marks may ever order passages, and how that is labelled | Owner + evidence reviewer |
| H-8 | Whether caregivers understand the card, the trace and the abstention copy | Caregiver usability session (Phase 6 consent) |
| H-9 | Whether the graph is worth building at all after A4 | Owner, after A4 usage |
