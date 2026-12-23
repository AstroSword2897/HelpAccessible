# B-1: a broken cookie gets a 400, and expected errors are not logged as server failures

**Status:** intended behaviour, written before the code.

## The problems
Found on 2026-12-12 in the local integration run (main + open PRs, three server modes).

1. **A broken cookie returned 500 on every request (B-1).**
   - `parseCookie` (`server/routes/httpContext.ts`) ran `decodeURIComponent` on every cookie value.
   - A value with a broken percent-escape, such as `other=%E0%A4%A`, threw `URIError: URI malformed`.
   - It threw inside `sessionMiddleware`, which is mounted on every request (`server/routes.ts`). So one bad cookie
     of any name returned 500 on every page and API call, until the cookie expired.
   - Seen live: 3 × `GET /api/auth/me` 500 in production mode.
2. **Every error was printed raw, outside the JSON logger.**
   - The final error handler (`server/index.ts`) called `console.error("Internal Server Error:", err)` for every
     error, whatever its status.
   - That printed multi-line stack traces to stdout. Log collection can't parse them, and they carry no request id.
   - A route that answered with an intended 4xx was logged as "Internal Server Error" with a stack. Seen live:
     `GET /api/child-profile` → 404 "No child profile found", logged 4 times as an internal error.
   - `console.error` also prints an error's own fields. A body-parser error carries the raw request body, so a
     malformed JSON login printed the password to stdout.

## Intended behaviour
**Cookies:**
- The server decodes only the cookie it reads (`auxel_session`). It never decodes the others.
- **An unrelated broken cookie is ignored.** The request goes on as if that cookie were absent. This is the rule
  `auth-service` already follows (VERIFY-3).
- **A broken `auxel_session` cookie gets 400** with `{ "message": "Malformed cookie" }`.
  - The response also clears `auxel_session` (`Set-Cookie` with an expired date, `Path=/`), so the next request
    starts signed out instead of failing again for 30 days. This also means sign-out still works.
  - The body never echoes the cookie's name, value or the decoder's error.
- **Unchanged:**
  - a missing or empty session cookie is "not signed in" (401 on protected routes);
  - a good session cookie signs the request in, even next to a broken cookie;
  - when a name appears twice, the last value wins, as before;
  - a value is everything after the first `=`. Session tokens are hex, so real tokens parse exactly as before.

**Error handler:**
- **Status:** an error's `status` (or `statusCode`) is used when it is an integer from 400 to 599. Anything else
  is 500.
- **Response body (unchanged):** 4xx answers `{ message: err.message }`; 5xx answers
  `{ message: "Internal Server Error" }`, never the internal message.
- **Logging goes through the structured logger (pino), never `console.error`:**
  - **4xx is logged at `info`**, with `event_type: "http_handled_error"`, `method`, `path` (no query string),
    `status_code`, the error's type name, and body-parser's `type` code when present. No stack, no message, no
    request body: a 4xx is an expected answer, and its message can carry user input.
  - **5xx is logged at `error`**, with `event_type: "http_unhandled_error"`, `method`, `path`, `status_code` and the
    error's type, message and stack (the existing `err` serializer). Real failures stay fully visible.
- **Unchanged:** if the response has already started, the handler logs and hands the error to Express, as before.

## Governance
- **Not weakened:**
  - authentication, authorization and the child-mode gate;
  - rate limits;
  - cookie flags (`HttpOnly`, `Secure`, `SameSite=Lax`);
  - production mail, TLS and sign-off policies.
- **Cookie values stay out of logs.** Cookie values are never logged. The logger's redaction of `cookie` and
  `authorization` headers is unchanged.
- **5xx stays loud:** an unexpected error is still logged at `error`, with its stack.

## Responsibilities
- **`readCookie(header, name)`** (`server/routes/httpContext.ts`). Replaces `parseCookie`.
  - Returns the decoded value of one cookie, or `undefined` when it is absent.
  - Throws `MalformedCookieError` only when *that* cookie's value can't be decoded.
- **`MalformedCookieError`** (`server/routes/httpContext.ts`). An `Error` with `status: 400`, `expose: true`, the
  fixed message "Malformed cookie", and the cookie's name (for clearing it; never logged).
- **`sessionMiddleware`.** Reads `auxel_session` once for whichever auth path is active. On `MalformedCookieError`
  it clears that cookie and passes the error on. It doesn't answer the request itself.
- **`createApiErrorHandler(logger)`** (`server/http/apiErrorHandler.ts`). The final Express error handler, moved out
  of `server/index.ts` so tests can mount the real thing. It owns status choice, the client body and the log line.
- **`httpErrorStatus(err)`** (same file). The status rule above.

## How we'll know it works
- `server/routes/httpContext.readCookie.test.ts`: absent, empty, valid, percent-encoded, `=` in the value,
  duplicate names, and a broken target vs a broken neighbour.
- `server/routes/httpContext.malformedCookie.test.ts`: real HTTP against the real auth routes and error handler.
  - broken session cookie → 400 and the cookie cleared;
  - broken neighbour → still signed in;
  - no cookie → 401;
  - sign-in still works after a 400;
  - nothing raw printed.
- `server/http/apiErrorHandler.test.ts`: 404 logged at info with no stack; a thrown `Error` → 500, logged at error
  with its stack and no internal message in the body; a bad JSON body never reaches the log; invalid status → 500;
  `console.error` never called.
- `server/routes/registerChildProfileRoutes.missingProfile.test.ts`: no child → 404 "No child profile found", logged
  at info, not as an internal error. With a child → 200, unchanged.
- `server/index.errorHandlerWiring.test.ts`: `server/index.ts` mounts `createApiErrorHandler(logger)` and has no
  `console.error("Internal Server Error"`.
- Each new test fails on the old code. A mutation check on each fix confirms the tests catch it.
