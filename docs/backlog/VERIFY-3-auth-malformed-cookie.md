# VERIFY-3: a malformed cookie is 401, never a 500 HTML page with a stack trace

_Tier A (authentication). Branch `fix/verify-3-auth-malformed-cookie`, stacked on
`test/auth-service-coverage` (PR #204) @ `ffae394`. #204 pins the old behaviour, which this
change replaces. Plan: ACTIVE PLAN, Step 1, item 3._

## 1. Problem (reproduced 2026-10-10)

`parseCookie` (`auth-service/src/http.ts`) calls `decodeURIComponent` on every cookie value. A
value with a malformed percent-escape (e.g. `other=%E0%A4%A`) throws `URIError`.
`verifySessionHandler` calls `extractSessionToken` **before** its `try`, so the error escapes to
Express 5's default handler.

**Reproduction, real HTTP against `createApp()`:**
- a valid-looking cookie gives **401 JSON**;
- adding any unrelated malformed cookie gives **500 `text/html`** with
  `URIError: URI malformed at decodeURIComponent…` (the stack trace is shown outside
  production).

**Effects:**
- wrong status (a client error reported as a server error, which can trip 5xx alerts);
- the service's JSON error contract (`authError`) is broken;
- outside production, internals leak;
- any site can set an unrelated cookie on the shared domain and turn every verify call into a 500.

## 2. Intended behaviour

1. `parseCookie` never throws. A cookie whose value can't be percent-decoded is **skipped**
   (treated as absent). Every other cookie in the header is still parsed, so a valid session
   cookie next to a garbage one still verifies.
2. **Final JSON error handler in `createApp`:** any error that escapes a route returns
   500 `{ code: "internal_error", message: "Internal Server Error", requestId }` as JSON. Never
   HTML, never a stack trace, in any environment.
3. **Unchanged:** cookie precedence over Bearer; empty-Bearer handling; the request-id contract;
   lookup and fail-closed behaviour.

## 3. Governance

- An authentication service fails closed (401 for an unreadable credential) and doesn't disclose
  internals.
- The old #204 test "throws on a malformed percent-escape (current behaviour, TO CONFIRM)" is
  replaced. This resolves that TO CONFIRM.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `parseCookie` (`auth-service/src/http.ts`) | Parse every well-formed cookie; skip undecodable values |
| `jsonErrorHandler` (`auth-service/src/app.ts`, new export) | Last middleware: 500 JSON `authError` with the request id; no stack, no HTML |
| `createApp` | Mounts `jsonErrorHandler` last |

## 5. Tests

- `auth-service/tests/http.test.ts`: the "throws (TO CONFIRM)" case is replaced by "skips a
  cookie with a malformed percent-escape and keeps the others".
- `auth-service/tests/app.test.ts` (new, real HTTP against `createApp`):
  - a malformed unrelated cookie plus a session cookie → the lookup runs with that token → 401
    JSON;
  - only a malformed cookie → 401 JSON;
  - `jsonErrorHandler` returns 500 JSON with a request id and no stack.

**Mutations:**
- `parseCookie` throws again → the HTTP tests fail;
- the error handler is not mounted or sends the stack → its test fails.

## 6. Evidence (2026-10-10, local)

| Check | Result |
|---|---|
| New tests on `ffae394` | **4 failed:** 500 instead of 401; the session cookie hidden by a malformed one; `URIError` thrown; the error handler missing |
| After the fix | auth-service suite **25 passed, 1 skipped** (the integration test needs a database); a mounting test was added afterwards |
| Mutation: `parseCookie` throws again | 3 tests fail |
| Mutation: the above plus the handler unmounted | the 2 HTTP tests fail |
| Mutation: handler unmounted only | the mounting test fails |
| auth-service typecheck and lint | clean |
