# RAG-5: an idea with no published source shows no evidence box (owner, 2026-12-25)

## What changes

Owner: "do not say no published source in auxel's library covers this yet".

Before: with source evidence on, every idea whose evidence is E3 (nothing approved in the library matches) showed a
"Published evidence and safety information" box with the line "No published source in AuXel's library covers
this yet."

Now:

| Evidence | What the caregiver sees |
|---|---|
| E1 (approved passages) | The box, with the passages, sources and links, as before |
| E2 (passages with a caution) | The box, with the caution, passages and sources, as before |
| E3 (nothing approved matches) | **No box and no sentence** |
| No evidence in the response (source evidence off) | No box, as before |

The same applies on every screen that shows the box: Overview's "What to do next", the care plan item, and ABC
Log's "Recommended next steps".

## Governance

- Display only. The E1/E2/E3 annotation, the recommendations, their order and the safety gate are unchanged
  (RAG-1 §2.3: E1–E3 never add, remove, reorder or re-score an idea).
- The unused `EVIDENCE_COPY.noSourceEvidence` string is removed so it can't come back by accident.
- Source evidence still comes only through RAG; nothing is hard-coded.

## Responsibilities

| Unit | Change |
|---|---|
| `client/src/components/behavior/RecommendationCard.tsx` `RecommendationSources` | Renders nothing for E3 |
| `shared/rag/evidence.ts` | Drops `noSourceEvidence` |
| RAG-1, RAG-2, `docs/rag/content-policy.md`, `ARCHITECTURE.md` | Say E3 shows nothing |

## Tests

- `RecommendationCard.test.tsx`: E3 renders no "Sources" region and not the old sentence; E1 and E2 still render.
- `AbcLog.test.tsx`: an E3 idea in "Recommended next steps" has no "Sources" region.
