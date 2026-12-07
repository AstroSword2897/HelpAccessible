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

## zod 3 to 4.6.7 (R-1, part 4)

GHSA-mrhx-c7xc-m3w5 (high): an array schema records one issue for **every** failing element, with no cap, so a
large array of bad elements exhausts memory.
- **Zod 3 has no fixed version.** The advisory covers everything below 4.6.6.
- **`.max()` doesn't help on zod 3:** it adds a "too big" issue and still parses every element. This was checked in
  the zod 3 source, and in the `zod/v3` copy shipped inside 4.6.7, which is not a fix.
- **Exposure:** the 100kb body limit caps an array at about 50,000 elements. The ~104 MB voice bodies are parsed
  only after sign-in and ownership checks (B-8, PR #304).

**Scope:**
- the app (shared/, server/, client/, scripts/);
- the three services (aac, assessment, auth). They import `shared/*-service/schemas.ts`, so they move to zod 4 in the
  same change; one schema file must not be compiled under two major versions;
- drizzle-zod 0.7 to 0.8 (supports zod 4);
- zod-validation-error 3 to 5 (v3 requires zod 3; no code imports it);
- `zod-to-json-schema`, which doesn't support zod 4. It is replaced in `scripts/generate-contracts.ts` by zod 4's
  built-in `z.toJSONSchema`, and the committed contracts are regenerated and reviewed.

**Rules for the migration:**
- **Behaviour stays the same.** Every request that was accepted is still accepted, and every rejection keeps the
  message a caregiver sees.
  - Zod 4 rewrote its default messages ("Required" became "Invalid input: expected …").
  - So one error map (`shared/zodMessages.ts`) keeps the zod 3 wording for the issue codes the app's forms and routes
    show. Tests pin it.
- **`ZodError.errors` is gone in zod 4.** Read `.issues` (about 100 call sites, a mechanical rename the compiler
  finds).
- **`z.record(value)` needs a key schema:** `z.record(z.string(), value)`.
- **Stricter by default:** `.uuid()` (RFC variant), `z.number()` (no Infinity, safe integers only), `.default()` with
  transforms, `superRefine` context. Each use is checked; any change in what is accepted is listed in the PR.
