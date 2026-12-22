# Citation accuracy report

**Production-corpus result:** not measured<br>
**Engineering verification:** passed on synthetic fixtures

The automated and system tests verify that a retrieved passage carries the source id, title, URL, section,
publication date, limitations, and original stored passage from the registered database records. They also verify
that pending, refused, expired, unapproved, and unrelated records are not returned.

`npm run rag:evaluate` adds an independent check against the citation snapshots in
`docs/rag/eval/scenarios.yaml`. A returned evidence id that is missing from the reviewed snapshot, or whose source
fields differ from it, counts as an incorrect citation. The required correct-citation rate is 100%.

No production percentage is reported yet because the repository has neither a reviewed production scenario set nor
a permitted production corpus snapshot. The evaluator intentionally refuses to generate a release report while the
dataset is draft or empty. This prevents an empty corpus from being presented as successful validation.

## Reproduce the engineering checks

```bash
npx vitest run shared/rag/evaluation.test.ts server/rag/rag.test.ts
npm run test:system -- test/system/rag-evidence-index.system.test.ts
```

The system test requires `DATABASE_URL` and uses synthetic source text. It proves the database path works; it does
not provide clinical or source-quality validation.
