# Instructional safety data governance

`instructional_decisions` rows are child educational/behavioral records.

- Every read is child-scoped via `assertOwnsChild`.
- No cross-child list route exists.
- Decisions stay off the Redis outbox and `mlplatform.events_raw` until a consented Phase 4 cohort exists.

**School and other FERPA-covered deployments are not authorized until a named legal review (person + date) is recorded in this file.**

Legal review: _not recorded_.
