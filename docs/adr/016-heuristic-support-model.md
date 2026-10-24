# ADR 016: The heuristic support model in V1

**Status:** Proposed (2026-10-17), for the owner's approval.
**Context:** `docs/v1_intel` §6 requires a deterministic, evidence-informed heuristic that replaces sequential RL and
selects caregiver-support recommendations. Amendments A-10, A-11, A-12 and A-15 (§18) settle how RAG and clinical
sign-off fit. This ADR records what the heuristic is, what it consumes and returns, and what it must not do.

## Decision

1. **The heuristic is the BLM's B6 rule stage** (`shared/behavior/interventionRules.ts`, `PATTERN_INTERVENTION_MAP`),
   run by the deterministic pipeline (`shared/behavior/engine/pipeline.ts`). It **replaces sequential RL in V1**.
   No ML or LLM output is an input.
2. **Inputs:** BLM patterns and scores for the observation window (`windowDays`, default 28); ABC observation
   summaries; per-intervention care-plan context (`carePlanByIntervention`, C-2); completion history; the
   instructional safety gate's context for the real child. RAG evidence is **not** an input to selection in V1 (A-10).
3. **Processing order:** window → match patterns → score → infer → select interventions by rule (B6, including the
   per-intervention outcome feedback of C-2) → **gate** each for the real child (`server/behaviorGate.ts`, ADR-004) →
   annotate with RAG evidence when `ragEvidence` is on (E1–E3, ADR-015) → return.
4. **Versioning:** every response carries `rulesetVersion` (`shared/behavior/rulesetVersion.ts`), pinned by a
   fingerprint test. Any rule change is a new version. Clinical sign-off is per pattern→intervention pair **per
   version** (A-12, `release/blm-signoffs.json`); unsigned pairs are refused by the gate in production.
5. **Determinism:** same window, observations, care-plan state, rule-set version and gate context → same output
   (golden and equivalence tests; `test/conformance/blm.conformance.test.ts`).

## Outputs (`v1_intel` §6) and where they are in the response
(`contracts/http/behaviorRecommendations.schema.json`)

| §6 output | Field today | Gap |
|---|---|---|
| Applicable support category | `patterns[].patternId` and pattern title | none |
| Relevant observed pattern | `recommendations[].triggeredByPatterns` | none |
| Selected recommendation or strategy | `recommendations[]` (`interventionId`, title, caregiver action), `strategyId` | none |
| Rule identifiers explaining the selection | `trace[].ruleId` (`patternId→interventionId`), `recoveryConfidenceRuleId` | none |
| Supporting evidence identifiers | not present | Added by RAG as `recommendations[].evidence` (plan Part 5, item 7) |
| Evidence-sufficiency status | not present | E3 "no source evidence" result when RAG is on |
| Applicable limitations | `warnings`, `evidenceLevel`, `clinicianReviewRequired`, `reviewState`, gate `reason` | none |
| Deterministic fallback or no recommendation | an empty `recommendations` list; ineligible items carry the gate `reason` | Caregiver-facing empty states (plan 2.4) |

## What the heuristic must not do (§6)
- Invent evidence or source references: it has no evidence input; RAG only annotates, with stored citations.
- Treat retrieval similarity as proof of effectiveness: retrieval scores never reach selection (A-10).
- Infer a proven behavioural cause from a correlation: copy says "pattern", never "cause"; the banned-copy check covers
  causal and diagnostic wording (plan 2.4).
- Promote retrieved text into an actionable recommendation: only interventions in `PATTERN_INTERVENTION_MAP` can be
  selected; RAG output is a separate field.
- Claim to be a trained RL policy or clinically validated model: no such wording in the product (plan 2.4, 6.1).

## How it learns in V1
Not automatically. The rule-effectiveness report (plan 2.2) flags rules for clinician review; a clinician keeps,
adjusts (a new `RULESET_VERSION`, re-signed) or retires a rule. Evidence-based eligibility is post-V1 (A-10).

## Consequences
- The safety gate, not the heuristic, decides whether a selected intervention may be shown or applied.
- With no signed pairs, production shows the defined empty state instead of recommendations (A-12).
