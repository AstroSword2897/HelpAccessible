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

## Fast PR suite ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

Runs on every pull request and on pushes to `main`. Uses `concurrency: cancel-in-progress`.

| Job (UI name) | Invariant | Ownership note | Fast PR? |
|---------------|-----------|----------------|----------|
| `schema-drift (public vs auth columns)` | Column name/type/nullability parity for the four identity tables | **Dedicated** schema-parity owner | yes |
| `privilege-guard (ADR-002 / reserved schemas)` | No unauthorized reserved-schema privileges / SET SCHEMA | **Dedicated** privilege owner; negative fixture; installs `rg` via `taiki-e/install-action` (not `apt-get`, which can time out the 5–10m job) | yes |
| `migration-validate + grant-smoke (auth dual-write)` | Migrations apply; app role can DML auth + sequences | **Dedicated** grant-smoke (same PG job) | yes (~PG) |
| `check-and-test` | Typecheck + unit tests | Owns **dual-write helper contract** (unit); excludes `*.integration.test.ts` | yes |
| `contracts` | Zod↔JSON wire contract drift | Consumer/provider safety | yes |

### Branch protection (required for merge to `main`)

Require these four checks for merge to `main`:

1. `schema-drift (public vs auth columns)`
2. `privilege-guard (ADR-002 / reserved schemas)`
3. `migration-validate + grant-smoke (auth dual-write)`
4. `check-and-test`

(`contracts` may remain required if already configured.)

## Deep suite ([`.github/workflows/ci-deep.yml`](../.github/workflows/ci-deep.yml))

Runs on push to `main`, daily cron (`0 8 * * *` UTC), and `workflow_dispatch`. **Not** required on PRs.

| Job (UI name) | Invariant | Why deep |
|---------------|-----------|----------|
| `system-test (closed-loop)` | Behavior closed-loop against real Postgres | Slow / heavy |
| `auth-dual-write-integration (createUserWithChildAndSession write set)` | Exact write set: `public`+`auth` users/sessions; child public-only; shadow failure rolls back | Needs `039` + `AUTH_SCHEMA_DUAL_WRITE=true` |
| Consistency `--sample` step | `count`/`max(id)` + content-hash sample public vs auth | Soak confidence |

Local: `npm run test:auth-dual-write-integration` (with `DATABASE_URL` + `AUTH_SCHEMA_DUAL_WRITE=true` after `039`).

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

**Exception (ADR 003):** Migrations that cite `docs/adr/003-auth-service-verify-reader.md` may grant **SELECT-only** (plus schema `USAGE` and sequence `SELECT`/`USAGE`) on `auth.users` / `auth.sessions` to role `auxel_auth_svc`. No INSERT/UPDATE/DELETE. No grants on `public`.

**Negative CI:** `scripts/ci-privilege-guard-negative.sh` runs the guard against [`scripts/fixtures/privilege-guard-bad-grant.sql`](../scripts/fixtures/privilege-guard-bad-grant.sql) and expects rejection.

Exact patterns live in the script; keep GOVERNANCE G2/G4 and this doc in sync when changing them.

## Auth dual-write CI

- **Column drift:** fast job `npm run check:auth-schema-drift`.
- **Grant smoke:** fast job via `scripts/ci-auth-dual-write-grants.sh`.
- **Helper contract:** unit tests under `check-and-test`.
- **Write-set / rollback integration:** deep suite (`npm run test:auth-dual-write-integration`).

## Migration validate

Uses ephemeral Postgres. First `drizzle-kit push --force` (baseline tables), then lexical apply of `migrations/*.sql`. Then runs `035` twice more to prove role/schema idempotency. Then auth dual-write grant smoke (when `039` is present). This job **is** the grant-smoke required check — do not add a second Postgres service for the fast suite.

## CI decision rules

1. If an invariant is architectural (schema parity, privileges, same-tx dual-write, no cross-schema FKs) → it **must** have a machine check.
2. If a check takes > 5 minutes of wall time on a warm runner → it does **not** belong in the required PR suite (deep suite on `main` / nightly).
3. If a job cannot explain in one sentence what invariant it protects → rename it or delete it.
4. Prefer a short deterministic script over a multi-page review checklist.
