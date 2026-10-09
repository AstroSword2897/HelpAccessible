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
    other characters, length outside 8–128) with a generated v4 id;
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
