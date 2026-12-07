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

## Result of the in-range change

- **Before:** 29 advisories (2 critical, 16 high, 10 moderate, 1 low).
- **After:** 11 (0 critical, 4 high, 7 moderate).
- **Fixed:** body-parser, path-to-regexp, proxy-addr, cross-spawn, qs, ws, postcss, lodash, nanoid, @grpc/grpc-js,
  systeminformation, fast-xml-parser, brace-expansion, source-map-js, sucrase, postcss-selector-parser and
  @aws-sdk/xml-builder.
- **Verified:** `tsc` clean, production build OK, 5,929 tests pass.

Still open:
- The majors in the table above.
- Nested copies that npm lists as fixable but can't move, because their parent pins the range: picomatch 2.3.2,
  minimatch 9.0.9, glob 10.5.0, rimraf 5.0.10, gaxios 7.1.3 and gcp-metadata 8.1.4.
  - **Exposure is low.** The glob and minimatch advisories are ReDoS on glob patterns, and no request input reaches a
    glob. gaxios and gcp-metadata are Google auth helpers.
  - **To clear them:** `overrides` in `package.json` or upgrading the parent. That goes with the major PRs, not here.

## Responsibilities

- `package-lock.json`: the only file this change touches, apart from this doc.
- CI (`check-and-test`, the drills): proves nothing else changed.
- The owner schedules the major upgrades above.
