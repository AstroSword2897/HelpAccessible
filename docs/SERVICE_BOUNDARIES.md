# Service boundaries (reservations only)

Empty PostgreSQL schemas and `NOLOGIN` roles reserve future ownership **without moving tables**. Monolith remains the system of record. Policy: [GOVERNANCE.md](./GOVERNANCE.md).

## Schemas and roles

Created by [`migrations/035_service_schemas_and_roles.sql`](../migrations/035_service_schemas_and_roles.sql) (superuser apply):

| Schema | Role | Intent |
|--------|------|--------|
| `auth` | `auxel_auth` | Identity / sessions |
| `aac` | `auxel_aac` | Tablet / AAC |
| `voice` | `auxel_voice` | Voice / TTS |
| `assessment` | `auxel_assessment` | Skill assessment |
| `personalization` | `auxel_personalization` | Adaptive / journey |
| `analytics` | `auxel_analytics` | Outcomes / analytics |
| `crisis` | `auxel_crisis` | Crisis / alerts |
| `mlplatform` | `auxel_mlplatform` | ML offline training scaffold (migrations `036`–`038`; not extracted). See [ADR 001](./adr/001-mlplatform-schema-objects.md), [ML_PLATFORM.md](./ML_PLATFORM.md). |

Each role: `NOLOGIN`; `USAGE` + `CREATE` on its schema only; **no** grants on `public`. App `DATABASE_URL` is unchanged and must not use these roles until an extraction RFC passes GOVERNANCE G5.

## Hard rules

- No `ALTER TABLE … SET SCHEMA` until RFC.  
- No cross-schema FKs from `public` into reserved schemas.  
- No LOGIN passwords for `auxel_*` in git.  
- Creating objects inside a reserved schema requires RFC + migration.

## Adding a future service

1. Pass GOVERNANCE G5 gates.  
2. Own one schema/role pair.  
3. Call [`.github/workflows/service-ci-template.yml`](../.github/workflows/service-ci-template.yml) (see [SERVICE_CI.md](./SERVICE_CI.md)).  
4. Publish/consume only via versioned contracts ([SERVICE_CONTRACTS.md](./SERVICE_CONTRACTS.md)).  
5. Emit OTEL with distinct `service.name`; declare trace attribute allowlist.
