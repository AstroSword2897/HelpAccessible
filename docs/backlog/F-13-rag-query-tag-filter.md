# F-13: the RAG query narrows by tag before it groups

Audit: `docs/architecture/V1_PRELIMINARY_AUDIT.md` F-13. Plan: SP-9b (Postgres full-text retrieval: the indexes the
query plans show are needed).

## What is wrong

`PostgresEvidenceIndex.search` (`server/rag/evidenceIndex.ts`) joins **every** approved tag row to its chunk, groups
by chunk, and only then drops the chunks with no matching tag, in `HAVING`. The partial index
`rag_chunk_tags_lookup (kind, value) WHERE status = 'approved'` (migration 081) is never used, so the cost grows with
the whole corpus, not with the matches.

Measured on a synthetic corpus (Postgres 17, throwaway database; 3 tag rows per chunk plus a caution on 1 in 10;
50 granted sources; best of 5, `EXPLAIN ANALYZE`):

| Chunks | Current | With the tag filter | Result |
|---|---|---|---|
| 1,000 | 2.2 ms | 0.4 ms | identical |
| 20,000 | 42.4 ms | 7.6 ms | identical (all 1,668 rows, no limit) |
| 200,000 | 434.6 ms | 54.5 ms | identical |

All queries in one request share `RETRIEVAL_BUDGET_MS` = 300 ms (`server/rag/retrieve.ts`). Past it the caregiver
gets no evidence at all (ADR-015 §6). The current query alone exceeds the budget at 200,000 chunks. The permitted
corpus is small today, so this is growth headroom, not a live outage.

## Intended behaviour

- One added condition in `WHERE`: the chunk has at least one approved tag that matches **directly** (a primary kind
  for the focus, with the intervention id) or **through a pattern** (`kind = 'pattern'`, value in the query's
  patterns; recommendation focus only). It is a semi-join on `rag_chunk_tags`, which can use
  `rag_chunk_tags_lookup`.
- The join to `t` is unchanged, so every approved tag of a surviving chunk is still aggregated. `topic`, `caution`
  and `tag_rank` come out the same. `HAVING` stays as the statement of the rule.
- Same rows, same order, same fields. No schema change, no new index.

## Tests

The current query is the specification, so the tests pin the behaviour the filter must not change
(`test/system/rag-evidence-index.system.test.ts`, real Postgres):
- A chunk matched only through a pattern, which also carries an approved caution tag for the intervention, is
  returned with `topic` = the pattern and `caution` = true. A filter on the tag join instead of a semi-join would
  lose the caution.
- A chunk whose only tag is a caution for the intervention is not returned.
- A chunk tagged for a different intervention is not returned.
- Barriers focus: a `caregiver_tips` tag matches directly; a pattern tag does not.

The existing cases (approved only, granted source only, the caution, the pattern match, the withdrawn claim) must
pass unchanged.

## Mutation check

- The filter applied to the tag join (`t`) instead of as a semi-join: the caution case goes red.
- The pattern branch dropped from the filter: the pattern case goes red.
- The barriers kinds left out of the filter: the barriers case goes red.

Run 2026-12-21 on a throwaway Postgres 17: each mutation turned the expected case red. The filter on `t` also broke
the existing E2 caution test; dropping the pattern branch also broke the existing withdrawn-claim test. Unmutated:
4/4 system tests and 55/55 RAG unit tests pass; `tsc` is clean.
