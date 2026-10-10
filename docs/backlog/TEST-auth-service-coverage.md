# TEST-7 (coverage): auth-service session lookup, readiness and request parsing

Part of the 2026-10-08 test upgrade (plan Step 2b). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour (what the new tests prove)

- **`session/lookup.ts` `createSessionLookup`** (`app.ts:10` uses it; every existing test injects
  its own lookup instead):
  - **Redis chosen, no client:** throws `SessionStoreUnavailableError`.
  - **Redis with a client:** reads that client's session key.
  - **No Redis and no database:** throws `SessionStoreUnavailableError`, failing closed.
- **`routes/health.ts` `readyHandler`** (`/ready`, never requested in any test):
  - Redis configured and reachable: 200; unreachable: 503 `{ redis: false }`;
  - database configured and reachable: 200; unreachable: 503 `{ database: false }`;
  - neither configured: 503 `{ reason: "no_session_store" }`.
- **`http.ts`:**
  - `requestIdMiddleware` keeps a safe incoming `x-request-id` and replaces an unsafe one (CR/LF or
    other characters, length outside 8–128) with a generated UUIDv7 id;
  - `extractSessionToken` prefers the cookie, accepts `Bearer`, and treats an empty Bearer as no
    token.
  - **Pinned as current behaviour, TO CONFIRM:** `parseCookie` throws `URIError` on a malformed
    percent-escape in any cookie.

## 2. Governance

- **Finding (security / robustness, TO CONFIRM; engineering owner):** an attacker-controlled
  malformed cookie makes `parseCookie` throw. Today that becomes a 500 rather than a 401. It still
  denies access, but it logs as a server error.
- **Proposed fix (separate production change):** decode each value in a `try` and treat a value
  that can't be decoded as absent.
- **Not done here:** CI runs auth-service without Postgres (`service-ci-template.yml`), so
  `verifySession.integration.test.ts` is always skipped. Adding a database service to the shared
  template is a workflow change for the CI owner; recorded as a follow-up.

## 3. Responsibilities

| New file | Covers |
|---|---|
| `auth-service/tests/lookup.test.ts` | `createSessionLookup` |
| `auth-service/tests/health.test.ts` | `readyHandler` (the `db` and `redis` modules mocked) |
| `auth-service/tests/http.test.ts` | `requestIdMiddleware`, `extractSessionToken`, `parseCookie` |

## 4. Evidence

- **Real code:** auth-service runs 20 tests passing and 1 skipped (the database integration test,
  which has no database here). 10 of them are new.
- **Mutations:** each fails one new test:
  - `createSessionLookup` returning `null` instead of throwing when no store is configured;
  - `/ready` reporting ready while Redis is down;
  - `requestIdMiddleware` accepting any incoming id.
- **A correction while writing the tests:** request ids are UUIDv7 (time-ordered, version 7). The
  test's format check says so; a first draft wrongly assumed v4.

## Review round (2026-10-10, PR #204)

All five findings are valid and fixed.

| # | Finding | Fix | Evidence |
|---|---|---|---|
| 1 | `lookup.test.ts` depended on `DATABASE_URL` being unset; `db.ts` reads it at import time, so clearing it inside the test is too late | `vi.mock("../src/db", () => ({ isDatabaseConfigured: false, pool: null }))` before importing the lookup | Red: against a migrated throwaway database the "neither store" test failed ("promise resolved null instead of rejecting"). Green: 3/3 with and without that database |
| 2 | The Redis readiness case always left the database unconfigured | New case: both stores configured, Redis down, database healthy → 503 `{ redis: false }` | Mutation: `/ready` falls back to the database when Redis is down → the new case fails |
| 3 | `runRequestId` read only the first header value | Asserts exactly one `setHeader("X-Request-ID", id)` and `requestIdOf(req) === id` | Mutation: drop the `auxelRequestId` assignment → 3 tests fail |
| 4 | No missing-header case and no exact length boundaries | Accepted at 8 and 128 characters; rejected at 7 (plus 129); `undefined` header gets a generated UUIDv7 | Mutation: allowed range 9–127 → the boundary test fails |
| 5 | §1 said generated ids are v4 | Now says UUIDv7, matching the test and §4 | — |

auth-service suite after the fix: 22 passed, 1 skipped (the integration test needs a database).
