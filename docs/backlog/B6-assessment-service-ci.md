# B6 (part 2): assessment-service CI workflow

**Status:** Ticket doc (2026-10-17). Tier B (CI only; no runtime, schema or child-data change).
**Plan:** Block B task 6, "Auth-service Dockerfile; assessment-service CI workflow". Part 1 (auth-service) is
`docs/backlog/B6-auth-service-image.md`.

## 1. Problem

Every other Node service (aac, auth, inference) has its own workflow that calls
`.github/workflows/service-ci-template.yml` (install, lint, typecheck, unit tests) on changes to the service or
the shared code it compiles. assessment-service has none:

- `ci.yml` runs only `npm test` in `assessment-service/` (inside `check-and-test`), so its **lint and typecheck
  never run in CI**;
- nothing runs when only the shared code it compiles changes (`shared/assessment/**`, `shared/assessmentSchema.ts`,
  `shared/events/**`, `shared/service-auth/**`), even though those files are in its `tsconfig.json`;
- the image job (`assessment-image` in `ci.yml`) builds and starts the image, but does not typecheck.

## 2. Intended behaviour

- `.github/workflows/assessment-service-ci.yml` runs the service template for `assessment-service` on pull
  requests and pushes to `main` that touch the service, the shared paths in its `tsconfig.json`, or the workflow.
- The template's steps pass from a clean checkout where only `assessment-service/node_modules` is installed
  (as on GitHub). Files under `../shared` resolve `zod` and `vitest` from the service's own install, as in
  aac-service and auth-service.
- `ci.yml` keeps its assessment-service unit step and image job; this workflow adds lint and typecheck and the
  shared-path trigger, and replaces nothing.

## 3. Responsibilities

| Unit | Responsibility |
|---|---|
| `.github/workflows/assessment-service-ci.yml` | Trigger paths; calls the template for `assessment-service` |
| `assessment-service/tsconfig.json` | Resolves bare imports in `../shared` from the service's install |

## 4. Tests (red first)

1. Run the template's steps locally in a clean worktree with only `assessment-service/node_modules` installed:
   expected to fail on `dev` (bare imports in `../shared` do not resolve), and pass after §2.
2. The local runner selects the new workflow for a change under `shared/assessment/` and not for an unrelated
   change.

## 5. Evidence (2026-10-17)

| Check | Before (`dev`, clean checkout, only `assessment-service/node_modules`) | After |
|---|---|---|
| `npm run lint` / `npm run check` | fail: TS2307 `zod` (and, once mapped, `drizzle-orm/pg-core`, `drizzle-zod`, `ioredis`) | 0 errors |
| `npm test` | 8 pass | 8 pass |
| Workflow trigger (local runner's path filter) | n/a | runs for `shared/assessment/**`, `shared/service-auth/**`, `assessment-service/**`; not for `client/**` or unrelated server files |
| Local run of `assessment-service-ci` on `feat/block-b-deploy` | n/a | install, lint, typecheck, tests pass; migration SQL check skipped (no `migrations/`) |

**Changes beyond §2:**
- `shared/events/**` is dropped from the `tsconfig` include list. The service never imports it, and it pulled in `ioredis` and `shared/adaptive`.
- `drizzle-orm` and `drizzle-zod` are dev dependencies (types only; the image installs with `--omit=dev`).
