# reCAPTCHA: one check, fail closed, on every route that can be abused

Status: proposed with PR "fix(auth): reCAPTCHA enforced the same way on sign-up, login and password reset" (owner
review 2026-12-01: "verifyRecaptchaV3 / verifyRecaptchaV2 are not properly incorporated").

## 1. What was wrong

| # | Defect | Effect |
|---|---|---|
| 1 | Sign-up and login call the check only when `RECAPTCHA_SECRET_KEY` (or the v2 key) is set. | With captcha required (`NODE_ENV=production` or `REQUIRE_CAPTCHA=1`) and the key missing, the route skips the check: it fails **open**. `verifyRecaptchaV3` itself would have refused (`captcha_not_configured`), but it is never called. Only the start-up check `assertCaptchaPolicy` stands in the way, and only for the v3 key. |
| 2 | The v3 check sends `action` to Google but never compares the `action` Google returns. | `siteverify` ignores an `action` parameter. A token minted for any action on the site (or a score below 0.5 with no action) is accepted for sign-up and login. |
| 3 | `POST /api/auth/forgot-password` has no captcha. | It is the one unauthenticated route that sends email. It is rate-limited per IP and per address, but a bot can still make the app send reset mail to every registered address, which hurts the sending domain's reputation. |
| 4 | Seven route files import `verifyRecaptchaV3` / `verifyRecaptchaV2` (and, in the mail routes, the whole intervention and behaviour stack) without using them. | Leftover from splitting one routes file. It makes the files look as if they check a captcha, or use the intervention system, when they do not. |
| 5 | The call to Google has no timeout. | A hung request holds the sign-up or login request until the socket gives up. |

## 2. Intended behaviour

One function, `verifyCaptcha({ action, v3Token, v2Token, checkV2 })` in `server/auth.ts`, decides for every route.

- **Not required** (development or test, `REQUIRE_CAPTCHA` unset) **and no key set:** passes, as today.
- **Required and the v3 key missing:** refuses (`captcha_not_configured`). The route never decides by looking at
  the environment itself.
- **v3 key set:** Google must say `success`, the returned `action` must equal the route's action, and the score must
  be present and at least 0.5. Otherwise it refuses with the reason (`action_mismatch`, `low_score`, Google's error
  code).
- **v2 key set and `checkV2`:** Google must say `success` for the checkbox token.
- **Google unreachable or slower than 5 seconds:** refuses (`verify_failed`).
- The synthetics bypass is checked by the route before the captcha. It needs **both** the secret
  (`x-synthetic-secret`, synthetics on) **and** a synthetic account (`@synthetic.auxel.test`). That is the signed-in
  account when there is a session, otherwise the email in the request body (sign-up, login, password reset). A body
  email never overrides a session.
- The same rule decides whether a request skips the rate limits (`server/security/rateLimit.ts`). A real family's
  account is challenged and rate-limited even when the secret is sent. Before 2026-12-06 the secret alone lifted every
  limit and the captcha for any account, which allowed unlimited password guessing (vulnerability sweep B-5).

| Route | Action | v2 checkbox |
|---|---|---|
| `POST /api/auth/signup` | `signup` | yes, when the v2 key is set |
| `POST /api/auth/login` | `login` | yes, when the v2 key is set |
| `POST /api/auth/forgot-password` | `forgot_password` | no (the page has no checkbox) |

The forgot-password page sends a v3 token (`getRecaptchaToken("forgot_password")`). A refused captcha returns 400
with the same message for every address, so it reveals nothing about which addresses have accounts.

## 3. Governance

- Security-sensitive (auth). Tier A: this doc first, then failing tests, then the fix.
- No change to the session, rate limits, password rules or the reset-code flow.
- Unused imports are removed only where TypeScript reports them unused; no behaviour moves between files.

## 4. Responsibilities

| Unit | Owns |
|---|---|
| `server/auth.ts` | `verifyCaptcha` (the whole policy), the Google call and its timeout, `assertCaptchaPolicy` |
| `server/routes/registerAuthRoutes.ts` | Which action each route uses; the synthetics bypass before the check |
| `shared/routes.ts` | `recaptchaToken` on the forgot-password body (optional) |
| `client/src/pages/ForgotPassword.tsx` | Sending the v3 token |

## 5. Tests

- Required, key missing: sign-up, login and forgot-password each return 400 and send no mail.
- v3: wrong action refused; score below 0.5 refused; missing score refused; matching action and score accepted.
- Google timeout or error refused.
- Not required, no key: all three routes work as before.
- Forgot-password with a valid token still sends the code; with a refused token, no mail is queued.
