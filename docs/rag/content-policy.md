# RAG content policy (plan Part 5 step 12; v1_intel §7.6; ADR-015)

**Status:** Draft for owner approval. No source is ingested until this policy is approved and the source's own
permission is recorded.

## 1. What may enter the library
- **Permission:** a source enters only with written permission, or a licence that permits AuXel's use, recorded in
  `rag_sources.permission_ref` with `permission_status = granted`. Everything else stays `pending` or `refused`,
  and the registry refuses to ingest or show it (`server/rag/sources.ts`).
  - Autism Speaks: written permission granted 2026-10-19, on condition of proper citation (D6; record:
    [permissions/autism-speaks.md](permissions/autism-speaks.md)). Each article is still registered individually.
  - U.S. federal public-domain material (for example CDC and NIH) may be used with attribution, once the owner
    has checked and recorded each item's status.
- **Perspective:** every source records its perspective (organizational, professional, or autistic-led). The
  library should include autistic-led sources, not only organizations.
- **Content:** passages are original source text (excerpts as the licence allows). AuXel stores no generated
  summaries of sources, and no source text is sent to any external service.

## 2. How it is accessed
- Ingestion is offline (`server/rag/ingest.ts`) from a copy the owner obtained under the source's terms. There is
  no scraping and no live fetching at request time.
- Retrieval reads only AuXel's own database. Queries hold BLM ids only, never child or account data.

## 3. Review before anything is shown
- Ingestion only proposes tags and evidence claims. A reviewer with expertise relevant to the statement checks it
  against the exact passage before approving it. Behavior claims require a named BCBA or equivalent designated
  clinical reviewer; communication claims require an SLP/AAC-qualified reviewer. Unapproved material is never shown.
- A caution tag (E2) is approved the same way.

## 4. Freshness, updates and removal
- Every source has a `review_due` date (at most 12 months ahead). Past it, the source stops being shown until a
  person re-reviews it and sets a new date.
- **Update:** re-ingesting a changed source adds new passages under new evidence ids. Old passages stay until a
  person rejects their tags, so citations already shown remain traceable.
- **Removal:** setting `permission_status` to `refused` hides a source at once. Deleting the source removes its
  passages and tags (cascade). Do this within 7 days of a withdrawal of permission.

## 5. Retention
Source text is kept while permission is in force and for no more than 30 days after it ends. Caregiver feedback on
passages (`evidence_feedback`, plan 5.F) is child-linked and is deleted with the account.

## 6. Wording shown to caregivers
- Attribution as each source's terms require, with title, section, date and link.
- No endorsement: AuXel never states or implies that a source endorses AuXel, its rules, or a suggestion. The
  card heading is "From published sources", and the suggestion itself stays labelled "Suggested by AuXel's
  rules".
- Approved E1–E3 wording only (RAG-1 §2.3). E3 reads "No published source in AuXel's library covers this yet."

## 7. Who approves
| Decision | Who |
|---|---|
| This policy | Owner |
| A source's permission record | Owner |
| Behavior tags, claims, and cautions | A named BCBA or designated behavior-clinical reviewer |
| Communication claims | A named SLP/AAC-qualified reviewer |
| The evaluation spec and thresholds (`docs/rag/eval/EVAL_SPEC.md`) | Clinician, before the first run |
