# TEST-1: each unit-test file uses its own Redis key prefix (2026-12-25)

## What was wrong

`server/routes/registerAuthRoutes.syntheticBypass.test.ts` ("a signed-in real account cannot escape the limit…")
failed in 3 of 4 full unit runs on 2026-12-25, and passed 3 of 3 times when run alone. Midway through, the
signed-in account's requests started getting 401 instead of 400: its session had disappeared.

The cause is shared state between test files that run at the same time:

- **Storage:** under `NODE_ENV=test`, every test file uses in-memory storage, so user ids start at 1 in every file.
- **Sessions:** with `REDIS_URL` set (the local full run, and GitHub's `ci-deep` workflow), sessions live in
  Redis under `auxel:session:*` and `auxel:user-sessions:<userId>`. Every file uses the same `auxel` prefix.
- **The collision:** a file that revokes all sessions of its user 1 (a password change, a sign-out everywhere, an
  account deletion) also deletes the live session of another file's user 1.

The same prefix is shared by the Redis rate limits and the pipeline cache, so those can collide the same way.

## Intended behaviour

The unit-test setup (`test/setup.ts`, run before every test file) gives each file its own prefix,
`auxel-test-<random>`, unless `REDIS_PREFIX` is already set. That's only in the test process: production and the
app never load `test/setup.ts`. Tests that set `REDIS_PREFIX` themselves (`server/sessionStore.test.ts`) are
unaffected.

## Responsibilities

| Unit | Change |
|---|---|
| `test/redisPrefixValue.ts` (new) | `isolatedRedisPrefix(env)`: the prefix already set, or a new `auxel-test-<12 hex>` |
| `test/redisPrefix.ts` (new) | Sets `REDIS_PREFIX` from it, as a side effect |
| `test/setup.ts` | Imports `./redisPrefix` first, before any module reads `REDIS_PREFIX` |

## Governance

Test setup only. No change to the app, the session store, rate limits or CI workflows.

## Tests

`test/redisPrefix.test.ts`:
- the prefix is set for this file and isn't the shared default;
- two calls give different prefixes, so files running at the same time can't collide;
- a prefix already set is kept.

Evidence: a full unit run, before and after.

Mutation checks (each caught): `setup.ts` not importing it; a set prefix ignored; the same prefix every time.
