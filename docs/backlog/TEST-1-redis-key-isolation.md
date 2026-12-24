# TEST-1: each test worker gets its own Redis keys

Owner, 2026-12-23: "do not skip tests run all of them and adress all failing tests".

## The failure
- `registerAuthRoutes.syntheticBypass.test.ts` ("a signed-in real account cannot escape the limit") and
  `registerAuthRoutes.changePassword.test.ts` ("a wrong current password … signs nobody out") fail now and then
  in a full unit run with `REDIS_URL` set (the local CI-like run). They pass on their own.
- In the failing run, change-password answered 400, 400 and then 401: the signed-in session vanished halfway.

## Cause (reproduced)
- With `REDIS_URL` set, sessions live in Redis (`server/sessionStore.ts`), under `${REDIS_PREFIX}:session:*` and
  `${REDIS_PREFIX}:user-sessions:<userId>`, with the default prefix `auxel`.
- Every test file uses its own in-memory storage, whose user ids start at 1. Test files run in parallel workers, so
  two files can each have a user 1 at the same time.
- When one file changes a password, `deleteSessionsForUser(1)` deletes `auxel:user-sessions:1` and its sessions,
  including the other file's user 1. That file's next request is 401.
- Reproduction: the four session-deleting auth test files together, 5 runs each. With `REDIS_URL`, 3 of 5 runs
  failed. Without it, 0 of 5.
- Production is not affected: user ids are unique there. GitHub's unit job sets no `REDIS_URL`; `ci-deep`'s system
  tests do.

## Fix
`test/setup.ts` sets `REDIS_PREFIX` to `auxel-test-<pid>-<pool id>` at the start of every test file, so parallel
workers never share Redis keys. `server/sessionStore.ts`, `rateLimitRedis.ts`, `behaviorPipelineCache.ts` and
`mailgun.ts` already read `REDIS_PREFIX`. No production code changes.
- Four tests use a fake Redis and assert the production default key (`auxel:events`, `auxel:lock:stream-retention`): `server/events/outboxRelay.test.ts`, `server/events/streamRetention.test.ts`, `shared/events/consume.test.ts`, `shared/events/publish.test.ts`. They clear the prefix for their own run (`vi.stubEnv("REDIS_PREFIX", "")`), so they still check the default. `server/sessionStore.test.ts` already sets its own.

## Checks
- A test asserts the prefix in a test run is this worker's own, not the production default.
- The reproduction gives 0 of 5 failed runs with `REDIS_URL` after the fix.
- Full unit and system runs, and the TLS drill.
