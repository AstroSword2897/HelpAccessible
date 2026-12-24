# BLM evidence corpus staging

These files are an import-ready staging pack for the offline RAG ingestion CLI. They contain licensed source excerpts and proposed claims. Nothing in this directory is clinically approved merely because it is present here.

## Review and ingestion order

1. Apply migrations `081_rag.sql` and `085_rag_evidence_claims.sql` to the target database.
2. Register each `*.source.json` with `npm run rag:ingest -- register <file>`.
3. Ingest its matching Markdown file with `npm run rag:ingest -- ingest <sourceId> <file>`.
4. Review the exact stored passages and approve or reject the proposed intervention and pattern tags.
5. Propose the matching `*.claim.json` against the selected evidence ID.
6. A reviewer with the required role approves or rejects the claim. Communication-method claims require `slp_aac` or `multidisciplinary` review.
7. Enable `RAG_EVIDENCE=1` only after corpus evaluation passes in the deployed environment.

Expected evidence IDs and proposed review commands:

```bash
npm run rag:ingest -- approve-tag positive-partnerships-visual-supports:selecting-a-visual-support:1 intervention PRE_TRANSITION_VISUAL_SCHEDULE "REVIEWER NAME"
npm run rag:ingest -- propose-claim positive-partnerships-visual-supports:selecting-a-visual-support:1 docs/rag/corpus/visual-support-single-event.claim.json "<your name>"

npm run rag:ingest -- approve-tag fct-meta-analysis-2025:limitations-and-implementation-context:1 intervention PRACTICE_COMMUNICATION_PHRASES "REVIEWER NAME"
npm run rag:ingest -- propose-claim fct-meta-analysis-2025:limitations-and-implementation-context:1 docs/rag/corpus/fct-single-event.claim.json "<your name>"
```

`ingest` also proposes `LOG_ABC_WITH_CONTEXT_TAGS` for `fct-meta-analysis-2025:limitations-and-implementation-context:1`
(a keyword match on "context"; checked 2026-12-07). It is never retrieved while proposed; the reviewer approves or rejects
it like any other tag (`approve-tag` / `reject-tag`).

Run these only after comparing every tag and claim to the stored passage. The resulting claims must remain proposed until the later clinical/AAC review.

Autism Speaks material is not in this corpus yet. Its terms prohibit use in a searchable database without right-holder permission; that permission was granted on 2026-10-19, on condition of proper citation (record: [../permissions/autism-speaks.md](../permissions/autism-speaks.md)). Register each chosen article with the template in that record before ingesting it.
