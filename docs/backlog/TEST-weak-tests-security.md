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
| `shared/scenarios.test.ts` "always 64 hex characters (SHA-256)" | Same regex, 20 random inputs | Keeps the format loop and adds the known answer |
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
| `shared/scenarios.test.ts` | The same, in the scenario suite |
| `server/security/rateLimitRedis.test.ts` | The fixed window's TTL value, key and single expiry |
| `server/security/hackingAttempts.test.ts` | Case-insensitive lookup returns the right user |

## 4. Evidence

Filled in after the changes: each test red on a mutation, then green.
