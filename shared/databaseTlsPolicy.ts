/**
 * B4 (docs/backlog/B4-db-tls-policy.md): the PostgreSQL TLS contract for every production process that connects
 * to the database (the monolith and auth-service). Pure: it reads only what it is given, so each process applies
 * the same rules with its own runtime detection and logger.
 *
 * Production requires `sslmode=verify-full` (certificate chain and hostname) to a named host. Grounded in the
 * installed driver (pg 8.16 / pg-connection-string 2.9; auth-service 2.14 behaves the same):
 * - query parameters are copied into the config and the LAST duplicate wins, so a repeated `sslmode` or `host`
 *   is refused here (this check and the driver must read the same value);
 * - a non-empty `host` query parameter overrides the URL hostname; an empty one is ignored;
 * - the URL hostname is percent-decoded, so `%2Fvar%2Frun%2Fpostgresql` is a Unix socket;
 * - a missing host makes pg fall back to PGHOST or `localhost`, so production must name its host;
 * - `require`, `verify-ca` and `prefer` are aliases for verify-full today but adopt weaker libpq semantics in the
 *   next major version, and `no-verify` / `disable` never verify, so only `verify-full` is accepted;
 * - with `sslmode` in the URL, pg ignores PGSSLMODE and programmatic `ssl` options (the URL's config wins);
 * - NODE_TLS_REJECT_UNAUTHORIZED=0 disables certificate checks for the whole process, so it is refused;
 * - for an IP-address host, pg (8.16 and 8.23) gives Node no servername, so the certificate is checked against
 *   "localhost" instead of the address (proved by test/system/database-tls.system.test.ts). verify-full therefore
 *   needs a DNS hostname; an IP-only database goes through a same-machine proxy (local-proxy).
 *
 * Two exceptions, never for a remote host:
 * - `local-proxy`: a same-machine database proxy (loopback or a Unix socket) that encrypts upstream, such as a
 *   cloud SQL proxy sidecar. Allowed in deployed production. The policy cannot prove what listens on that port
 *   or socket; the deployment must ensure it is the approved proxy.
 * - `allow-plaintext`: local production-mode runs and test drills. Allowed only when the database is on this
 *   machine (loopback or a Unix socket) AND no deployment marker (AUXEL_ENV, DEPLOYMENT_ENVIRONMENT) names a
 *   deployed environment. Traffic to a remote host is never plaintext, whatever the environment says.
 */

import { isIP } from "node:net";
import { isLoopbackHost } from "./service-auth/policy";

export class DatabaseTlsPolicyError extends Error {
  constructor(message: string) {
    super(`Production database TLS policy: ${message}`);
    this.name = "DatabaseTlsPolicyError";
  }
}

export type DatabaseTlsDecision =
  | { outcome: "not_applicable" }
  | { outcome: "verified" }
  | { outcome: "exception"; mode: "local-proxy" | "allow-plaintext"; target: "loopback" | "unix_socket" };

export type DatabaseTlsPolicyInput = {
  /** Whether the production policy applies (the process's own production-runtime detection). */
  production: boolean;
  /** The process environment: DATABASE_URL, DATABASE_TLS_POLICY, deployment markers, NODE_TLS_REJECT_UNAUTHORIZED. */
  env: NodeJS.ProcessEnv;
};

const FULL_VERIFICATION_MODE = "verify-full";
const SINGLE_VALUE_PARAMS = ["sslmode", "host"] as const;
const KNOWN_SSL_MODES = new Set(["disable", "allow", "prefer", "require", "verify-ca", "verify-full", "no-verify"]);
/** Deployment-marker values that mean "not a deployment". Anything else, including typos, counts as deployed. */
const LOCAL_MARKERS = new Set(["", "local", "development", "test", "ci"]);
const FIX = "Set sslmode=verify-full on DATABASE_URL and name the database host.";

/** True when either deployment marker names something other than a local or test run. */
export function isMarkedDeployment(env: NodeJS.ProcessEnv): boolean {
  return [env.AUXEL_ENV, env.DEPLOYMENT_ENVIRONMENT].some((v) => !LOCAL_MARKERS.has((v ?? "").trim().toLowerCase()));
}

function parseDatabaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // The URL's own TypeError carries the input (with its password), so it is not passed on.
    throw new DatabaseTlsPolicyError("DATABASE_URL could not be parsed as a postgres URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new DatabaseTlsPolicyError("DATABASE_URL must be a postgres:// or postgresql:// URL.");
  }
  for (const name of SINGLE_VALUE_PARAMS) {
    if (url.searchParams.getAll(name).length > 1) {
      throw new DatabaseTlsPolicyError(`DATABASE_URL gives ${name} more than once; give it once. ${FIX}`);
    }
  }
  return url;
}

/** The host pg-connection-string will use: a non-empty `host` parameter, else the percent-decoded hostname. */
function effectiveHost(url: URL): string {
  const override = url.searchParams.get("host");
  if (override) return override;
  try {
    return decodeURIComponent(url.hostname);
  } catch {
    throw new DatabaseTlsPolicyError("DATABASE_URL has a host that could not be decoded.");
  }
}

/** A same-machine target: a Unix socket path or a loopback host. Shared with the transport policy. */
export function localTarget(host: string): "loopback" | "unix_socket" | null {
  if (host.startsWith("/")) return "unix_socket";
  // WHATWG keeps IPv6 brackets in hostname ("[::1]"); isLoopbackHost takes the bare address.
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  return isLoopbackHost(bare) ? "loopback" : null;
}

/**
 * Decides whether this process may connect to its database. Throws DatabaseTlsPolicyError on refusal; any other
 * thrown error is a checking failure the caller must also treat as a refusal. Error messages never contain the
 * URL or anything taken from it (credentials, host, database name).
 */
export function evaluateDatabaseTlsPolicy({ production, env }: DatabaseTlsPolicyInput): DatabaseTlsDecision {
  if (!production) return { outcome: "not_applicable" };
  const raw = env.DATABASE_URL?.trim();
  // Whether a database is required is the storage policy's decision (assertStoragePolicy), not this one's.
  if (!raw) return { outcome: "not_applicable" };

  const url = parseDatabaseUrl(raw);
  const host = effectiveHost(url);
  if (!host) {
    throw new DatabaseTlsPolicyError(`DATABASE_URL names no database host (the driver would fall back to PGHOST). ${FIX}`);
  }

  const target = localTarget(host);
  const mode = env.DATABASE_TLS_POLICY?.trim();
  if (mode === "local-proxy" && target) return { outcome: "exception", mode, target };
  if (mode === "allow-plaintext" && target) {
    if (isMarkedDeployment(env)) {
      throw new DatabaseTlsPolicyError(
        "DATABASE_TLS_POLICY=allow-plaintext is for local runs and drills, and this process is marked as a deployment (AUXEL_ENV or DEPLOYMENT_ENVIRONMENT). " +
          FIX,
      );
    }
    return { outcome: "exception", mode, target };
  }

  const sslmode = url.searchParams.get("sslmode") ?? "";
  if (sslmode !== FULL_VERIFICATION_MODE) {
    // Only a recognised mode name is echoed; anything else in the URL stays out of the message.
    const shown = !sslmode ? "not set" : KNOWN_SSL_MODES.has(sslmode) ? `"${sslmode}"` : "not a recognised mode";
    throw new DatabaseTlsPolicyError(`sslmode is ${shown}, which does not fully verify the database server. ${FIX}`);
  }
  const bare = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (isIP(bare) !== 0) {
    throw new DatabaseTlsPolicyError(
      "the database host is an IP address, which the installed PostgreSQL driver does not verify against the certificate (it checks \"localhost\" instead). Use the server's DNS name, or a same-machine proxy with DATABASE_TLS_POLICY=local-proxy.",
    );
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED?.trim() === "0") {
    throw new DatabaseTlsPolicyError(
      "NODE_TLS_REJECT_UNAUTHORIZED=0 turns off certificate verification for this process; unset it.",
    );
  }
  return { outcome: "verified" };
}
