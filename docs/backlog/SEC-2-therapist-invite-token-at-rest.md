# SEC-2 Therapist invite tokens are not stored; the synthetic link is locked to synthetic accounts

Tier A (authorization, child data). Raised by the owner on 2026-10-21 ("this needs to be more secure on therapist
invite: I should not just give anyone an invite").

## What was wrong
- **Every invite stored its bearer token in clear** (`therapist_invites.token`, and the auth-schema copy written by
  the dual write). Acceptance only compares `sha256(token)` with `token_hash`, so the clear copy had no use. Anyone who
  could read the table (a backup, an export, a SQL read) could accept a pending invite and become the child's therapist;
  for an invitee with no account, accepting creates the account, so no sign-in was needed.
- **The synthetic link (`server/synthetics/therapistLink.ts`) trusted the pool rows**: it checked roles but not that
  both accounts are synthetic addresses, and it created an invite whose stored token matched its hash.

## Intended behaviour
- `IStorage.createTherapistInvite` takes the token **hash** only. The `token` column (NOT NULL, UNIQUE) holds
  `hash-only:<token_hash>`, which is not a credential: accepting it hashes it and finds nothing.
- The raw token exists only in memory, in the emailed link, as before.
- The synthetic link refuses unless the therapist and the caregiver are both pool accounts **and** synthetic addresses
  (`@synthetic.auxel.test`), with the expected roles. It creates no redeemable token: the row is accepted at once and its
  hash belongs to a token that is thrown away.
- Unchanged: who may invite (the child's caregiver), the synthetic refusal on the invite route, expiry (1–30 days),
  rate limiting, and the accept rules (signed-in therapist for an existing account).

## Decisions for the owner (TO CONFIRM)
1. **Existing rows** still hold clear tokens. Pending invites expire within 30 days, after which their tokens are
   useless. A one-off migration can overwrite them now (`UPDATE therapist_invites SET token = 'hash-only:' ||
   token_hash WHERE token NOT LIKE 'hash-only:%'`, and the same on `auth.therapist_invites`). This changes historical
   data, so it is **not** applied without your approval (V1_REMAINING_WORK §5).
2. **Who may be invited** is unchanged: any address the caregiver types. Options, if you want them: a cap on pending
   invites per child; refusing the caregiver's own address; requiring the invitee to verify their email before the link
   is active. None is built.

## Responsibilities
| File | Owns |
|---|---|
| `server/therapistAuth.ts` | Token generation and the non-secret column value |
| `server/storage/types.ts`, `server/phase4StorageCore.ts`, `server/storage/memory/behavior.ts` | Never persisting the token |
| `server/registerPhase4Routes.ts` | Sends the token only in the email |
| `server/synthetics/therapistLink.ts` | Synthetic-only link, nothing redeemable |
| `server/registerPhase4Routes.inviteTokenAtRest.test.ts` | The stored row holds no token; the emailed token works; the stored value does not |
