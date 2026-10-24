# B6: auth-service image, network bind and service token

**Status:** Ticket doc (2026-10-16). Plan Block B task 6. Tier A (authentication boundary).
(The assessment-service CI part of task 6 already exists: unit tests in `ci.yml` and the
`assessment-image` job.)

## 1. Problem

- auth-service has no Dockerfile, so it cannot be deployed like the other services.
- It always binds `127.0.0.1` (`auth-service/src/index.ts`). In a container that is unreachable from the
  main app.
- `POST /v1/session/verify` has **no service token**, and the main app's client sends none
  (`server/authServiceClient.ts`). Bound beyond loopback, anything on the network could ask whether a
  session token is valid and read its claims. The other internal services (aac, assessment, inference,
  voice) all refuse to start without a service token (`shared/service-auth/policy.ts`).

## 2. Intended behaviour

- **Bind:** `LISTEN_HOST` (default `127.0.0.1`); the image sets `0.0.0.0`, as aac-service does.
- **Service token:** `AUTH_SERVICE_TOKEN`.
  - At boot, `assertServiceTokenPolicy` from the shared policy runs: no token means refuse to start,
    except local development on loopback with `AUXEL_ALLOW_UNAUTHENTICATED_SERVICES=1` (never in
    production).
  - `/v1/*` requires the `x-auxel-service-token` header, compared in constant time; otherwise 401.
  - `/health` and `/ready` stay open.
- **Main app:**
  - the client sends `AUTH_SERVICE_TOKEN` on every verify call;
  - startup refuses `AUTH_VERIFY_VIA_SERVICE=1` without a token of at least 16 characters (the service
    would reject every call).
- **Image:** `auth-service/Dockerfile` on the aac-service pattern (shared code copied, non-root,
  `tsx` launcher installed as a runtime dependency).
- **CI:** an `auth-image` job builds it, starts it with a token, checks `/health`, and checks that
  `/v1/session/verify` answers 401 without the token.

## 3. Tests (red first)

- auth-service: 401 without or with a wrong token; with the token the request reaches the handler;
  `/health` is open; boot policy refuses no token on a non-loopback bind and in production.
- Main app: the client sends the header; startup refuses the flag without a valid token.

## 4. Not verified locally

Docker is down on this machine; the image is checked by the CI job only.
