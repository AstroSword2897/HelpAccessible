# Service boundaries (reservations only)

Empty PostgreSQL schemas and `NOLOGIN` roles reserve future ownership **without moving tables**. Monolith remains the system of record. Policy: [GOVERNANCE.md](./GOVERNANCE.md).

## Schemas and roles

Created by [`migrations/035_service_schemas_and_roles.sql`](../migrations/035_service_schemas_and_roles.sql) (superuser apply):

| Schema | Role | Intent |
|--------|------|--------|
| `auth` | `auxel_auth` | Identity / sessions. Dual-write shadow tables: [ADR 002](./adr/002-auth-schema-dual-write.md) (migration `039`; app DML grants temporary during transition). Verify-only LOGIN reader: [ADR 003](./adr/003-auth-service-verify-reader.md) (`auxel_auth_svc`, migration `050`). |
| `aac` | `auxel_aac` | Tablet / AAC. Dual-write: [ADR 008](./adr/008-aac-schema-dual-write.md) (migrations `052`–`053`). Service: `aac-service` :4002. |
| `voice` | `auxel_voice` | Voice / TTS |
| `assessment` | `auxel_assessment` | Skill assessment |
| `personalization` | `auxel_personalization` | Adaptive / journey |
| `analytics` | `auxel_analytics` | Outcomes / analytics |
| `crisis` | `auxel_crisis` | Crisis / alerts |
| `mlplatform` | `auxel_mlplatform` | ML offline training scaffold (migrations `036`–`038`; not extracted). See [ADR 001](./adr/001-mlplatform-schema-objects.md), [ML_PLATFORM.md](./ML_PLATFORM.md). |

Each role: `NOLOGIN`; `USAGE` + `CREATE` on its schema only; **no** grants on `public`. App `DATABASE_URL` is unchanged and must not use these roles until an extraction RFC passes GOVERNANCE G5 — **except** the temporary dual-write grants on `auth` authorized by [ADR 002](./adr/002-auth-schema-dual-write.md).

## Hard rules

- No `ALTER TABLE … SET SCHEMA` until RFC.  
- No cross-schema FKs from `public` into reserved schemas.  
- No LOGIN passwords for `auxel_*` in git.  
- Creating objects inside a reserved schema requires RFC + migration.  
- App-role grants onto reserved schemas are banned by privilege-guard **except** ADR-002/003 auth exceptions, ADR-007 `auxel_inf_svc` SELECT on `mlplatform`, and ADR-008 aac dual-write / `auxel_aac_svc` (see [SERVICE_CI.md](./SERVICE_CI.md)).

## Adding a future service

1. Pass GOVERNANCE G5 gates.  
2. Own one schema/role pair.  
3. Call [`.github/workflows/service-ci-template.yml`](../.github/workflows/service-ci-template.yml) (see [SERVICE_CI.md](./SERVICE_CI.md)).  
4. Publish/consume only via versioned contracts ([SERVICE_CONTRACTS.md](./SERVICE_CONTRACTS.md)).  
5. Emit OTEL with distinct `service.name`; declare trace attribute allowlist.
