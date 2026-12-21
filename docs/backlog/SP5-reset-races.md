# SP-5: password reset races (audit F-21, F-22)

Status: in progress on `fix/sp5-auth-hardening`. Source: `docs/architecture/V1_PRELIMINARY_AUDIT.md` (F-21, F-22).

## What is wrong

**F-21: the 5-attempt limit on a reset code can be exceeded.** `POST /api/auth/verify-reset-otp` reads the code's
`attempts`, checks it against 5, compares the code, and only then counts a wrong guess
(`server/routes/registerAuthRoutes.ts:366-378`). The counting is atomic, but the check isn't tied to it. Guesses
that arrive together all read the same count and all get compared.
- **Reproduced** with memory storage, a 5 ms read delay and a fresh row per read: 9 parallel wrong guesses were all
  compared, and `attempts` ended at 9.
- **Exposure:** the limit is the main defence of a 6-digit code, because the auth rate limit (10 per 15 minutes) is
  per IP.

**F-22: a reset token can be used twice.** `POST /api/auth/reset-password` reads the token, sets the password, then
deletes the token (`registerAuthRoutes.ts:400-408`). Two requests carrying the same token can both set a password.

## Intended behaviour

1. **An attempt is claimed before the code is compared.** The claim is one atomic step that adds 1 to `attempts`
   only while it is below 5.
   - Claimed: the code is compared.
   - Not claimed: the answer is "Too many incorrect attempts…", with no comparison.
   - So at most 5 comparisons happen per code, however the requests arrive.

   A correct guess also uses an attempt. The code is deleted on success, so nothing else changes. Answers and
   status codes are unchanged.
2. **A reset token is consumed before the password changes.** One atomic step deletes the token, but only if it
   hasn't expired, and returns its user.
   - Returned: the password is set and every session for that user ends, as before.
   - Nothing returned (unknown, expired or already used): 400 "This reset link is invalid or has expired…", as
     before.
   - If setting the password then fails, the token is already gone and the user requests a new link. This fails
     closed: a token is never left usable after a failure.

## Storage responsibilities (`IStorage`)

| Method | Responsibility | Postgres | Memory |
|---|---|---|---|
| `claimPasswordResetOtpAttempt(id, max)` | Atomically take one attempt if fewer than `max` were used; `true` when taken | `UPDATE password_reset_otps SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2 RETURNING id` | Check and increment in one synchronous step |
| `consumePasswordResetToken(tokenHash, now)` | Atomically delete an unexpired token; return `{ userId }` once | `DELETE FROM password_reset_tokens WHERE token_hash = $1 AND expires_at > $2 RETURNING user_id` | Find, check and delete in one synchronous step |

`incrementPasswordResetOtpAttempts` and `getPasswordResetByTokenHash` stay for existing callers. The routes stop using
them.

## Tests (each fails before the change)

- **Storage, memory:**
  - 5 claims succeed and the 6th fails;
  - 9 claims at once give exactly 5 successes;
  - a token is consumed once;
  - an expired token is never consumed.
- **Storage, Postgres** (system lane): the same, with real concurrent statements.
- **Route:**
  - 9 parallel wrong guesses give at most 5 comparisons, run with snapshot reads and a delay so that memory
    behaves like Postgres;
  - 2 parallel resets with one token give exactly one 200.
- **Mutation:** a claim without the `< max` guard, or a consume that doesn't delete, must turn these tests red.
