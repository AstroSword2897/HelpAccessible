# Evidence maintenance and withdrawal policy

## Scheduled review

The owner reviews the registry at least monthly for sources due within 30 days. A source automatically stops being
retrievable after `review_due`; extending the date requires checking the source, permission, and review record again.
The system must never extend dates merely to keep retrieval working.

## Corrections and new versions

Treat a materially changed publication as a new reviewed version. Ingest new excerpts with stable, version-specific
evidence ids, review their tags, and reject tags on superseded or incorrect passages. Keep enough provenance to
explain historical citations, subject to the source's retention terms.

## Immediate withdrawal

When permission is withdrawn or a source becomes unsafe or materially incorrect:

1. Change its registration record to `permissionStatus: "refused"` and run
   `npm run rag:ingest -- register <source.json>`. Retrieval hides it immediately.
2. Confirm that a query for its approved topics no longer returns its evidence ids.
3. Record the reason, operator, time, affected source version, and verification outside source control in the
   operational change record.
4. Reject affected tags when the passage itself is no longer valid.
5. Remove retained source text within the licence/permission requirement and no later than the 30-day policy limit.
6. Re-run the full reviewed RAG dataset. Do not lower thresholds to compensate for removed evidence.

If the withdrawal leaves no relevant approved evidence, the correct result is E3. RAG absence must not change,
remove, add, reorder, or authorize a BLM recommendation.

## Incident handling

A hallucinated, mismatched, or inaccessible citation is a release-blocking evidence incident. Disable
`RAG_EVIDENCE`, preserve the relevant logs and registry state, identify every affected evidence id, correct or
withdraw it, and rerun citation accuracy and hard-safety scenarios before re-enabling.
