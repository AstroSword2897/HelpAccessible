# F-5: server logs go through the structured logger

Status: in progress on `chore/server-logs-through-pino`. Source: `docs/architecture/V1_PRELIMINARY_AUDIT.md` (F-5).

## What is wrong

There are 71 `console.*` calls in server source (not tests). They print plain text to stdout, outside pino:
- **Not collectable.** Log collection can't parse the lines: no level, no service, no timestamp, and multi-line
  stacks.
- **Redaction never runs on them.** `LOG_REDACT_PATHS` (`password`, `token`, `secret`, cookie and authorization
  headers) applies only to pino calls.
- **Personal data reaches logs.**
  - Outside production, `registerAuthRoutes.ts` logs the user's email address when a reset email isn't sent or is
    accepted.
  - A failed SMTP or Resend send logs the provider's error text, which can contain the recipient's address (for
    example `550 … <name@example.com>: Recipient address rejected`).

Query parameters are already removed from database errors at the source (`server/storage/db/queryErrorPrivacy.ts`),
so the error objects themselves are safe to log.

## Intended behaviour

1. **Every server runtime log goes through `logger` (`server/log.ts`).**
   - `console.error` → `logger.error`, `console.warn` → `logger.warn`, `console.log` → `logger.info`.
   - An error is passed as `{ err }`, so the existing serializer records its type, message and stack.
   - The message keeps its `[area]` prefix.
   - Values that were interpolated into the text (a child id, a count) become fields.
2. **No email address in any log line.**
   - The reset-email lines log the user id, never the email.
   - Provider error text passes through `withoutEmailAddresses` (new, in `server/log.ts`), which replaces each address
     with `[email]` before logging.
3. **Startup failures that exit the process** use `logger.fatal`. pino's default stdout destination is synchronous,
   so the line is written before `process.exit(1)`.
4. **Allowed exceptions**, each with its reason, enforced by a guard test:

   | File | Calls allowed | Why |
   |---|---|---|
   | `server/rag/ingest.ts` | all | Operator command-line tool; its output is for the terminal, not the server log |
   | `server/instrumentation.ts` | all | Loads before OpenTelemetry starts; importing pino there would stop pino's log correlation from being instrumented |
   | `server/adaptiveEngine.ts` | 1 | Behind the BLM wall; convert it the next time the file changes under an approved exception |
   | `server/index.ts` | 1 | The final error handler, which PR #325 (B-1) replaces with the pino handler; becomes 0 when #325 merges |

## Guard

`server/serverLogging.guard.test.ts` scans every non-test `.ts` file under `server/`.
- It fails when a `console.log|info|warn|error|debug(` call appears outside the table, or when a listed file goes over
  its count.
- New calls can't creep back in.

## Tests (each fails before the change)

- **The guard:** 71 calls today against an allowance of 3 + the CLI files.
- **`withoutEmailAddresses`:**
  - masks plain and angle-bracketed addresses;
  - masks several addresses in one string;
  - leaves text without addresses unchanged.
- **Reset email logging** (`registerAuthRoutes.resetMailLogNoEmail.test.ts`): an accepted send outside production
  and a failed send in development each log the user id through the logger, and no console or logger call carries
  the address. The production failure case is already covered by `registerAuthRoutes.resetMailLog.test.ts`.
- **Provider error text** (`passwordResetEmail.errorLogNoEmail.test.ts`): an SMTP reply naming the recipient is
  logged with the address replaced by `[email]`.

## Mutation check

| Mutation | Result |
|---|---|
| SMTP error logged without `withoutEmailAddresses` | provider-error test red |
| `email: user.email` put back in the accepted-send line | reset logging test red |
| A stray `console.log` added to `sessionStore.ts` | guard red |
| `withoutEmailAddresses` returns its input unchanged | 4 helper tests and the provider-error test red |
