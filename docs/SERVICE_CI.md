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

## Monolith jobs ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

| Job | Purpose |
|-----|---------|
| `check-and-test` | `npm run check` + `npm test` |
| `contracts` | `npm run contracts:check` |
| `migration-validate` | Apply `migrations/*.sql` on Postgres 15; re-apply `035` twice |
| `privilege-guard` | `scripts/ci-privilege-guard.sh` — policy via `rg`, no DB |

## Privilege-guard patterns (`scripts/ci-privilege-guard.sh`)

Fails the build if migrations contain:

1. `SET SCHEMA` (table moves)  
2. `CREATE ROLE` without a nearby `pg_roles` existence check (must use DO-block pattern)  
3. `GRANT` … on reserved schemas (`auth|aac|voice|…`) to roles other than `auxel_<schema>`  

**Exception (ADR 002):** Migrations that cite `docs/adr/002-auth-schema-dual-write.md` may `GRANT` on schema `auth` (and table/sequence DML) to the dual-write grantee (owner of `public.users`). Other reserved schemas remain strict.

Exact patterns live in the script; keep GOVERNANCE G2/G4 and this doc in sync when changing them.

## Auth dual-write CI extras

- **Column drift:** `npm run check:auth-schema-drift` compares public vs `auth` Drizzle column maps for the four identity tables.
- **Grant smoke:** `migration-validate` runs `scripts/ci-auth-dual-write-grants.sh` after applying migrations to assert the app role can DML `auth` tables and use sequences.

## Migration validate

Uses ephemeral Postgres. First `drizzle-kit push --force` (baseline tables), then lexical apply of `migrations/*.sql`. Then runs `035` twice more to prove role/schema idempotency. Then auth dual-write grant smoke (when `039` is present).
