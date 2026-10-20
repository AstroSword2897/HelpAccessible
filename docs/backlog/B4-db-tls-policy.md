# B4: Database TLS startup policy

**Status:** Ticket doc (2026-10-16). Plan Block B task 4. Tier A (security).

## 1. Problem

The app connects with whatever `DATABASE_URL` says (`server/db.ts`). Nothing stops a production deploy
from talking to a remote Postgres in clear text. `docs/OPERATIONS.md` says only "add `sslmode=require` if
the host requires TLS. It does not enforce it."

How node-postgres reads `sslmode` (pg 8.16, pg-connection-string 2.9, read from
`node_modules/pg-connection-string/index.js`):
- `prefer`, `require`, `verify-ca` and `verify-full` all mean TLS **with** certificate verification;
- `no-verify` means TLS without checking the server;
- `disable`, or no `sslmode`, means no TLS;
- with `uselibpqcompat=true`, `require` without `sslrootcert` does not verify the server (libpq
  semantics).

## 2. Intended behaviour

`assertDatabaseTlsPolicy()` runs at startup with the other production policies (`server/index.ts`). In
production, with `DATABASE_URL` set:

- **Allowed:** `sslmode=verify-full`, the only mode that verifies both the certificate chain and the
  hostname (amended 2026-10-19, owner). `require` and `verify-ca` are refused: `verify-ca` skips the
  hostname check, and under libpq semantics `require` verifies nothing (pg-connection-string warns that its
  next major version adopts them, so today's "require means verify-full" cannot be relied on).
- **Refused:** `sslmode` or `host` given more than once. The check would read one value while the driver
  might use another (`?sslmode=verify-full&sslmode=disable`, or a local `host=/socket` followed by a remote
  host).
- **Fails closed:** any unexpected error while checking refuses startup (`DatabaseTlsPolicyError`), logged
  without the URL.
- **Nothing is exempt for looking local** (amended 2026-10-19, owner: production is a cloud deploy). `localhost` can be a
  forwarded port, a missing host falls back to `PGHOST`, and a `host` query parameter overrides the hostname. A
  database auth proxy on the same machine (loopback or a unix socket) is allowed only with
  `DATABASE_TLS_POLICY=local-proxy`; local runs and test drills use `DATABASE_TLS_POLICY=allow-plaintext`.
- **Refused, startup fails with a message naming the fix:**
  - no `sslmode`, `require` or `verify-ca`;
  - `disable`, `allow`, `prefer` (refused for clarity: it means "fall back" in libpq, even though
    node-postgres verifies it);
  - `no-verify`;
  - an unparseable URL.

  The message never includes the URL, which holds a password.
- Outside production: no check.

## 3. Tests (red first)

Unit tests on the policy with each of the cases above. One more checks the refusal message contains no
password.

## 4. Responsibilities

- `server/security/databaseTlsPolicy.ts`: the policy.
- `server/index.ts`: calls it with the other startup policies.
- `docs/OPERATIONS.md`: Postgres TLS line updated.
