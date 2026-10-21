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

## 2. Intended behaviour (amended 2026-10-19, owner: production is a cloud deploy; every data route)

### 2.1 Where the policy applies
- **Production runtime:** `AUXEL_ENV=production`, or `NODE_ENV=production` (`isProductionEnv` in
  `shared/service-auth/policy.ts`, used by the monolith and the services). Outside it, no check.
- **Processes:** the monolith (`server/index.ts`), auth-service (its own pool and Redis) and aac-service (its
  inference route). aac-service and assessment-service open no database connection.
- **Required database:** the storage policy owns it. `createStorage()` and `assertStoragePolicy()` refuse a
  production boot without `DATABASE_URL`. The TLS policy checks the URL when one is set.

### 2.2 PostgreSQL (`shared/databaseTlsPolicy.ts`)
Production connects only with `sslmode=verify-full` to a named DNS host, and refuses startup otherwise:
- `require`, `verify-ca`, `prefer`, `allow`, `disable`, `no-verify`, a missing `sslmode`, and any other spelling
  are refused. `sslrootcert` is supported; it changes the trusted CA, not the hostname check.
- **Host:** the effective host is what pg-connection-string uses. That is a non-empty `host` parameter, else the
  percent-decoded hostname. A missing host is refused (pg would fall back to `PGHOST`).
- **IP-address hosts are refused.** pg (8.16 here, 8.23 in auth-service) sends no TLS servername for an IP, so Node
  checks the certificate against "localhost" rather than the address. Use the server's DNS name, or a
  same-machine proxy.
- **Duplicates:** a repeated `sslmode` or `host` is refused (the driver keeps the last value).
- **Malformed input:** an unparseable URL, or a scheme other than `postgres:`/`postgresql:` (including `socket:`
  and the bare `/path db` form), is refused.
- **Global override:** `NODE_TLS_REJECT_UNAUTHORIZED=0` is refused.

### 2.3 Other routes (`shared/service-auth/transportPolicy.ts`)
| Route | Variable | Required |
|---|---|---|
| Redis (monolith, auth-service) | `REDIS_URL` | `rediss://` |
| auth, aac, assessment, voice services | `AUTH_SERVICE_URL`, `AAC_SERVICE_URL`, `ASSESSMENT_SERVICE_URL`, `VOICE_TTS_SERVICE_URL` | `https://` |
| inference (from aac-service) | `INFERENCE_SERVICE_URL` | `https://` |
| object store, telemetry, Mailgun | `OBJECT_STORE_ENDPOINT`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `MAILGUN_API_BASE_URL` | `https://` |
| SMTP | `SMTP_URL` (or `SMTP_HOST`) | `smtps://`; with `SMTP_HOST`, production sets `requireTLS` |

- Certificates are verified by Node's defaults. Private CAs go in `NODE_EXTRA_CA_CERTS`.
- **Secrets:** each service's secret (`*_SERVICE_TOKEN`, `OPERATOR_API_TOKEN`, `SYNTHETICS_SHARED_SECRET`,
  `TELEMETRY_HASH_SECRET`, `SESSION_SECRET`) must differ from the others.
- **Redirects:** calls that carry a service token or a session cookie use `redirect: "error"`. Node's fetch
  forwards custom headers such as `X-Auxel-Service-Token` across a cross-origin redirect.

### 2.4 Exceptions (never for a remote target)
- **Remote targets:** a target that is not loopback (`localhost`, `127.0.0.0/8`, `::1`) or a Unix socket always
  needs verified TLS, whatever is set. `host.docker.internal` and compose service names are remote.
- **`local-proxy`** (`DATABASE_TLS_POLICY` for Postgres, `TRANSPORT_TLS_POLICY` for the other routes): a
  same-machine proxy or sidecar that encrypts upstream. It is allowed in deployed production and logged as an
  exception.
  - It covers any loopback port or Unix socket path.
  - The policy cannot prove the listener is the approved proxy; the deployment must (sidecar in the same pod, socket
    permissions).
- **`allow-plaintext`:** local production-mode runs and test drills.
  - It is allowed only for a same-machine target, and only when neither `AUXEL_ENV` nor `DEPLOYMENT_ENVIRONMENT`
    names a deployment. Only empty, `local`, `development`, `test` or `ci` count as not a deployment; anything
    else, typos included, counts as a deployment.
  - **Limitation:** no signal in this repository can prove a process is not deployed. The bound that holds
    regardless is that plaintext never leaves the machine. Deployments set `AUXEL_ENV=production` or
    `DEPLOYMENT_ENVIRONMENT`.
- Any other value grants nothing.

### 2.5 Errors and logs
- **Refusals:** a refusal is a `DatabaseTlsPolicyError` or `TransportPolicyError`. Its message names the variable
  and the fix, never a URL, user, password, host or database name. An `sslmode` is echoed only if it is a known
  mode.
- **Unexpected failures:** an unexpected checking failure is converted to a sanitized refusal. It is logged with
  the error type only.
- **Exceptions:** granted exceptions are logged with `mode` and `target` kind only. Nothing is logged when TLS is
  verified.

## 3. Proof
- **Unit tests:**
  - `server/security/databaseTlsPolicy.test.ts`: production detection, modes, host rules, exceptions, leaks,
    fail-closed;
  - `shared/service-auth/transportPolicy.test.ts`;
  - `server/security/serviceRedirect.test.ts`, which shows the header leak on real sockets;
  - `server/passwordResetEmail.smtpTls.test.ts`;
  - `auth-service/tests/startupPolicies.test.ts`;
  - `server/storage/storagePolicy.test.ts`: the database is required, with or without `DATABASE_URL` in the
    environment.
- **Driver level:** `bash scripts/drill-db-tls.sh` (CI: ci-deep system-test job) starts TLS-only PostgreSQL
  servers and runs `test/system/database-tls.system.test.ts` through `server/db.ts`. It proves:
  - a trusted, matching certificate connects over TLS;
  - an untrusted CA is refused;
  - a valid chain with the wrong name is refused;
  - an IP host is not verified by the driver, and the policy refuses it;
  - `PGSSLMODE` and programmatic `ssl` options cannot weaken the URL.

## 4. Responsibilities
- `shared/databaseTlsPolicy.ts`, `shared/service-auth/transportPolicy.ts`: the rules (pure).
- `server/security/databaseTlsPolicy.ts`, `server/security/productionTransportPolicy.ts`: the monolith's startup
  checks and audit logs (`server/index.ts`).
- `auth-service/src/security/databaseTlsPolicy.ts`, `aac-service/src/index.ts`: the services' startup checks.
- `docs/OPERATIONS.md`, `.env.example`, `docker-compose.yml`: the deploy-facing summary.
