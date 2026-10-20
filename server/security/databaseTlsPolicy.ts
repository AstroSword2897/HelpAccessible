import { isProductionRuntime } from "../storage";
import { logger } from "../log";

/**
 * B4 (docs/backlog/B4-db-tls-policy.md): production runs in the cloud, where the database is a separate,
 * managed service. Its connection must name the database host and use TLS with full server verification
 * (`sslmode=verify-full`: certificate chain and hostname). Nothing is exempt because it looks local:
 * - `localhost` or `127.0.0.1` can be a forwarded port to a remote database;
 * - a missing host makes node-postgres fall back to PGHOST, which can be anywhere;
 * - a `host` query parameter overrides the URL's hostname, so `localhost?host=db.remote` is remote.
 *
 * Two explicit opt-outs, each logged:
 * - `DATABASE_TLS_POLICY=local-proxy`: the app talks to a database auth proxy on the same machine (for example
 *   a cloud SQL proxy sidecar, which encrypts upstream). Loopback or a unix socket only; a remote host still
 *   needs verify-full.
 * - `DATABASE_TLS_POLICY=allow-plaintext`: local prod-mode runs and test drills only; never in a deploy.
 *
 * `verify-ca` skips the hostname check; `require` verifies nothing under libpq semantics, which
 * pg-connection-string already warns it will adopt. A repeated `sslmode` or `host` is refused: this check
 * would read one value while the driver might use another.
 */
const FULL_VERIFICATION_MODE = "verify-full";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const SINGLE_VALUE_PARAMS = ["sslmode", "host"] as const;
const FIX = "Set sslmode=verify-full on DATABASE_URL and name the database host.";

type PolicyMode = "strict" | "local-proxy" | "allow-plaintext";

/** A refusal by the policy. Its message names the fix and never includes the URL (it holds a password). */
export class DatabaseTlsPolicyError extends Error {
  constructor(message: string) {
    super(`Production database TLS policy: ${message}`);
    this.name = "DatabaseTlsPolicyError";
  }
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

/** The host the driver will actually use: a `host` query parameter overrides the URL's hostname. */
function effectiveHost(url: URL): string {
  return url.searchParams.get("host") ?? url.hostname;
}

/** A loopback address or a unix socket path: the only targets a same-machine proxy can have. */
function isLoopbackOrSocket(host: string): boolean {
  return host.startsWith("/") || LOOPBACK_HOSTS.has(host);
}

function policyMode(env: NodeJS.ProcessEnv): PolicyMode {
  const value = env.DATABASE_TLS_POLICY?.trim();
  return value === "local-proxy" || value === "allow-plaintext" ? value : "strict";
}

function checkDatabaseTlsPolicy(): void {
  if (!isProductionRuntime()) return;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return;

  const url = parseDatabaseUrl(raw);
  const host = effectiveHost(url);
  if (!host) {
    // node-postgres would fall back to PGHOST or a default; production must say where its database is.
    throw new DatabaseTlsPolicyError(`DATABASE_URL names no database host. ${FIX}`);
  }

  const mode = policyMode(process.env);
  if (mode === "allow-plaintext") {
    logger.warn(
      { event_type: "database_tls_policy_bypassed" },
      "DATABASE_TLS_POLICY=allow-plaintext: connecting without verified TLS (local runs and drills only)",
    );
    return;
  }
  if (mode === "local-proxy" && isLoopbackOrSocket(host)) {
    logger.info(
      { event_type: "database_tls_policy_local_proxy" },
      "DATABASE_TLS_POLICY=local-proxy: connecting to a database proxy on this machine; the proxy encrypts upstream",
    );
    return;
  }

  const sslmode = url.searchParams.get("sslmode") ?? "";
  if (sslmode !== FULL_VERIFICATION_MODE) {
    throw new DatabaseTlsPolicyError(
      `sslmode is ${sslmode ? `"${sslmode}"` : "not set"}, which does not fully verify the database server. ${FIX}`,
    );
  }
}

/**
 * Throws DatabaseTlsPolicyError when production would connect to its database without full TLS verification.
 * Fails closed: an unexpected error while checking is also a refusal, logged without the URL.
 */
export function assertDatabaseTlsPolicy(): void {
  try {
    checkDatabaseTlsPolicy();
  } catch (err) {
    if (err instanceof DatabaseTlsPolicyError) {
      logger.error({ event_type: "database_tls_policy_refused", reason: err.message }, "database TLS policy refused startup");
      throw err;
    }
    logger.error(
      { event_type: "database_tls_policy_check_failed", errorType: err instanceof Error ? err.name : typeof err },
      "database TLS policy could not be checked; refusing startup",
    );
    throw new DatabaseTlsPolicyError("the database URL could not be checked, so startup is refused.");
  }
}
