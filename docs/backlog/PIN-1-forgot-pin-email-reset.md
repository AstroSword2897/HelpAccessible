# PIN-1: "Forgot your PIN?" after three wrong tries, reset by an emailed code

Status: built on `feat/pin-forgot-email-reset` (from `origin/main` 513ba8b9), local checks (L1) pass; not pushed. Owner
request, 2026-12-21.

## 1. Problem

The caregiver PIN guards leaving the child tablet, leaving Child Mode, and granting extra screen time. While Child
Mode is on, every caregiver screen is behind that PIN (`ProtectedRoute` → `ChildModeLockedScreen`), and the server
refuses every caregiver-only API (`server/security/childModeGate.ts`). The only way to change the PIN
(`PUT /api/parental-controls/pin`) is on a caregiver screen. So a caregiver who forgets the PIN while Child Mode is on
has no way back in. Signing out is blocked on purpose too, so that a child can't use it to leave Child Mode.

## 2. What the owner asked for, and the one change

The owner asked: after three wrong tries, show a "forgot" button that emails the caregiver their PIN.

**The PIN itself can't be emailed.** It is stored only as a one-way scrypt hash (`hashPassword`, the same as account
passwords), so the app can't read it back. Storing it in a form that can be reversed would weaken a security control
(§21H), so this ticket does the same job a safer way. The email carries a **one-time code**, and the caregiver uses
that code to choose a **new PIN**. Being emailed something after three wrong tries, and getting back in, is unchanged
from the request.

## 3. Intended behaviour

1. **When the button appears.**
   - After the **third** wrong PIN entry (`PARENTAL_PIN_FORGOT_AFTER_FAILURES = 3`), every PIN prompt shows a
     **"Forgot your PIN?"** button below the keypad. "Every PIN prompt" means the tablet exit, the Child Mode locked
     screen and the screen-time grant.
   - It also shows while the PIN is locked out (5 wrong tries, 5 minutes). That is the moment a caregiver most needs
     it.
   - Before three wrong tries it does not appear.
2. **Asking for a code.** Pressing it calls `POST /api/parental-controls/pin/forgot`. The server:
   - requires a signed-in session and a PIN that is set;
   - **checks the threshold itself.** It refuses with 403 `forgot_pin_not_available` unless the stored
     `failed_attempts` is at least 3 or the PIN is locked out. The button is never the only gate;
   - limits sends to 3 per 10 minutes per account, using the same limiter as password reset under its own key;
   - creates a 6-digit code and stores only its SHA-256 hash, with an expiry of **2 minutes** (the same lifetime as
     the password-reset code; owner decision 2026-12-21) and an attempt counter at 0. A new request replaces any
     earlier code;
   - emails the code to the **account's own email address**. The address is never one taken from the request. The
     email gives no child name and no PIN;
   - records the send in `email_deliveries` with purpose `parental_pin_reset`;
   - answers `{ ok: true, sentTo: "b…@gmail.com", expiresInMinutes: 2 }`. The address is masked and the code is never
     in the response.
   - If the mail fails, the code is cleared and the answer is 502 with a plain message. If no mail transport is
     configured, the answer is 503.
3. **Using the code.** The prompt switches to a short form with three fields: the code, the new PIN, and the new PIN
   again. The two PIN fields must match, and they are checked in the browser before sending. Submitting calls
   `POST /api/parental-controls/pin/reset` with `{ code, pin }`. The server:
   - refuses an expired or missing code (400 `reset_code_expired`);
   - refuses once 5 wrong codes have been tried (400 `reset_code_attempts_exhausted`). The caregiver then asks for a
     new code;
   - on a wrong code, adds one to the code's attempt count and answers 401 with `remainingAttempts`;
   - on the right code, in **one atomic update** that only succeeds while that same code hash is still stored and
     unexpired:
     - stores the new PIN hash;
     - clears the code;
     - resets `failed_attempts` and the lockout.

     So a code works once.
   - answers `{ pinIsSet: true, pinLockEnabled }`.
4. **After the reset**, the prompt carries on with the new PIN, as if it had just been typed correctly (`onVerified`
   with the new PIN). So the caregiver leaves Child Mode, or grants the extra time, in the same step.
5. **Setting a PIN the normal way** (`PUT /api/parental-controls/pin`) also clears any outstanding code.

## 4. Rules this keeps (governance)

- **Child Mode stays closed.** Only `POST …/pin/forgot` and `POST …/pin/reset` are added to the Child Mode
  allowlist. `PUT …/pin` stays refused during Child Mode, so the only way to change the PIN from a locked screen is
  with a code from the caregiver's email.
- **A child pressing the button gains nothing.** The code goes to the caregiver's inbox, not to the screen.
- **No secret leaves the server.** The PIN and the code are stored only as hashes. The code is never logged, and is
  not in any response or in `email_deliveries`. Recipients in logs are masked, as before.
- **Bounded.**
  - Sends are limited.
  - Each code allows 5 tries and lasts 2 minutes.
  - Both new routes are rate-limited per user.
  - The 3-failure threshold is enforced on the server.
- **Isolation.** A code belongs to the caregiver row it was made for. Another account can't use it, because each
  account only ever reads its own row (`req.sessionUser.id`).
- **No functionality removed.** The existing lockout (5 tries, 5 minutes) and rate limits are unchanged.
- **Account deletion.** `parental_controls` rows already cascade on user delete. The new columns go with them.

## 5. Responsibilities

| Piece | Responsibility |
|---|---|
| `shared/parentalControls.ts` | `PARENTAL_PIN_FORGOT_AFTER_FAILURES`, the code's lifetime and attempt limit, and `isForgotPinAvailable(failedAttempts, lockedUntil, now)`, which the server uses |
| `shared/routes.ts` | Contracts for `forgotPin` and `resetPinWithCode` |
| `shared/schema.ts` + `migrations/092_parental_pin_reset_code.sql` (+ `_down`) | Three columns on `parental_controls`: `pin_reset_code_hash`, `pin_reset_expires_at`, `pin_reset_attempts`. Checks: the attempts stay between 0 and 20, and the hash and expiry are both set or both empty |
| `server/storage` (types, db, memory) | `setParentalPinResetCode`, `incrementParentalPinResetAttempts`, `clearParentalPinResetCode`, and `resetParentalPinWithCode`, the atomic single-use swap. `setParentalPin` also clears the code |
| `server/parentalPinResetEmail.ts` | Builds the email (HTML and text) and sends it through `sendTransactionalEmail` (Mailgun, then SMTP, then Resend) |
| `server/routes/registerParentalControlsRoutes.ts` | The two routes and their checks (§3) |
| `server/security/rateLimit.ts` | `parentalPinResetRateLimit`, a per-user limiter with its own key |
| `server/security/childModeGate.ts` | Allowlists the two new routes |
| `client/src/hooks/use-pin-entry.ts` | Counts wrong tries from `remainingAttempts` and exposes `forgotPinAvailable` |
| `client/src/hooks/use-parental-controls.ts` | `useRequestPinResetCode`, `useResetPinWithCode` |
| `client/src/pages/child/tablet/ForgotPinPanel.tsx` | The request-code and new-PIN form, with labels, an `aria-live` status, and numeric input |
| `PinExitModal.tsx`, `ScreenTimeLockedScreen.tsx` | Show the button when `forgotPinAvailable`, and finish with the new PIN |

## 6. Tests (written first; each asserts which check refused and what came back)

**Server (routes, memory storage):**
- The button is not available below 3 failures (403 `forgot_pin_not_available`), and is available at 3 failures and
  while locked out.
- The email goes to the account address. The response has no code. A delivery row is recorded with purpose
  `parental_pin_reset`.
- No session gives 401. No PIN gives 400. Sends over the limit give 429.
- The right code sets the new PIN: the old PIN gives 401, the new one gives 200, and the lockout is cleared.
- A wrong code gives 401 with `remainingAttempts`. After 5 wrong codes, even the right one is refused.
- An expired code is refused. A code can't be used twice.
- `PUT …/pin` makes an outstanding code invalid.
- Another caregiver can't use the code.
- If the mail fails, the answer is 502 and the code is cleared.

**Child Mode gate:** `forgot` and `reset` are allowed during Child Mode. `PUT …/pin` is still refused.

**Client:**
- No button after 2 wrong tries. The button appears after the 3rd.
- The full flow calls `onVerified` with the new PIN.
- New PINs that don't match are refused without a network call.

**System (Postgres 55432):** migration 092 applies, re-runs and rolls back. The DB storage swap is single-use.

**Mutation checks:**
- threshold 3 → 0;
- drop the server threshold check;
- drop the single-use condition;
- drop the attempt limit;
- drop the expiry check;
- allowlist `PUT …/pin`.

## 7. Results (L1, local, 2026-12-21)

- **New tests.**
  - 19 route tests, 2 allowlist tests and 5 client tests, all failing before the code and passing after.
  - 5 Postgres tests on a fresh database on the test Postgres (port 55432), whose schema came from `main` with a
    `drizzle-kit push` and then every migration.
- **Migration 092.**
  - It adds the three columns and both checks.
  - Re-running every migration leaves the schema unchanged (the same `pg_dump` check CI runs).
  - The `_down` file removes the columns and checks, and can itself be re-run.
  - Applying 092 again after the rollback gives a schema identical to the first pass.
- **Mutation checks.** 17 of 17 killed (`~/HelpAccessible-local-ci/pin1/mutate.sh`, outside the repo). They cover:
  - the threshold (3 → 0, `>=` → `>`), and dropping the server's threshold check;
  - the code appearing in the response, or the address being taken from the request;
  - a failed send leaving the code in place;
  - dropping the attempt limit, or not counting wrong codes;
  - the swap not being single-use, in memory and in Postgres;
  - a normal PIN change leaving the code in place;
  - allowlisting `PUT …/pin`;
  - the client not checking that the two PINs match, or not counting wrong tries;
  - the Postgres swap ignoring the expiry, the attempt limit or the code hash.

  Removing the route's own expiry check alone is not tested on its own. The storage swap refuses an expired code as a
  second check, and removing that check in Postgres is killed.
- **Standard checks.**
  - Full `vitest run`: 490 files and 6,258 tests passed, 16 skipped, 0 failed.
  - `tsc --noEmit`, `lint:changed`, `check:banned-copy` and `check:migration-numbers` (next free number is 093) pass.
  - `release:manifest --expect` passes in the production environment, and `npm run build` passes.
- **Not yet done.** Hosted CI (blocked on billing), and a real email through Mailgun. Mailgun has only a sandbox
  domain, so on :3000 codes go to the local mail catcher (see `reset-email` notes).

## 8. End-to-end in a running app (isolated, 2026-12-21)
**Setup.** An isolated app on :3105, built from this branch, with:
- a throwaway database on the test Postgres (55432) and the test Redis (56379);
- an SMTP sink, and `env -i`, so no app `.env` was read.

It was driven in Chrome as a caregiver. The database was checked after each step, then dropped.

| Case | What happened |
|---|---|
| Wrong PINs on the tablet | "Incorrect PIN. 4 / 3 / 2 attempts left." "Forgot your PIN?" is hidden after the first and second wrong PIN, and shown after the third |
| Send the code | Email "Your AuXel caregiver PIN reset code". The screen shows the masked address and "expires in 2 minutes". Only the code's hash is stored |
| Wrong code | "That code is not right. 4 tries left." The stored wrong-try count is 1 |
| Right code | The tablet is left with the new PIN. The old PIN is refused (401) and the new one accepted (200) |
| Same code again | 400 `reset_code_expired` (single use) |
| Five wrong codes, then the right one | 401 with 4, 3, 2, 1, 0 tries left, then 400 `reset_code_attempts_exhausted`. The PIN is unchanged |
| Normal PIN change after a code was sent | The change succeeds, and the code is then refused (400 `reset_code_expired`) |
| 4th send within 10 minutes | 429 "Too many codes requested. Try again in about 8 minute(s)." |
| Code used after 2 minutes | 400 `reset_code_expired`. The old PIN still works, and the PIN was not changed |
| Plain text | No code or PIN appears in `parental_controls` or in any email |

**Wrong-PIN limit.** The existing 5-wrong-PINs-a-minute limit also applies here. A 6th wrong PIN within a minute is
refused (429) and isn't counted towards the three tries, so "Forgot your PIN?" waits until the count really reaches
three.

**Synthetic journey `caregiver.forgot_pin`** (`test/synthetics/catalog/forgot_pin.yaml`, disposable accounts only):
- It covers three wrong PINs on the tablet, then "Forgot your PIN?", the emailed code, a new PIN, leaving the tablet,
  the old PIN refused and the new PIN accepted.
- It passed on an isolated synthetics run, together with `caregiver.reset_password` as a control.
- Against a broken reset that kept the old PIN, it failed.

**Redis rate-limit system test.** `test/system/pin-rate-limit.system.test.ts` passes on real Redis.

## 9. Owner's real use on the local copy, and the fix (2026-12-22)

### What happened
The owner reported "the code sent to me does not work". The server log of that attempt shows:
- 3 wrong PINs, then "Forgot your PIN?" (code A sent);
- 2 minutes later a second send (code B), which **replaces** code A (rule 2: a new request replaces any earlier
  code). The second send comes from tapping "Send a new code", or from going **Back** and tapping "Forgot your
  PIN?" again: opening the panel always sends;
- two more tries on the **PIN pad**, not the code form. The second one locked the PIN for 5 minutes;
- **no** request to `/pin/reset` at all.

So the code never reached the code form. It was typed where the PIN goes, and the PIN pad checks it as a PIN.

### Reproduced on an isolated copy of the same code (:3106, own database and mail sink)
- The full flow works: 3 wrong PINs → Forgot → code → new PIN → "Exit to Home / +15 more minutes". The old PIN is
  refused and the new one accepted.
- It also works while the PIN is locked out.
- **Trap 1:** code A, then Back, then Forgot again. That sends code B, and code A is then refused with "That code is
  not right", which doesn't say a newer email replaced it.
- **Trap 2:** after Back, the PIN pad offers only "Forgot your PIN?". There is no way back to the code form without
  sending a new code, which voids the one in hand. Typing the code on the PIN pad uses up PIN tries.

### Intended behaviour (adds to §3)
1. **One code at a time, sent on purpose.**
   - Opening the panel sends a code only when no earlier code is still within its lifetime.
   - Otherwise the panel shows the form at once, says which address the code went to and when it stops working, and
     sends nothing.
   - The panel remembers the code for that browser tab only: its masked address and expiry, never the code.
2. **The PIN pad points back to the form.** While a code is still live, the button under the keypad reads **"Enter
   the code from your email"** instead of "Forgot your PIN?". It opens the form without sending. Once the code has
   run out, it reads "Forgot your PIN?" again.
3. **"Send a new code" says what it did.** After a resend the panel says "A new code is on its way. Use the newest
   email — earlier codes no longer work."
4. **A wrong code says which email to use.** "That code is not right. Use the code from the newest email. N tries
   left."
5. **Run-out is shown.** When the code's lifetime ends while the form is open, the panel says "This code has run out.
   Tap Send a new code." The server's check stays the real gate; the screen only explains it.

Nothing on the server changes. Rules kept: the 2-minute lifetime, the send limit, single use, 5 wrong codes, and the
PIN never emailed. The code itself is never stored in the browser.

### Tests (written first)
- Opening the panel twice within the lifetime sends once (counts `/pin/forgot` requests).
- After Back, the keypad button reads "Enter the code from your email", and opening it sends nothing.
- After the lifetime ends, the button reads "Forgot your PIN?" again and opening the panel sends a new code.
- "Send a new code" sends, and shows the "earlier codes no longer work" line.
- A wrong code shows the "newest email" line and the tries left.
- Run-out shows while the form is open (fake timers).
- The existing PIN-1 client tests still pass unchanged.
