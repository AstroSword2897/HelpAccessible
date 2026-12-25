# TEST-1: each unit-test file uses its own Redis key prefix (2026-12-25)

## What was wrong

`server/routes/registerAuthRoutes.syntheticBypass.test.ts` ("a signed-in real account cannot escape the limit…")
failed in 3 of 4 full unit runs on 2026-12-25, and passed 3 of 3 times when run alone. Midway through, the
signed-in account's requests started getting 401 instead of 400: its session had disappeared.

The cause is shared state between test files that run at the same time:

- **Storage:** under `NODE_ENV=test`, every test file uses in-memory storage, so user ids start at 1 in every file.
- **Sessions:** with `REDIS_URL` set, sessions live in Redis under `auxel:session:*` and
  `auxel:user-sessions:<userId>`. Every file uses the same `auxel` prefix. The full unit run against the test
  Postgres and Redis sets `REDIS_URL`. GitHub's unit-test workflow doesn't, so its main check doesn't hit this.
- **The collision:** a file that revokes all sessions of its user 1 (a password change, a sign-out everywhere, an
  account deletion) also deletes the live session of another file's user 1.

The same prefix is shared by the Redis rate limits and the pipeline cache, so those can collide the same way.

## Intended behaviour

The unit-test setup (`test/setup.ts`, run before every test file) gives each file a fresh prefix,
`auxel-test-<12 hex>`. That's only in the unit-test process: production and the app never load `test/setup.ts`.
Neither do the system tests and drills, which keep the prefix their job sets (for example `auxel-ci` in
`ci-deep.yml`).

Some tests use a fake Redis and assert the default `auxel:` keys: the event-stream tests (`consume`, `publish`,
`outboxRelay`, `streamRetention`). Each pins `auxel` for its own duration with `vi.stubEnv` and restores it after.
They never reach the shared Redis, so they can't collide. `server/sessionStore.test.ts` already sets and restores
its own.

## Responsibilities

| Unit | Change |
|---|---|
| `test/redisPrefixValue.ts` (new) | `newRedisPrefix()`: a new `auxel-test-<12 hex>` |
| `test/redisPrefix.ts` (new) | Sets `REDIS_PREFIX` from it, as a side effect |
| `test/setup.ts` | Imports `./redisPrefix` first, before any module reads `REDIS_PREFIX` |
| The four event-stream tests | Pin `auxel` for themselves (fake Redis, default-key assertions) |

## Governance

Test setup only. No change to the app, the session store, rate limits or CI workflows.

## Tests

`test/redisPrefix.test.ts`:
- the prefix is set for this file and isn't the shared default;
- two calls give different prefixes, so files running at the same time can't collide.

Evidence: a full unit run, before and after.

Mutation checks (each caught): `setup.ts` not importing it; the same prefix every time.
