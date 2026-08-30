# AuXel governance

Normative policy for architecture foundations, contracts, database privileges, and extraction. CI enforces a subset (contracts drift, migration privilege guards, migration idempotency). Full behavioral map: [BEHAVIORAL_LEARNING.md](./BEHAVIORAL_LEARNING.md). Service how-tos: [SERVICE_BOUNDARIES.md](./SERVICE_BOUNDARIES.md), [SERVICE_CI.md](./SERVICE_CI.md), [SERVICE_CONTRACTS.md](./SERVICE_CONTRACTS.md).

## G1. Ownership matrix

| Asset | Primary | Secondary | Without RFC? |
|-------|---------|-----------|--------------|
| `public` tables (monolith) | App / monolith | Security | Additive columns/indexes: yes; renames/drops: RFC |
| Empty schemas `auth`…`crisis`; `mlplatform` objects | Architecture | Security | Objects inside reserved schema: RFC + migration ([ADR 001](./adr/001-mlplatform-schema-objects.md) for mlplatform scaffold) |
| Role `auxel_<schema>` grants | Security / DBA | Architecture | SQL-only; superuser apply; never in app runtime PRs |
| Domain events `*.v1` | Domain (behavior/crisis) | Architecture | Optional additive fields: PR + contract regen; breaking: `*.v2` + RFC |
| `contracts/http/*` | API owners | Architecture | Same as events |
| `shared/behavior/**` | Behavior domain | Product/clinical docs | Logic: PR; taxonomy ID renames: RFC |
| OTEL / Grafana JSON | Observability | App | New metrics: PR; removing panels: RFC |
| CI templates / privilege-guard | Platform | Architecture | Removing required gates: RFC |
| Sample / export scripts | Behavior domain | Privacy | PHI in samples: blocked |

### Schema ↔ future service map (tables stay in `public` until extraction RFC)

| Schema | Future intent | Current monolith home |
|--------|---------------|------------------------|
| `auth` | Identity / sessions | `users`, `sessions`, password-reset tables |
| `aac` | Tablet / boards | `tablet_events`, board settings on profiles |
| `voice` | TTS / enrollment | voice tables + `voice-service` |
| `assessment` | Skill assessment | `skill_assessments`, skill targets/logs |
| `personalization` | Adaptive + journey | adaptive snapshots/audits, `learner_profile` |
| `analytics` | Outcomes / read models | `outcome_snapshots`, behavior analytics |
| `crisis` | Crisis / alerts | `crisis_*` |
| `mlplatform` | ML offline training scaffold (events / feature values / metadata) | none in monolith; see [ADR 001](./adr/001-mlplatform-schema-objects.md), [ML_PLATFORM.md](./ML_PLATFORM.md) |

## G2. Change-control classes

1. **Routine PR** — additive, backward-compatible; CI green; one reviewer.  
2. **RFC required** — breaking wire format, table move/rename, privilege expansion, cross-schema FK, new LOGIN role, removing CI gates, new event type consumers must handle. Minimum RFC content: motivation, blast radius, rollback, contract impact (`docs/adr/` or linked PR section).  
3. **Security-sensitive** — `GRANT` / `ROLE` / passwords / TLS / cookies / sessions / **trace attribute allowlists**; Security review note in PR.

### Hard bans (policy + CI where noted)

| Ban | Enforcement |
|-----|-------------|
| `ALTER TABLE … SET SCHEMA` | CI privilege-guard (`rg`) |
| App DB role granted on reserved schemas | CI privilege-guard |
| Cross-schema FKs from `public` into reserved schemas | CI heuristics + review |
| Ship event/API Zod changes without regenerating `contracts/` | `contracts:check` |
| Samples with emails, real names, identifying ABC free text | Review + fixture policy |

## G3. Contract versioning

- Version lives in the event `type` string (`behavior_event.created.v1`).  
- **Allowed on `vN`:** optional fields; careful enum widen with unknown handling.  
- **Forbidden on `vN`:** remove/rename fields; change types; require formerly optional fields; change Redis stream entry shape.  
- **Breaking:** introduce `*.v(N+1)`, dual-publish/read period in RFC, retire `vN` after consumer checklist.  
- Regenerate with `npm run contracts:generate`; never hand-edit JSON Schema.  
- **Zod refine caveat:** JSON Schema is a **floor**. `.refine()` / `.superRefine()` (e.g. [`shared/passwordPolicy.ts`](../shared/passwordPolicy.ts), phase4 invite refinements) do **not** survive `zod-to-json-schema`. Consumers must still validate with Zod (or equivalent) for full semantics. See [SERVICE_CONTRACTS.md](./SERVICE_CONTRACTS.md).

## G4. Database privileges and migrations

- Apply [`migrations/035_service_schemas_and_roles.sql`](../migrations/035_service_schemas_and_roles.sql) as **superuser / DB owner** only.  
- **Roles are not `IF NOT EXISTS`:** every `CREATE ROLE` must use:

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'auxel_auth') THEN
    CREATE ROLE auxel_auth NOLOGIN;
  END IF;
END $$;
```

- Schemas: `CREATE SCHEMA IF NOT EXISTS`.  
- Roles: `NOLOGIN` only in this phase **except** LOGIN `auxel_auth_svc` authorized by [ADR 003](./adr/003-auth-service-verify-reader.md); no passwords in git; other LOGIN roles only via RFC + secrets manager.  
- Least privilege: `USAGE` + `CREATE` on own schema; `REVOKE ALL ON SCHEMA public FROM auxel_<schema>`; no `SUPERUSER` / `CREATEDB` / `BYPASSRLS`.  
- App `DATABASE_URL` role remains on `public` until extraction RFC.  
- LOGIN role `auxel_auth_svc` is authorized by [ADR 003](./adr/003-auth-service-verify-reader.md) for SELECT-only verify; no password in git.  
- CI `migration-validate` re-applies `035` twice to prove idempotency.  
- Dropping roles/schemas in prod requires RFC.

## G5. Extraction readiness gates

Before carving out a microservice, all of:

1. Target schema populated only via approved migration  
2. Table move only after dual-write/cutover RFC (see [EVENTS.md](./EVENTS.md) Phase 6 where relevant)  
3. Service CI via `service-ci-template.yml` (lint, typecheck, unit, migration-check) green  
4. Versioned contracts under `contracts/`; consumer tests exist  
5. Schema-scoped DB role; no `public` write unless RFC  
6. OTEL `service.name`; named dashboard/alert owners  
7. Privacy review for logs, metrics, **and traces** (G6)  
8. Runbook + rollback in RFC  

Until then: monolith is system of record; empty schemas are **reservations only**.

## G6. Observability data rules (metrics, logs, traces)

- **Metrics:** infrastructure OK; learning-effectiveness metrics are backlog; prefer `auxel_<domain>_*`; no high-cardinality `child_id` Prometheus labels without RFC.  
- **Logs:** existing redaction; export aggregates only; no raw antecedents/behaviors in committed samples.  
- **Traces (Tempo):** Span attributes are in scope. Crisis spans use opaque `"child.id_hash"` (HMAC, see [`server/observability/telemetryIds.ts`](../server/observability/telemetryIds.ts)) — never raw numeric `"child.id"`. Ban ABC free text, passwords, session tokens, raw email as span attributes. Changing PII-ish span attributes is **Security-sensitive**. Extraction RFCs must state a trace attribute allowlist.  
- **Grafana:** `auxel-` prefix under deploy provisioning; removing ops-critical panels needs RFC.  
- **Alertmanager:** null receiver until a notification RFC.

## G7. PR checklist (foundation-related)

- [ ] Change class: Routine / RFC / Security-sensitive  
- [ ] Contracts regenerated if Zod wire schemas changed  
- [ ] No `SET SCHEMA` / no app-role grants onto reserved schemas (privilege-guard green), except ADR-002 dual-write grants on `auth` ([ADR 002](./adr/002-auth-schema-dual-write.md))  
- [ ] Samples anonymized  
- [ ] Role creates use DO-block idempotency if migrations touched  
- [ ] Trace/log/metric attribute changes reviewed against G6  
- [ ] CI contracts / migration-validate / privilege-guard not bypassed  

## Related

- [SERVICE_BOUNDARIES.md](./SERVICE_BOUNDARIES.md)  
- [SERVICE_CI.md](./SERVICE_CI.md)  
- [SERVICE_CONTRACTS.md](./SERVICE_CONTRACTS.md)  
- [CONTRIBUTING.md](../CONTRIBUTING.md)  
