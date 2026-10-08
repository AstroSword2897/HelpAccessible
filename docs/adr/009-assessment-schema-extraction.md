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
6. No microservice extraction in the original schema move; schema boundary only.

### Known drift: foreign keys (recorded 2026-10-06, AUX-79)

Databases that went through `023` / `024` / `060` keep the three foreign keys those migrations
created, all `ON DELETE CASCADE` (proven by `test/system/assessment-060-move.system.test.ts`):
- `skill_targets` → `public.child_profiles` (`023`);
- `skill_session_logs` → `public.child_profiles` and → `assessment.skill_targets` (`024`).

**`skill_assessments` has no foreign key on any database.** `drizzle-kit push` created it in
`public` from a definition that declared no reference (`shared/schema.ts` before `cbc71ba`), and no
migration adds one; `060` moves it as it is.

Databases created by `drizzle-kit push` (fresh installs and CI) have **none of the three** either:
`shared/assessmentSchema.ts` declares no references, and on those databases `060` is a no-op.

- **Today:** the only code that deletes child profiles is the synthetics cleanup
  (`server/storage/db/synthetics.ts`). On every database it leaves the deleted children's
  `skill_assessments` rows behind; on a pushed database it also leaves their `skill_targets` and
  `skill_session_logs` rows.
- **Any future child or account deletion** would leave assessment data about the child behind, on
  every database, and more of it on pushed ones.
- **Decision needed (owner TO CONFIRM; assessment / data / privacy):** declare the references for
  all three tables in `shared/assessmentSchema.ts` and add an idempotent migration that creates them
  where missing, including the `skill_assessments` key that never existed. That migration must first
  decide what happens to orphaned rows already present, which is a data-deletion choice.

## Follow-up: assessment-service cutover (Ticket Reality P3a / S3)

**Engineering status:** scaffold `CODE_READY` / `READY_FOR_SOAK`. Flags default **OFF**.

1. Service: [`assessment-service/`](../../assessment-service/) (Express, OpenAPI `openapi/v1.yaml`, health on `:4004`; it moved off `:4003`, which inference-service uses).
2. Flags: `ASSESSMENT_VIA_SERVICE`, `ASSESSMENT_SERVICE_URL`, client `VITE_ASSESSMENT_VIA_SERVICE` — all default off.
3. **S3 AuthZ boundary:** Browser session AuthZ runs on the **monolith proxy** ([`registerAssessmentProxyRoutes.ts`](../../server/routes/registerAssessmentProxyRoutes.ts)). Require `requireAuth` + child ownership / `assertChildAccess` (analyze = **write**) before forwarding. assessment-service is not a public unauthenticated child API.
4. **LLM/analyze:** OpenAI keys remain on the monolith; the service returns a deterministic summary only. Prefer keeping LLM execution on the monolith if secret separation is costly.
5. Offline parity helper: `npx tsx scripts/check-assessment-service-parity.ts` (does not claim staging soak).
6. Production / Linear Done for AUX-80/85 requires **P3b** staging soak (≥48h) + parity defects 0 — ops evidence only.

## Rollback

1. `ALTER TABLE assessment.skill_* SET SCHEMA public;`
2. `DROP TABLE assessment.item_bank;`
3. Revert Drizzle to `public` pgTable definitions.
4. Service cutover rollback: set `ASSESSMENT_VIA_SERVICE=0` (and client Vite flag unset).

## Exit criteria (future service extraction)

1. `assessment` schema populated; parity tests green.
2. Contracts for assessment HTTP surface versioned under `contracts/`.
3. Follow-up RFC for assessment-service read-flip — **this section** + P3a scaffold.

## References

- [GOVERNANCE.md](../GOVERNANCE.md) G5
- [SERVICE_BOUNDARIES.md](../SERVICE_BOUNDARIES.md)
- [TICKET_REALITY.md](../TICKET_REALITY.md)
- Migrations: `059`, `060`, `064`
