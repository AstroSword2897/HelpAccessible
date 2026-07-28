# Security levels & verification protocols

AuXel stacks multiple independent controls. Each **level** addresses a different class of risk. Use this document for reviews, onboarding, and release checklists.

## Level overview

| Level | Focus | Primary mechanisms |
| ----- | ----- | ------------------ |
| **L1** | Session transport | HTTP-only cookies, `SameSite=lax`, `Secure` cookies; production **refuses boot** without `https://` `PUBLIC_APP_URL` ([`transportPolicy.ts`](../server/security/transportPolicy.ts)); TLS at edge only |
| **L2** | Authorization & tenancy | Session required for protected APIs; child profile **must** belong to signed-in user (`assertOwnsChild`) |
| **L3** | Abuse & availability | Per-IP **API** rate limit (300/min); stricter **auth** limiter on signup/login/forgot/reset (10 / 15 min) |
| **L4** | Secret handling | Session + password-reset **tokens** and **email OTPs** stored as **SHA-256** only; passwords use slow hashing (scrypt in app code path) |

## L1 — Session cookies

**Protocol**

- [ ] Production runs with `NODE_ENV=production`, `PUBLIC_APP_URL=https://…`, and Secure session cookies (process exits on misconfig).
- [ ] Cookies are `httpOnly` and scoped with `path: "/"` (see `server/routes.ts`).
- [ ] Node binds privately (`LISTEN_HOST` defaults to `127.0.0.1` in production); Caddy/ALB terminates TLS.

**Automated**

```bash
npm test -- server/security/transportPolicy.test.ts
npm test -- server/security/cookieSecure.test.ts
```

- Also verify in staging with browser devtools (cookie flags on `https://`).

## L2 — Authentication & child ownership

**Protocol**

- [ ] Unauthenticated calls to `/api/child-profile`, `/api/session-logs`, `/api/skill-assessment`, etc. return **401**.
- [ ] Even with a valid session, responses that target a child profile verify `profile.userId === sessionUser.id` (**403** if not).

**Automated**

```bash
npm test -- server/security/securityProtocols.test.ts
```

Covers `assertOwnsChild` and documents expected behavior for mismatched owners.

## L3 — Rate limiting

**Protocol**

- [ ] After repeated signup/login/forgot/reset attempts from one IP, responses return **429** with `Retry-After`.
- [ ] Normal dashboard use stays under the global API cap (300 requests/minute per IP).

**Limits (code)**

- `server/security/rateLimit.ts`: `apiRateLimit`, `authRateLimit`
- Applied in `server/routes.ts`: `app.use("/api", apiRateLimit)` and `authRateLimit` on auth POST routes.

**Automated**

```bash
npm test -- server/security/securityProtocols.test.ts
```

## L4 — Tokens & passwords

**Protocol**

- [ ] Database (or memory store) must **not** contain raw session cookies or raw reset links—only `hashToken(...)`.
- [ ] Password reset tokens are single-use and expire (1 hour); successful reset clears all sessions for that user.

**Automated**

- `server/security/securityProtocols.test.ts` — `hashToken` shape and determinism.
- `shared/scenarios.test.ts` — MemoryStorage session + password-reset flows.

## reCAPTCHA (optional hardening)

When `RECAPTCHA_*` / `VITE_RECAPTCHA_*` are set, signup and login require verification. Document env vars in `README.md`.

## Running all automated security-related tests

```bash
npm test
```

Includes `server/security/securityProtocols.test.ts`, **`server/security/hackingAttempts.test.ts`** (adversarial payloads: invalid emails, oversize query params, IDOR checks, rate-limit bursts, password/token checks), token scenarios, and auth/storage scenarios.

`hackingAttempts.test.ts` does **not** perform real external attacks; it feeds malicious *strings* through the same validators and helpers the API uses, so regressions are caught in CI.

## Reporting issues

Treat suspected auth bypass, IDOR, or token leakage as **high severity**. Include reproduction steps and whether `DATABASE_URL` was set (Postgres vs in-memory).
