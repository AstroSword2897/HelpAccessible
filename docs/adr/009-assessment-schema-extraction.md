# ADR 009: Assessment schema extraction

**Status:** Accepted  
**Date:** 2026-09-01  
**Deciders:** Architecture / Assessment  

## Context

Migration `035` reserved empty `assessment` schema and `auxel_assessment` NOLOGIN role. Skill tables (`skill_assessments`, `skill_targets`, `skill_session_logs`) live in `public`. GOVERNANCE G5 requires an RFC before `SET SCHEMA`. This ADR authorizes a **single-cutover move** (no dual-write window) because assessment writes are low-frequency, monolith-owned, and tables have no cross-service readers.

## Decision

1. Create `assessment.item_bank` (3PL parameters) via `059_assessment_item_bank.sql`.
2. Move `skill_assessments`, `skill_targets`, `skill_session_logs` to `assessment` via `060_assessment_schema_move.sql` using `ALTER TABLE … SET SCHEMA assessment`.
3. Drizzle definitions live in [`shared/assessmentSchema.ts`](../../shared/assessmentSchema.ts); [`shared/schema.ts`](../../shared/schema.ts) re-exports for backward compatibility.
4. Cross-schema FK: `skill_targets.child_id` → `public.child_profiles(id)` retained (Postgres allows cross-schema FK).
5. Grants: `auxel_assessment` owns tables; monolith app role receives USAGE on `assessment` + DML on moved tables (migration cites this ADR — privilege-guard exception).
6. No microservice extraction in this ADR; schema boundary only.

## Rollback

1. `ALTER TABLE assessment.skill_* SET SCHEMA public;`
2. `DROP TABLE assessment.item_bank;`
3. Revert Drizzle to `public` pgTable definitions.

## Exit criteria (future service extraction)

1. `assessment` schema populated; parity tests green.
2. Contracts for assessment HTTP surface versioned under `contracts/`.
3. Follow-up RFC for assessment-service read-flip.

## References

- [GOVERNANCE.md](../GOVERNANCE.md) G5
- [SERVICE_BOUNDARIES.md](../SERVICE_BOUNDARIES.md)
- Migrations: `059`, `060`
