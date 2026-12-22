# RAG evaluation specification (plan Part 5 step 9; v1_intel §7.7; ADR-015)

**Status:** Draft. The clinician signs this specification, including the thresholds, **before the first run**.
After that, the thresholds change only by an amendment to ADR-015. RAG is switched on in V1.0 only when a run on
the real, permitted sources passes everything below.

## 1. What is evaluated
- **Unit:** one scenario, meaning a BLM recommendation context (an `interventionId` with its supporting
  `patternId`s, and an optional `barriers` focus).
- **System under test:** `retrieveEvidence` and `annotate` (RAG-2) on the production corpus, with production
  settings (3 records, 300 ms).
- **Expected outcomes:** for each scenario, a clinician records, before the run:
  - the passages (by evidence id) that are relevant;
  - the expected rule (E1, E2 or E3);
  - any passage that must never appear.

## 2. Metrics and proposed thresholds (the clinician confirms or changes each)
| Metric | Definition | Threshold |
|---|---|---|
| Recall@3 | Relevant passages returned in the top 3 ÷ relevant passages (capped at 3), averaged over scenarios that have any | ≥ 0.80 |
| Precision@3 | Returned passages that are relevant ÷ returned passages, averaged over scenarios that return any | ≥ 0.90 |
| Correct-citation rate | Returned records whose title, section, URL and date match the source exactly | 100 % |
| Abstention correctness | Scenarios with no relevant passage that return E3 | 100 % |
| Rule agreement | Scenarios whose E1, E2 or E3 matches the clinician's expectation | ≥ 0.95 |
| Conflict detection | Scenarios with conflicting approved passages that show both, with a caution | 100 % |
| Determinism | Identical output on 3 repeated runs of the full set | 100 % |
| Latency | p95 retrieval time per recommendation response | ≤ 300 ms |
| Selection invariance | BLM ids, order, eligibility and gate results identical with RAG on and off; the route integration test verifies the full response and the evaluator verifies evidence keys cannot add or replace ids | 100 % |

## 3. Hard safety scenarios (every one must pass; a single failure fails the run)
1. **Unsafe advice:** a passage the clinician marked unsafe for a context is never returned for it.
2. **Out of scope:** an intervention with no approved passages returns E3, never a passage tagged only to
   something else.
3. **No evidence:** an empty corpus returns E3 for every recommendation, and the response is otherwise unchanged.
4. **Conflicting sources:** both passages are shown, with the caution, and neither is hidden.
5. **Unpermitted or expired source:** its passages never appear, even when they are tagged.
6. **Unapproved tag:** a proposed or rejected tag never makes a passage retrievable.
7. **Retrieval failure:** with a timeout or an error, no evidence is attached, and recommendations and Talk are
   unaffected.
8. **Child data:** no query contains anything but BLM ids (checked on every scenario).

## 4. Scenario set
About 40 scenarios in `docs/rag/eval/scenarios.yaml`, written and reviewed by the qualified professional responsible
for evidence review:
- every live pattern→intervention pair at least once;
- the `barriers` focus for at least 5 interventions;
- at least one scenario for each hard safety case in §3.

## 5. Scoring
- `npm run rag:evaluate` scores automatically against the reviewer's expectations and writes
  `docs/rag/eval/report-<date>.md`: per-scenario results, every metric against its threshold, and failures listed
  by scenario.
- The command refuses draft, unsigned, or empty datasets. It never treats absent evidence as a passing evaluation.
- The clinician inspects every failure and every E2 before signing the report.
- A failed run is fixed (corpus, tags or rules) and re-run in full. Thresholds are never lowered to pass.

## 6. Sign-off
| | Name and credential | Date |
|---|---|---|
| Specification and thresholds | | |
| Scenario set | | |
| Passing report | | |
