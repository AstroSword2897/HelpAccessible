# ADR 015: RAG evidence annotates; the BLM heuristic decides

**Status:** Accepted (owner, 2026-10-15)
**Date:** 2026-10-15
**Deciders:** Owner; BLM code owner for section 4

## Context

`v1_intel` §7 specifies an Autism Speaks retrieval layer whose evidence the heuristic model "evaluates
against predefined eligibility and selection rules" (§7.4 step 4). Earlier planning text also said that
RAG "decides nothing". Both cannot hold if evidence can change which recommendation is selected.

Other facts that constrain the design:

- The deterministic BLM (`shared/behavior/interventionRules.ts`, `shared/behavior/engine/`) is walled by
  CODEOWNERS and the `ci-*-blm-untouched` guards. Golden-fixture and recommendation-invariance tests
  (AUX-91, AUX-97) pin its output.
- A-7 allows V1.0 to ship with RAG off. A-8 keeps external AI analysis off in production until a
  protected data flow is approved.
- The Autism Speaks Terms of Service license material for personal, non-commercial use, forbid derivative
  works and require written permission for commercial reuse (D6). Written permission was granted on
  2026-10-19 on condition of proper citation; see `docs/rag/permissions/autism-speaks.md` (recorded 2026-12-12).
- Recommendations already carry stable ids: `InterventionId` (`interventionCatalog.ts`) and
  `BehaviorPatternId` (`patternTaxonomy.ts`).

## Decision

1. **Authority.** The BLM heuristic decides what is recommended and in what order. The instructional
   safety gate (ADR-004) decides whether it may be applied. RAG reports what published sources say about
   it. The caregiver decides what is applied.
2. **Annotation only in V1.** A pure, versioned function in a new module outside the BLM wall
   (`shared/rag/`, `server/rag/`) attaches evidence to recommendations the BLM already produced, joined by
   `interventionId` and `patternId`:
   - **E1:** attach cited passages that a human tagged to this intervention or pattern.
   - **E2:** attach a caution ("review with a clinician") when an approved passage carries a caution tag
     for it.
   - **E3:** state "no source evidence" when nothing approved matches.
   Order, priority, eligibility and the safety-gate result are identical with RAG on or off.
3. **§7.4 for V1.** Step 4 is satisfied by E1-E3, which evaluate evidence but cannot change selection.
   Retrieved content never becomes a recommendation by itself (§7.4 last paragraph).
4. **Evidence-eligibility rules inside the BLM are post-V1.** They need a shadow report, clinician
   sign-off, an amendment to this ADR, and a PR approved under the CODEOWNERS wall.
5. **Extractive, Postgres-only first version.** Retrieval is Postgres full-text search plus human-approved
   structured tags, keyed by BLM ids. There are no embeddings, no LLM and no external calls at runtime;
   ingestion is an offline CLI, never an HTTP route. Embeddings are added only if the evaluation misses its
   thresholds, through an amendment and a data-governance decision.
6. **Off by default.** A `ragEvidence` flag in `shared/featureRegistry.ts`, production off, listed in
   `release/v1.0.features.json`. Flag off, or any retrieval failure, returns today's response unchanged.
7. **No source is ingested without recorded permission.** The source registry refuses a source whose
   permission status is not `granted`. Autism Speaks is one source among organizational, professional and
   autistic-led sources.

## Consequences

- RAG cannot alter BLM scores, `PATTERN_INTERVENTION_MAP`, care plans or the safety gate. Tests prove the
  ranking is identical with RAG on and off, and that an empty evidence set reproduces today's output.
- No pgvector and no embedding API are needed for the V1 cloud, and no source text leaves AuXel.
- Evidence quality can improve without touching the BLM. Caregiver marks and outcomes feed a deterministic
  batch job that reorders evidence within the list and queues weak sources for clinician review.
- A source may go live only after the evaluation (`scripts/rag-eval.ts`) meets thresholds written into
  this ADR before the first run.

## Open (decisions for owners)

- Approve the E1-E3 wording (`docs/backlog/RAG-1-evidence-annotation.md`).
- Evaluation thresholds (recall@k, precision@k, correct-citation rate, abstention correctness).
- Written permission from Autism Speaks, and the other sources' licences.
- The clinician or advisor who signs off scenarios and tag approvals.
