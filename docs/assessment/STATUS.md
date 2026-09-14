# Assessment psychometrics — STATUS

Single source of truth for gated rollout. Code never marks time/human gates VERIFIED.

| Gate | State | Evidence path |
|------|--------|----------------|
| Migration 064 DDL + 72 seeds + down | CODE_READY | `migrations/064_assessment_item_versioning.sql` (+ `_down.sql`); CI step “Assessment 064 up → down → up”; `shared/assessment/fixedForm.test.ts` seed↔catalog |
| Shared catalog + deterministic scoring | CODE_READY | `shared/assessment/fixedForm.ts`, `deterministicScoring.ts`; SkillAssessment + analyze fallback; vitest green |
| Item capture + flags (default OFF) | CODE_READY | `server/assessment/flags.ts`; storage same-tx capture; Invariant A assert on GET/POST |
| Invariants A/B tests | CODE_READY | `shared/assessment/invariants.test.ts`; memory capture test; ADR 010; migration COMMENT |
| Parity script (zero defects offline) | CODE_READY | `npm run check:assessment-parity` → `docs/assessment/reports/PARITY_*.json` |
| **Remediation F-001 analyze AuthZ** | CODE_READY | Analyze uses `assertChildAccess(..., "write")`; HTTP: therapist 403 (`server/routes/registerAssessmentRoutes.test.ts`) |
| **Remediation F-003 server recompute** | CODE_READY | `authoritativeScoresFromSubmit`; forged client `supportLevel` overwritten; HTTP + unit tests |
| **Remediation F-002 item-bank strip** | CODE_READY | `GET /api/assessment/item-bank` returns `{itemCode,domain,itemText,status}` only |
| **Remediation F-004 Invariant A HTTP** | CODE_READY | `assertNoShadowLeakage` on submit/get responses in route tests |
| Migration 064 applied (operator DB) | NOT_VERIFIED | Operator: `psql` apply + CI migration-validate on CI DB |
| 3-day parity streak | NOT_VERIFIED | `npm run assessment:parity-streak` (STREAK≥3) |
| Pilot item-capture households | NOT_VERIFIED | Enrollment table (none yet) |
| Real shadow comparison cycles | NOT_VERIFIED | `docs/assessment/reports/SHADOW_REPORT_*.md` with N>0 |
| CAT simulation on calibrated bank | NOT_VERIFIED | `npm run assessment:cat-sim` refuses provisional; real calibrated bank TBD |
| Psychometric validation MEASURED cells | NOT_VERIFIED | `docs/assessment/PSYCHOMETRIC_VALIDATION_REPORT.md` |
| Human sign-off on GATE_VERDICT | NOT_VERIFIED | `docs/assessment/GATE_VERDICT.json` |
| Adaptive scoring production | OFF | Requires `ASSESSMENT_ADAPTIVE_SCORING=1` AND VERIFIED gate + cohort allowlist |

## Linear alignment

Canonical ticket ↔ repo map: [`docs/TICKET_REALITY.md`](../TICKET_REALITY.md) (S0 security risk register, phase status, AUX-80/85/89/83/81/82/77/66/67/127).

| Ticket | Honest state (do not mark Linear Done without evidence) |
|--------|---------------------------------------------------------|
| AUX-80 / AUX-85 | `assessment-service/` scaffolded; flags OFF; P3b soak still required for Linear Done |
| AUX-89 | `assessment.completed.v1` eng `CODE_READY` (staging emit optional) |
| AUX-81 / AUX-82 | Tooling `CODE_READY`, flags OFF — gated / not production |
| AUX-83 | GATE `NOT_VERIFIED`; validation `NOT_MEASURED` — ops/human |
| Adaptive scoring prod | OFF until GATE `VERIFIED` via gate procedure |

## Deferred (audit F-005 / F-006 / F-008)

| Item | State | Notes |
|------|--------|-------|
| Shadow job durability (F-005) | `DEFERRED_UNTIL_SHADOW_ON` | Submit path fire-and-forgets `runShadowScoringAfterCommit` via `void (async () => …)()` in `registerAssessmentRoutes.ts`. Process crash after HTTP 201 can lose shadow rows. Durable job / queue tracked for flag-enablement; do not treat shadow as durable today. |
| `assessment.shadow.*` alerts | `alerts=DEFERRED_UNTIL_SHADOW_ON` | No Prometheus rules under `deploy/observability/` for shadow yet — intentional until shadow flags ON in staging. |
| Adaptive scoring HTTP branch (F-006) | Deferred | Requires GATE_VERDICT VERIFIED |
| Grant-smoke responses/shadow (F-008) | P1a eng | `scripts/ci-assessment-grants.sh` asserts SELECT/INSERT on `assessment.assessment_responses` and `assessment.shadow_scores` when `DATABASE_URL` is available |

## Invariants

- **A:** No skill-assessment route returns `theta` / `shadow_*` / `cutpoint_version`.
- **B:** `assessment_responses` has no child-identifying columns.

## Flags (default OFF)

- `ASSESSMENT_ITEM_CAPTURE`
- `ASSESSMENT_RASCH_SHADOW`
- `ASSESSMENT_CAT_SHADOW`
- `ASSESSMENT_ADAPTIVE_SCORING` (+ `ASSESSMENT_ADAPTIVE_COHORT_USER_IDS`)

## Last local verify (agent)

- `npx vitest run shared/assessment server/assessment server/storage/memory/assessment.test.ts server/routes/registerAssessmentRoutes.test.ts` — pass
- `npx tsc --noEmit` — pass
- `npm run check:assessment-parity` — 0 defects (offline)
- `npm run check:assessment-blm` — OK
- `npm run assessment:gate` — NOT_VERIFIED (correct)
- CI/DB 064 up→down→up — **PASS** locally on Docker `auxel_migrate` (see `docs/assessment/reports/CI_DB_VERIFY_2026-09-06.md`). GitHub Actions run still to confirm after PR push (`gh` unauthenticated here).
