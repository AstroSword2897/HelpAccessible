# Ticket Reality

Canonical engineer-facing map of Linear tickets to repository evidence.
`CODE_READY` ≠ `LINEAR_DONE`. Operational claims require E4/E5 evidence.

**Last filesystem check:** `2026-09-20T02:35:32Z` (UTC).

**Factual asserts (E1_STATIC):**

| Assert | Result |
|--------|--------|
| `assessment-service/` | Present after P3a scaffold (was absent at P0 check `2026-09-14T01:51:40Z`) |
| `rg -c 'assessment\.completed\.v1'` | Present after P2 (`shared/events`, outbox, consumer, contracts) |
| `docs/assessment/GATE_VERDICT.json` | `"status": "NOT_VERIFIED"` (unchanged — never manually VERIFIED) |

**Separation:** Playtime / My World AU-PLAY backlog is **out of scope** for this document. Do not conflate Playtime tickets with Assessment/AAC/Auth/GATE work here.

---

## Linear alignment

| Ticket | repo_state | status | linear_target_state | evidence_path | remaining_exit_criteria | blocker | owner | last_checked_at | eng_vs_ops |
|--------|------------|--------|---------------------|---------------|-------------------------|---------|-------|-----------------|------------|
| AUX-80 | `assessment-service/` scaffolded; flags default OFF; monolith proxy AuthZ (S3) | `READY_FOR_SOAK` / eng `CODE_READY` | Ready for soak — not Linear Done | `assessment-service/`; `registerAssessmentProxyRoutes.ts`; ADR 009 | P3b soak ≥48h + parity 0 | staging calendar | Eng: done scaffold; Ops: soak | 2026-09-14T02:00:00Z | eng then ops |
| AUX-85 | Same cutover surface; flag OFF | `READY_FOR_SOAK` | Ready for soak — not Done | ADR 009 S3 section | P3b + S3 checklist in prod path | staging | Eng + Ops | 2026-09-14T02:00:00Z | eng then ops |
| AUX-89 | `assessment.completed.v1` in `shared/events/schemas.ts`, outbox emit on submit, consumer stub | `CODE_READY` | Eng Done; staging emit optional for Linear Done | `shared/events/schemas.ts`; `server/events/outboxEnvelopes.ts`; `server/assessment/assessmentCompletedConsumer.ts`; route tests | Staging emit id if Linear requires E4 | staging emit optional | Eng | 2026-09-14T01:55:00Z | eng |
| AUX-81 | Rasch shadow tooling CODE_READY; flags default OFF | `CODE_READY` / gated | Annotate gated/pilot-pending — not production Done | `server/assessment/`; `shared/assessment/psychometrics/`; P1a grants + STATUS deferrals | Pilot shadow ON + reports | flags OFF by design | Eng annotate; Ops pilot | 2026-09-14T01:55:00Z | eng tooling / ops pilot |
| AUX-82 | CAT shadow tooling CODE_READY; provisional bank refuses ship | `CODE_READY` / gated | Annotate gated — not production | `shared/assessment/psychometrics/cat/`; `npm run assessment:cat-sim` | Calibrated bank + GATE | provisional bank | Eng / Ops | 2026-09-14T01:55:00Z | eng tooling / ops |
| AUX-83 | GATE `NOT_VERIFIED`; validation cells `NOT_MEASURED` | `OPS_GATED` | Reopen **or** redefine Done = tooling only — must not imply real-user validation | `docs/assessment/GATE_VERDICT.json`; `docs/assessment/PSYCHOMETRIC_VALIDATION_REPORT.md`; `docs/assessment/STATUS.md` | Pilot N≥1, streak≥3, MEASURED cells, human GATE sign-off | human/pilot/calendar | Ops + Psychometric sign-off | 2026-09-14T01:55:00Z | ops/human |
| AUX-77 | `aac-service/` exists; dual-run exit criteria unmet; P4a rollback checklist + consistency script ran locally (count=0) | `OPS_GATED` | Ops-gated / Reopened — not Done | `docs/AAC_DUAL_RUN.md`; `docs/runbooks/aac-dual-run-rollback.md` | 7d dual-write, 48h consistency, rollback test, monolith ingest off | calendar/staging soak | Ops | 2026-09-14T02:00:00Z | ops |
| AUX-66 | `auth-service/` exists; `AUTH_VERIFY_VIA_SERVICE` default OFF; P5a runbook present | `OPS_GATED` | Annotate staging cutover pending | `docs/runbooks/auth-verify-cutover.md`; `server/authVerifyPolicy.ts` | Staging smoke + P5b prod | staging_access | Eng runbook CODE_READY; Ops smoke | 2026-09-14T02:00:00Z | eng then ops |
| AUX-67 | Same auth verify cutover surface | `OPS_GATED` | Staging/prod pending as scoped | same | OpenAPI remains draft until Arch+Sec sign-off | human approval | Security + Arch | 2026-09-14T02:00:00Z | ops/human |
| AUX-127 | ADR 011 RFC only; no multimodal implementation | `CODE_READY` (RFC) / Epic open | Keep Epic open — never LINEAR_DONE for RFC | `docs/adr/011-multimodal-foundation-rfc.md` | Human acceptance of design later | human | Eng RFC | 2026-09-14T02:00:00Z | eng RFC only |

`linear_update`: pending human / authorized Linear tool (`PENDING_HUMAN_SIGNOFF`).

---

## Security and Auth (S0)

Risk register. Status uses `CONTROLLED` | `OPEN` | `DEFERRED`.

| ID | Risk | status | evidence_path | phase |
|----|------|--------|---------------|-------|
| R1 | Therapist persists `aiSummary` under read AuthZ | `CONTROLLED` | `server/routes/registerAssessmentRoutes.ts` analyze → `assertChildAccess(..., "write")`; `server/routes/registerAssessmentRoutes.test.ts` therapist 403 — vitest exit 0 (2026-09-14); listed in `.github/workflows/ci.yml` | S1 |
| R2 | Forged client `supportLevel` | `CONTROLLED` | `shared/assessment/deterministicScoring.ts` `authoritativeScoresFromSubmit`; HTTP forged-tier test — same vitest file exit 0 | S1 |
| R3 | Item-bank leaks IRT params | `CONTROLLED` | GET item-bank strip; HTTP test — same vitest file exit 0 | S1 |
| R4 | θ / shadow on client assessment JSON | `CONTROLLED` | `shared/assessment/invariants.ts`; route `assertNoShadowLeakage` — same vitest file exit 0 | S1 |
| R5 | Child PII on `assessment_responses` | `CONTROLLED` | Migration `064`; invariant B / parity | P1a |
| R6 | Auth verify without fail-closed | `CONTROLLED` (eng) / staging smoke `PENDING_STAGING_ACCESS` | `server/authVerifyPolicy.ts` + tests exit 0; `docs/runbooks/auth-verify-cutover.md` | S2/P5a |
| R7 | Sidecar reachable without session AuthZ | `CONTROLLED` (Node proxy + Caddy) / sidecar loopback `OPEN` as bind-address | Assessment: `registerAssessmentProxyRoutes.ts` + 401/403 tests. AAC: probes **B** on `:4002/v1/tablet-events` (`docs/audit/AAC_HTTP_PROBES.md`); Node `/api/aac` now `requireAuth`+`assertChildAccess`; Caddy no longer skips Node for `/api/aac/*`. Flags default OFF. Do not claim G1 PASS: loopback sidecar still has no session. | S3 / Phase 3A |
| R8 | Adaptive scoring without GATE | `CONTROLLED` | `server/assessment/flags.ts` requires VERIFIED | P1a |
| R9 | Event payload leaks psychometrics / free-text | `CONTROLLED` | `assessment.completed.v1` strict payload + `assertAssessmentCompletedNoShadowLeakage`; vitest schemas + consumer + submit emit | P2 |

---

## Phase status

| Phase | Engineering status | Operational status | Notes |
|-------|-------------------|--------------------|-------|
| P0 | `CODE_READY` | `NOT_APPLICABLE` | `docs/TICKET_REALITY.md` + STATUS Linear alignment |
| S0 | `CODE_READY` | `NOT_APPLICABLE` | Risk register above |
| S1 | `CODE_READY` | `NOT_APPLICABLE` | AuthZ vitest exit 0; CI lists test file |
| P1a | `CODE_READY` | `NOT_APPLICABLE` | Grants script + STATUS deferrals; flags tests already green |
| P1b | `NOT_STARTED` | `OPS_GATED` | See `docs/TICKET_REALITY_OPS_TEMPLATES.md` — no fabricate |
| P2 | `CODE_READY` | `NOT_APPLICABLE` | Event eng; staging emit not claimed |
| P3a | `CODE_READY` | `READY_FOR_SOAK` | assessment-service + proxy AuthZ; flags OFF |
| Phase 3A | `CODE_READY` | `NOT_APPLICABLE` | AAC HTTP probes + AuthZ inventory + Node/Caddy AAC remediation + 401/403 tests. **G1 not PASS** (sidecar `:4002` still unauthenticated on loopback). Evidence: `docs/audit/AAC_HTTP_PROBES.md`, `docs/audit/API_AUTHZ_INVENTORY.md` |
| S3 | `CODE_READY` | `NOT_APPLICABLE` | Proxy 401/403 tests (assessment + AAC) |
| P3b | `NOT_STARTED` | `PENDING_CALENDAR_SOAK` | Ops template only |
| P4a | `CODE_READY` | `NOT_APPLICABLE` | `docs/runbooks/aac-dual-run-rollback.md` |
| P4b | `NOT_STARTED` | `OPS_GATED` | Full AAC_DUAL_RUN — template only |
| P5a/S2 | `CODE_READY` | `PENDING_STAGING_ACCESS` | Runbook + auth verify tests green |
| P5b | `NOT_STARTED` | `OPS_GATED` | Prod AUTH_VERIFY — template only |
| P6 | `CODE_READY` | `NOT_APPLICABLE` | L1–3 inventory + tests |
| P7 | `CODE_READY` | `NOT_APPLICABLE` | ADR 011 RFC only; AUX-127 stays open |

---

## Ops evidence templates (do not fabricate)

- Staging soak / parity timestamps: leave empty until operator fills.
- GATE / MEASURED / Linear Done: only with real artifacts.
- See also: `docs/assessment/STATUS.md`, `docs/AAC_DUAL_RUN.md`, `docs/audit/AAC_HTTP_PROBES.md`, `docs/audit/API_AUTHZ_INVENTORY.md`, `docs/runbooks/` (auth-verify cutover when P5a lands).
