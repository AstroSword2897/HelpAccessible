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

- **Allowed:** `sslmode` is `require`, `verify-ca` or `verify-full`, and the connection verifies the
  server (not `uselibpqcompat=true` with `require` and no `sslrootcert`).
- **Allowed without TLS:** the database is on the same machine: host `localhost`, `127.0.0.1`, `::1`, or a
  unix socket (`host=/path` or an empty host).
- **Refused, startup fails with a message naming the fix:**
  - no `sslmode`;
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
