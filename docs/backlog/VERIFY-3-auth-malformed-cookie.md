# VERIFY-3: a broken cookie gets "not signed in", never a crash page

**Status:** fixed and tested in `auth-service`.

## The problem
Reproduced on 2026-10-10 over real HTTP against `createApp()`:
- **The cause:** `parseCookie` (`auth-service/src/http.ts`) decoded every cookie value. A value with a broken
  percent-escape, such as `other=%E0%A4%A`, threw an error.
- **Why it escaped:** the verify handler read the cookie before its `try`, so the error reached Express's default
  handler.
- **The result:**
  - A request with a good-looking session cookie got 401 JSON, as it should.
  - Add any unrelated broken cookie and the same request got **500 with an HTML page and a stack trace**
    (`URIError: URI malformed`).

Why that matters:
- **False alarms:** a client mistake was reported as a server failure, which trips 5xx alerts.
- **Broken contract:** the service's JSON error format was broken.
- **Leaked internals:** outside production, the stack trace showed how the service is built.
- **Easy attack:** any site that can set a cookie on the shared domain could make every verify call fail.

## What changed
1. **Broken cookies are skipped.** `parseCookie` never throws. It treats a cookie it can't decode as absent and still
   reads the rest. A valid session cookie next to a broken one still works.
2. **Every error answers in JSON.** A final error handler in `createApp` (`jsonErrorHandler`) answers any error that
   escapes a route with 500 JSON: `{ code: "internal_error", message: "Internal Server Error", requestId }`. It never
   sends HTML or a stack trace, in any environment.
3. **Unchanged:**
   - a cookie still wins over a Bearer token;
   - an empty Bearer token is handled as before;
   - request ids are unchanged;
   - an unreadable credential still fails closed with 401.

## How we know it works
**Tests:**
- `auth-service/tests/http.test.ts`: a broken cookie is skipped and the others are kept. It replaces an old test that
  pinned the throwing behaviour.
- `auth-service/tests/app.test.ts`, real HTTP:
  - a broken cookie next to a session cookie still gets 401 JSON, and the session token is looked up;
  - a broken cookie on its own gets 401 JSON;
  - the error handler answers 500 JSON with a request id and no stack.

**Results:**
- Before the fix, 4 new tests failed: 500 instead of 401, the session cookie hidden, the error thrown, and no handler.
- After it, the `auth-service` suite passes (38 tests on 2026-10-27; 1 database test skipped).

**Mutation checks:**
- making `parseCookie` throw again fails 3 tests;
- removing the error handler fails its mounting test.
