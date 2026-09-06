# ADR 010: Assessment psychometrics shadow scoring

**Status:** Accepted  
**Date:** 2026-09-06  
**Deciders:** Architecture / Assessment  

## Context

Skill assessment currently persists only aggregated `domain_scores` / `support_level`. Psychometric shadow (Rasch PCM, later CAT) needs item-level responses and a versioned item bank without changing the client-visible API or leaking latent trait estimates.

Migration `060` already moved skill tables into `assessment` (ADR 009). Classic table dual-write is impossible; parity is semantic: stored aggregates vs recomputation from `assessment_responses`.

## Decision

1. Version `assessment.item_bank` (item_code, version, model, step_thresholds, provisional status) via migration `064`.
2. Capture optional `itemResponses` under `ASSESSMENT_ITEM_CAPTURE` in the same transaction as `skill_assessments`.
3. Write Rasch/CAT results only to `assessment.shadow_scores` under shadow flags; never onto `skill_assessments`.
4. Deterministic scoring remains authoritative until Phase 5 gate is VERIFIED.

## Data model boundary invariants (non-negotiable)

**Invariant A (client API surface):** No route ever returns `theta`, `shadow_*`, or `cutpoint_version` to the client. `support_level` and `domain_scores` (plus existing non-psychometric fields on `skill_assessments`) remain the only scoring outputs on GET/POST skill-assessment responses.

**Invariant B (item-level storage):** `assessment_responses` never includes child-identifying columns (`child_id`, name, PII). Item-level data is `item_code` + `response` (plus bank FKs / version / timestamps keyed only via `skill_assessment_id`). Child identity stays on `skill_assessments` → `public.child_profiles` only.

## Consequences

- Flags default OFF; building Phases 2–5 is production-inert.
- Truncating `shadow_scores` is safe rollback for estimator mistakes.
- Human/time gates (parity streak, calibration, sign-off) remain `NOT_VERIFIED` in `docs/assessment/STATUS.md` until operators supply evidence.
