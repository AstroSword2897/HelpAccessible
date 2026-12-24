# RAG-1: Evidence annotation on recommendations (E1-E3)

**Status:** Approved by the owner, including the E1-E3 wording (2026-10-15).
**Decision record:** ADR-015. **Spec:** `v1_intel` §7.3-§7.7.

## 1. Problem

Caregivers see recommendations from the deterministic BLM with no reference to published guidance.
`v1_intel` §7 calls for source evidence alongside them. The evidence must not change what is
recommended (ADR-015 §1), and V1.0 may ship with it off (A-7).

## 2. Intended behaviour

### 2.1 Response

`GET /api/behavior/recommendations` gains one optional top-level field, `evidence`, present only when the
`ragEvidence` flag is on:

```
evidence: {
  rulesetVersion: "rag-annotate-1",
  byIntervention: { [interventionId]: EvidenceAnnotation }
}
EvidenceAnnotation = {
  rule: "E1" | "E2" | "E3",
  records: EvidenceRecord[],   // §7.3 fields; empty for E3
  cautions: string[]           // approved caution text; empty unless E2
}
```

`recommendations`, `patterns`, `suppressed`, `trace` and `metricsDigest` are byte-identical with the flag
on or off. When the flag is off, or retrieval throws or times out, `evidence` is absent and the response
is exactly today's.

### 2.2 Retrieval

- The query is built only from the recommendation's `interventionId` and the `patternId`s that support
  it. No free text, child data or ABC narrative enters the query.
- Only chunks whose tags a human approved, from sources whose permission status is `granted`, can match.
- Ordering is deterministic: tag match, then text rank, then `evidence_id`. The same input and corpus
  give the same output.
- Up to 3 records per intervention. Below the relevance threshold, the result is E3, not a weak match.
- Retrieval has a time budget (proposed 300 ms) and is never on the Talk path.

### 2.3 Rules (owner approves this text)

- **E1 Cited passages.** If one or more approved passages are tagged to the intervention (or to a
  supporting pattern) and score above the threshold, attach them with source title, section, URL,
  publication date and limitations.
- **E2 Caution.** If any attached passage carries an approved caution tag for this intervention, attach
  the caution "Review this with a clinician before using it" plus the passage's own limitation text.
  E2 includes E1's records.
- **E3 No source evidence.** If nothing approved matches, say "No published source in AuXel's library
  covers this yet." This is not a judgement on the recommendation.

None of E1-E3 adds, removes, reorders or re-scores a recommendation, or changes the safety-gate result.

### 2.4 Caregiver UI

Each recommendation card shows a "Sources" area: citations for E1, the caution for E2, the E3 sentence
otherwise. Helpful / not helpful marks are recorded per evidence record (RAG-3, not this ticket). Copy
passes `ci-banned-copy` and implies no endorsement by any source.

## 3. Governance

- Outside the BLM wall: new files only under `shared/rag/`, `server/rag/` and the recommendations route
  handler. No change to `shared/behavior/engine/`, `interventionRules.ts` or `interventionCatalog.ts`.
- No external calls; no embeddings; ingestion is an offline CLI (RAG-2).
- No source ingested without recorded written permission (D6; Autism Speaks permission recorded 2026-12-12 in
  `docs/rag/permissions/autism-speaks.md`). Until a source is registered, the corpus is a synthetic
  stub, so the tests can run without any real source text.
- Any table holding a reference to a child or account is classified in `childDataTables.ts`, and the
  drift test decides.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `shared/rag/evidence.ts` | Zod schemas for `EvidenceRecord`, `EvidenceAnnotation`, `EvidenceSet` |
| `shared/rag/annotate.ts` | Pure function `(recommendations, retrieved) -> evidence`, implementing E1-E3 |
| `server/rag/retrieve.ts` | Postgres full-text search + tag filter, deterministic ordering, time budget |
| Recommendations handler | When the flag is on, calls retrieve then annotate; on any error, omits `evidence` |
| `shared/featureRegistry.ts` | `ragEvidence` flag, production off |

## 5. Tests (red first)

1. Flag off: the response is equal to the pre-change golden response (AUX-91/AUX-97 fixtures).
2. Flag on with an empty corpus: the BLM fields are identical to flag off; every recommendation is E3.
3. Flag on with a stub corpus: the BLM fields are identical to flag off, and E1/E2/E3 are assigned as in
   section 2.3.
4. Determinism: the same input twice gives identical `evidence`.
5. A chunk with unapproved tags, or from a source without `granted` permission, never appears.
6. Retrieval throws or exceeds its budget: `evidence` is absent and the response is still 200.
7. The query contains only ids. A spy on the query builder rejects anything else.
8. Static guard: no import from `shared/rag` or `server/rag` into `shared/behavior/**`.
9. Registry wiring test: `ragEvidence` is read only through `isFeatureEnabled`.

## 6. Open decisions

- Approve E1-E3 wording (section 2.3).
- Relevance threshold, record cap and time budget (proposed: 3 records, 300 ms).
- Whether E3 is shown to caregivers, or only to clinicians, in the first release.
