## Behavior engine change checklist

Use this template when modifying files under `shared/behavior/`, `server/behavior*.ts`, or behavior-related routes.

### Evidence & clinical review

- [ ] [`docs/behavior-evidence-map.md`](../docs/behavior-evidence-map.md) updated for affected patterns/interventions
- [ ] BCBA review comment with sign-off attached to this PR
- [ ] Clinical scenario tests updated if recommendation behavior changed (`shared/behavior/engine/fixtures/clinical/`)

### Technical validation

- [ ] Golden master tests pass (`shared/behavior/engine/pipeline.golden.test.ts`)
- [ ] Equivalence tests pass for any migrated matchers (Phase B+)
- [ ] Trace completeness tests pass (`shared/behavior/engine/pipeline.test.ts`)
- [ ] Full Vitest suite green (`npm test`)
- [ ] Performance budget met: pipeline < 80ms p95 on 200+200 event fixture
- [ ] [`ARCHITECTURE.md`](../ARCHITECTURE.md) / behavior docs updated if engine contracts or closed-loop APIs changed (or N/A)

### Trace & safety

- [ ] Affected patterns/recommendations include `evidenceLevel` + `citationKey` in engine trace
- [ ] `clinicianReviewRequired` set correctly on action-severity / priority-0 items
- [ ] No partial persist state on apply failure (transaction test if L3 persist changed)

### Notes for reviewers

<!-- Describe clinical rationale, BCBA sign-off link, and any intentional golden-master updates -->
