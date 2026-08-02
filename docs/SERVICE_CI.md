# Service CI templates

Reusable GitHub Actions for future services and monolith guardrails. Policy: [GOVERNANCE.md](./GOVERNANCE.md).

## Reusable workflow

[`.github/workflows/service-ci-template.yml`](../.github/workflows/service-ci-template.yml) (`workflow_call`).

**Inputs:** `working-directory` (default `.`), `node-version` (default `20`).

**Required package scripts in the service directory:**

| Script | Purpose |
|--------|---------|
| `lint` | Static lint (required — do not skip for new services) |
| `check` | Typecheck (`tsc --noEmit` or equivalent) |
| `test` | Unit tests |

**Steps:** checkout → setup-node → `npm ci` → lint → check → test → migration SQL check (when `migrations/` present under working directory).

### Example caller (future service)

```yaml
jobs:
  service:
    uses: ./.github/workflows/service-ci-template.yml
    with:
      working-directory: services/example
```

## Monolith jobs → invariants ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

| Job (UI name) | Invariant | Ownership note | Fast PR? |
|---------------|-----------|----------------|----------|
| `schema-drift (public vs auth columns)` | Column name/type/nullability parity for the four identity tables (`users`, `sessions`, `therapist_invites`, `therapist_child_links`) | **Dedicated** schema-parity owner (`npm run check:auth-schema-drift`) | yes |
| `privilege-guard (ADR-002 / reserved schemas)` | No `SET SCHEMA`; role creates use `pg_roles` DO-blocks; no unauthorized `GRANT` on reserved schemas (including `ON TABLE` / `ALL TABLES` / `ALL SEQUENCES`) | **Dedicated** privilege owner; negative fixture proves ADR citation is required | yes |
| `migration-validate + grant-smoke (auth dual-write)` | Migrations apply on ephemeral Postgres; app role (owner of `public.users`) can DML `auth.*` + use sequences | **Dedicated** grant-smoke owner (same job — no second Postgres) | yes (~PG) |
| `check-and-test` | Typecheck + unit tests | Owns **dual-write helper contract** (`authDualWrite` fail-closed / flag on-off via unit tests); **not** schema parity or grants | yes |
| `contracts` | Zod↔JSON wire contract drift | Consumer/provider safety | yes |
| `system-test` | Closed-loop system behavior | Deep integration | slower |

### Branch protection (required for merge to `main`)

Require these four checks for merge to `main`:

1. `schema-drift (public vs auth columns)`
2. `privilege-guard (ADR-002 / reserved schemas)`
3. `migration-validate + grant-smoke (auth dual-write)`
4. `check-and-test`

(`contracts` / `system-test` remain as configured today; do not weaken if already required.)

## Privilege-guard patterns (`scripts/ci-privilege-guard.sh`)

Fails the build if migrations contain:

1. `SET SCHEMA` (table moves)  
2. `CREATE ROLE` without a nearby `pg_roles` existence check (must use DO-block pattern)  
3. `GRANT` on reserved schemas to roles other than `auxel_<schema>`, including:
   - `GRANT … ON SCHEMA <reserved>`
   - `GRANT … ON ALL TABLES IN SCHEMA <reserved>`
   - `GRANT … ON ALL SEQUENCES IN SCHEMA <reserved>`
   - `GRANT … ON [TABLE|SEQUENCE] <reserved>.<object>` (e.g. `auth.users`)

**Exception (ADR 002):** Migrations that cite `docs/adr/002-auth-schema-dual-write.md` may grant on schema `auth` (and table/sequence DML) to the dual-write grantee (owner of `public.users`). Other reserved schemas remain strict.

**Negative CI:** `scripts/ci-privilege-guard-negative.sh` runs the guard against [`scripts/fixtures/privilege-guard-bad-grant.sql`](../scripts/fixtures/privilege-guard-bad-grant.sql) (unauthorized `ALL TABLES` + `ON TABLE auth.users`, no ADR citation) and expects rejection.

Exact patterns live in the script; keep GOVERNANCE G2/G4 and this doc in sync when changing them.

## Auth dual-write CI

- **Column drift:** dedicated job runs `npm run check:auth-schema-drift` (public vs `auth` Drizzle column maps).
- **Grant smoke:** owned by `migration-validate + grant-smoke (auth dual-write)` via `scripts/ci-auth-dual-write-grants.sh` after applying migrations.
- **Helper contract:** unit tests under `check-and-test` (`server/storage/db/authDualWrite.test.ts`).

## Migration validate

Uses ephemeral Postgres. First `drizzle-kit push --force` (baseline tables), then lexical apply of `migrations/*.sql`. Then runs `035` twice more to prove role/schema idempotency. Then auth dual-write grant smoke (when `039` is present). This job **is** the grant-smoke required check — do not add a second Postgres service for Phase 1.

## CI decision rules

1. If an invariant is architectural (schema parity, privileges, same-tx dual-write, no cross-schema FKs) → it **must** have a machine check.
2. If a check takes > 5 minutes of wall time on a warm runner → it does **not** belong in the required PR suite (keep deep suites on `main` / nightly).
3. If a job cannot explain in one sentence what invariant it protects → rename it or delete it.
4. Prefer a short deterministic script over a multi-page review checklist.
