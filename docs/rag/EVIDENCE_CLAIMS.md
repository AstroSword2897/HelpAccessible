# Reviewed evidence claims (Gate 4): intended behaviour

PR 2 of the PR #278 review split. It moves Om Patel's RAG commits out of #278:
- `d307b08`: claim pipeline;
- `47dde99`: evidence after BLM selection;
- `dc81cb8`: evidence card;
- `59c19e4`: docs;
- `b203bee`: staged corpus;
- plus the card parts of `3019188` and `83b8ce5`.

It then applies the owner review's Gate 4 change requests.

## What a claim is
A claim is a reviewer-checked statement linking **one source passage** to a BLM intervention (and optionally a pattern). It has:
- a relationship: `supports`, `limits`, `contextualizes` or `contradicts`;
- age groups, communication methods, limitations, safety considerations and context.

A claim **explains** the evidence around a recommendation. It is never an input to BLM detection, eligibility, priority or order (ADR-015).

## Intended behaviour

| Area | Behaviour |
|---|---|
| **Where evidence joins** | Only in `GET /api/behavior/recommendations`, after the BLM and the safety gate have finished (`registerBehaviorRoutes.ts`, `evidenceOrNull` → `evidenceForRecommendations`). **No RAG import** in `server/behaviorPhase3.ts` or `shared/behavior/**`. #278's second attach inside the loader is removed. The response type gets `evidence` from `shared/routes.ts` (`behaviorRecommendationsSchema.extend`), not from the BLM schema. |
| **Switch** | Evidence appears only when `RAG_EVIDENCE` is on (the `ragEvidence` feature flag). When it's off, the index is never searched. |
| **Which ideas** | Evidence is retrieved only for ideas the gate allows (`eligible !== false`). An idea the gate refused gets none. |
| **Recording the proposer** | `propose-claim <evidenceId> <claim.json> <proposer>` records `proposed_by`. |
| **No self-approval** | A claim can't be approved by the person who proposed it. Enforced in the CLI and by the database. |
| **Re-proposal** | Re-proposing identical content leaves an existing review in place. Changed content returns the claim to `proposed` and prints a warning naming the reviewer and date being cleared. Nothing is cleared silently. |
| **Decided once** | A claim is approved or rejected only while it is `proposed`. A decided claim is never silently re-decided, which would overwrite who reviewed it; it must be re-proposed. Proposing and deciding each run in one transaction with row locks, so the claim and its passage's tags can't change between the checks and the write. |
| **Approval prerequisites** | The claim's passage must have an **approved intervention tag** for the claim's intervention; a pattern tag alone is not enough. Claims with communication methods need an `slp_aac` or `multidisciplinary` reviewer (unchanged). |
| **Staying valid** | The approval prerequisite holds for as long as the claim is shown, not only at approval. Retrieval attaches a claim only while its passage still has an approved intervention tag for the claim's intervention. If a reviewer later rejects that tag, the claim stops being shown, even when the passage is still reached through an approved pattern tag. Its review record is kept, and re-approving the tag shows it again. (Found 2026-12-07: a rejected tag left its claim visible through a pattern tag.) |
| **Migration** | `085_rag_evidence_claims.sql`, renumbered from #278's `082`, which collided with `082_synthetic_personas.sql`. |

## Sources (staged, not ingested)
- **The two staged sources are CC BY 4.0**, with the licence recorded as the permission reference:
  - Positive Partnerships, visual supports;
  - Behavioral Sciences (MDPI) 2025, a functional communication training (FCT) meta-analysis.
- **Their claims stay `proposed`** until a qualified reviewer approves them.
- **Autism Speaks material isn't in the corpus.** Its terms forbid use in a searchable database without written permission. Written permission was granted on 2026-10-19 (record: `docs/rag/permissions/autism-speaks.md`). Each article can now be registered and ingested like any other source, once the owner picks it.

## Governance
- **No BLM-walled file changes, so no rule-set bump.**
- **Tests:** evidence once with the flag on, none with it off, none for refused ideas; `ci-rag-isolation.sh` passes; each claim-review rule as a pure function (`claimApprovalProblem`, `reproposalEffect`) with allow and deny cases.

## Responsibilities

| Module | Responsibility |
|---|---|
| `server/rag/ingest.ts` | Offline CLI: register, ingest, tag and claim review, with the rules above |
| `server/rag/evidenceIndex.ts` | Return approved passages and approved claims for usable sources; a claim only while its passage keeps an approved intervention tag for it |
| `shared/rag/{evidence,annotate}.ts` | Evidence shapes and E1–E3 annotation, including claims |
| `server/routes/registerBehaviorRoutes.ts` | The single join point, after the gate, behind the flag |
| `client/src/components/behavior/RecommendationCard.tsx` | Show evidence, claims, limitations and cautions |
