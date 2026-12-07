# Production dependency audit: 2026-12-06

Sweep finding R-1 (`docs/security/VULNERABILITY_SWEEP_2026-12-05.md`). `npm audit --omit=dev` on `main` (`37029bf`)
reported 29 advisories: 2 critical, 16 high, 10 moderate, 1 low.

## Intended behaviour

- **Fixes within the declared ranges** are applied in one lockfile change (`npm audit fix --omit=dev`, no `--force`).
  `package.json` ranges don't change, so no API changes are expected. The full test suite, the type check and the
  production build must pass unchanged.
- **Major upgrades** each go in their own PR, so each can be tested and rolled back alone:

| Package | From | Fixed in | Advisory class | Exposure | Plan |
|---|---|---|---|---|---|
| nodemailer | 8.0.3 | 10.6.4 | SMTP command and header injection; recipient injection; DoS | Password-reset, crisis and invite mail | Next PR |
| drizzle-orm | 0.39.3 | 0.45.4 | SQL injection via identifier escaping | Not reachable: only constant identifiers (`sql.identifier`) | Own PR; schema and query API changes to review |
| zod, zod-validation-error | 3.x | 4.6.7 / 5.0.0 | Owner to review the advisory text | Every request schema (`shared/routes.ts`) | Own PR; a large migration (v3 to v4 API) |
| @opentelemetry/auto-instrumentations-node | 0.63–0.79 | 0.81.2 | Moderate (instrumentation-http) | Tracing only | Own PR |

- **Not covered here:** Python dependencies (`pip-audit` was not run) and dev-only dependencies.

## Responsibilities

- `package-lock.json`: the only file this change touches, apart from this doc.
- CI (`check-and-test`, the drills): proves nothing else changed.
- The owner schedules the major upgrades above.
