# RAG-2: evidence corpus, source registry, ingestion and retrieval (plan Part 5, steps 1–6)

**Decision record:** ADR-015 (RAG annotates; the BLM decides). **Behaviour on the response:** RAG-1 (E1–E3,
approved wording). **Spec:** `v1_intel` §7.1–§7.3, §7.6.

## 1. Intended behaviour
- **Evidence contract** (`shared/rag/evidence.ts`): `EvidenceRecord` carries the §7.3 fields (`evidenceId`,
  `sourceId`, `sourceTitle`, `sourceUrl`, `sourceSection`, `passage`, `topic`, `retrievalScore`,
  `publicationDate`, `retrievedAt`, `limitations`). `EvidenceAnnotation` is `{ rule: E1 | E2 | E3, records,
  cautions }`. `EvidenceSet` is `{ rulesetVersion: "rag-annotate-1", byIntervention }`.
- **Source registry** (`server/rag/sources.ts`): every source records its licence, permission status
  (`granted`, `pending` or `refused`), permission reference, perspective (organizational, professional or
  autistic-led) and review-due date.
  - Nothing is ingested, and nothing is retrieved, from a source whose permission is not `granted`.
  - A source past its review-due date is not retrieved either (freshness, §7.6).
- **Ingestion** (`server/rag/ingest.ts`): an offline CLI, never an HTTP route.
  - It reads a local file for a registered, permitted source and splits it into passages by heading.
  - It stores them with **proposed** tags. A proposed tag is never retrievable until a person approves it.
  - A reviewer can add a proposed evidence claim describing whether the passage supports, limits,
    contextualizes, or contradicts an intervention. Claims can record age groups, communication methods,
    limitations, safety considerations, and other context. A proposed claim is never returned to caregivers.
- **Retrieval** (`server/rag/retrieve.ts`):
  - The query is built only from BLM ids (an `interventionId` and its supporting `patternId`s); no child data or
    free text enters it.
  - It matches approved tags on passages from permitted, fresh sources.
  - Order is tag match (intervention, then pattern), then text rank, then `evidenceId`, so it is deterministic.
  - At most 3 records per intervention. A time budget applies (300 ms); a timeout or error returns nothing,
    never a partial answer.
  - Barrier and caregiver-tip passages are requested separately (`focus: "barriers"`, plan 5.F F-2).
- **Annotation** (`shared/rag/annotate.ts`): pure E1–E3, exactly as RAG-1 §2.3.
  - E2 when any attached passage has an approved caution tag for the intervention.
  - E3 when nothing approved matches.
  - It never adds, removes, reorders or re-scores a recommendation.
- **Index implementations:**
  - `PostgresEvidenceIndex`: full-text search on `rag_chunks.tsv` plus tag joins.
  - `MemoryEvidenceIndex`: the same rules over an in-memory corpus, for tests and development. Until permission
    is recorded, its corpus is synthetic.

## 2. Governance
- New files only under `shared/rag/`, `server/rag/` and `migrations/`; nothing under the BLM wall. A static guard
  test forbids `shared/behavior/**` from importing RAG.
- No external calls and no embeddings (A-11). Ingestion is offline. No source text leaves AuXel.
- The RAG tables hold no child or account ids, so they are classified as non-account data.
  `evidence_feedback` (F-3, step 10) is child-linked and joins the deletion list when it is built.
- No real third-party content is ingested here. That needs the owner's approval and the source's recorded
  permission.

## 3. Responsibilities
| Unit | Does |
|---|---|
| `shared/rag/evidence.ts` | Zod schemas and types for the contract |
| `shared/rag/annotate.ts` | Pure E1–E3 |
| `shared/rag/tags.ts` | Tag kinds and validation of tag values against BLM ids |
| `migrations/081_rag.sql` | `rag_sources`, `rag_chunks` (with `tsv`), `rag_chunk_tags` |
| `migrations/082_rag_evidence_claims.sql` | Reviewed claims and their context, safety, and provenance fields |
| `server/rag/sources.ts` | Registry rules: permitted and fresh |
| `server/rag/evidenceIndex.ts` | `EvidenceIndex` interface; Postgres and memory implementations |
| `server/rag/retrieve.ts` | Query from ids only, ordering, cap, time budget |
| `server/rag/ingest.ts` | Offline CLI: chunk, propose tags/claims, store, and record human review decisions |

## 4. Operator workflow

Run the CLI with `npm run rag:ingest -- <command> ...`. The source and tag workflow remains unchanged. For the
reviewed context layer:

1. Create a JSON claim file with `relationship`, `interventionId`, `claimText`, and any applicable `patternId`,
   `ageGroups`, `communicationMethods`, `limitations`, `safetyConsiderations`, or `contextualInformation`.
2. Run `propose-claim <evidenceId> <claim.json>`.
3. Compare the statement and metadata to the exact stored passage, then run
   `approve-claim <claimId> <role> <reviewer>` or `reject-claim <claimId> <role> <reviewer>`. Roles are
   `behavior_clinical`, `slp_aac`, or `multidisciplinary`; communication claims require the latter two.
   Use `proposed-claims` to see the review queue.
4. Set `RAG_EVIDENCE=1` in a deployed environment only after migrations 081 and 082 are applied and its corpus
   has passed the approved evaluation. Development enables the integration by default.

## 5. Evidence-quality feedback (plan 5.F F-3)
- **Route:** `POST /api/behavior/evidence-feedback` with `{ childId, evidenceId, interventionId, helpful }`.
  - Only the child's caregiver may call it (403 for others and for therapists; refused in child mode).
  - Each household counts once per passage per week: a later mark that week replaces the earlier one.
  - At most 30 marks per household per day (429).
  - Synthetic accounts are accepted (202) and never recorded.
- **Storage:** `evidence_feedback` is child-linked and deleted with the account. `evidence_weights` is versioned
  and aggregate.
- **Weights** (`shared/rag/evidenceWeights.ts`, daily job):
  - computed over a 12-week window, with each household's latest mark;
  - score is (helpful + 1) / (households + 2), emitted only with at least 10 households;
  - a change of 0.3 or more from the previous version is marked for clinician review.
- **Shadow:** nothing reads the weights for ordering yet. When the owner switches them on, they may reorder
  passages within one intervention only, never recommendations.
