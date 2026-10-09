# TEST-1 (security): replace security tests that can't fail

Part of the 2026-10-08 test upgrade (plan Step 2a). No Jira key; TO CONFIRM with the backlog owner.
Repository baseline: `origin/main` @ `92dfcad`.

## 1. Intended behaviour

Each test below must fail when the behaviour it is named for breaks. Today they pass whatever the
implementation does.

| Test | Today | After |
|---|---|---|
| `auth-service/tests/verifySession.unit.test.ts` "matches SHA-256 hex of the raw token" | `toMatch(/^[0-9a-f]{64}$/)`: any 64-hex digest passes, including a different algorithm | Known answer: `hashToken("abc")` equals the FIPS 180-2 SHA-256 vector `ba7816bf…f20015ad` |
| `server/security/securityProtocols.test.ts` "Security L4: opaque tokens" | Same regex | Same known answer, so the monolith and auth-service are pinned to the same function |
| `server/security/rateLimitRedis.test.ts` "increments and blocks via Redis" | `pexpire` was called | `pexpire` is called **once**, on the first hit, with `<prefix>:rl:auth:1.2.3.4` and the 60 000 ms window |
| `server/security/hackingAttempts.test.ts` "stores and finds only exact normalized email" | `getUserByEmail(...)` is defined | The returned user's email is exactly `safe@example.com`, for both casings |

**Why the known answer matters:** sessions are looked up by `hashToken(cookie)`. If the monolith
and auth-service ever disagree, every session verified through auth-service fails. Only a
known-answer vector on both sides catches a change on either side.

## 2. Governance

- **Review rule 12 (secrets):** `abc` is the public test vector. No real token appears.
- **Definition of done:** every change is shown failing on a mutation of the code under test.

## 3. Responsibilities

Test files only. No production code changes.

| File | Proves |
|---|---|
| `auth-service/tests/verifySession.unit.test.ts` | auth-service `hashToken` is SHA-256 hex |
| `server/security/securityProtocols.test.ts` | Monolith `hashToken` is SHA-256 hex, the same vector |
| `server/security/rateLimitRedis.test.ts` | The fixed window's TTL value, key and single expiry |
| `server/security/hackingAttempts.test.ts` | Case-insensitive lookup returns the right user |

## 4. Evidence

Each new assertion fails on a mutation of the code it covers, and the old assertion passed the
same mutation:

| Mutation | Fails |
|---|---|
| Monolith `hashToken` uses SHA3-256 (`server/security/token.ts`) | `securityProtocols.test.ts` "is SHA-256 hex…" |
| auth-service `hashToken` uses SHA3-256 | `verifySession.unit.test.ts` "matches SHA-256 hex…" |
| `pexpire` on every hit (`count >= 1`) | `rateLimitRedis.test.ts` (called 3 times, expected once) |
| Window doubled | `rateLimitRedis.test.ts` (120 000 vs 60 000) |
| Memory `getUserByEmail` returns the first user | `hackingAttempts.test.ts` |

All four files pass on the real code: 37 tests in the three monolith files, and 7 in auth-service.

**Found while doing this, not changed (TO CONFIRM, test owner):**
- `shared/scenarios.test.ts:495` defines its **own local `hashToken`**, and its "token hashing"
  tests check that copy, not production code.
- A known answer there would prove nothing about the real function, so it isn't added.
- Removing or redirecting the block deletes tests, so that waits for your decision. Production
  hashing is now pinned by the two tests above.
