import { isProductionRuntime } from "../storage";
import { logger } from "../log";

/**
 * B4 (docs/backlog/B4-db-tls-policy.md): in production the database connection must be TLS with full server
 * verification (certificate chain and hostname), unless the database is on the same machine (loopback or a
 * unix socket).
 *
 * Only `sslmode=verify-full` qualifies. `verify-ca` checks the chain but not the hostname; `require` (with or
 * without `sslrootcert`) verifies nothing under libpq semantics, which pg-connection-string already warns it
 * will adopt in its next major version. `prefer`, `allow`, `disable` and `no-verify` never verify.
 *
 * A parameter given twice (`sslmode`, `host`) is refused: this check would read one value while the driver
 * might use another, so `?sslmode=verify-full&sslmode=disable` could pass here and connect in clear text.
 */
const FULL_VERIFICATION_MODE = "verify-full";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const SINGLE_VALUE_PARAMS = ["sslmode", "host"] as const;
const FIX = "Set sslmode=verify-full on DATABASE_URL, or run the database on the same host.";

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

function isSameMachine(url: URL): boolean {
  const hostParam = url.searchParams.get("host") ?? "";
  return hostParam.startsWith("/") || url.hostname === "" || LOOPBACK_HOSTS.has(url.hostname);
}

function checkDatabaseTlsPolicy(): void {
  if (!isProductionRuntime()) return;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return;

  const url = parseDatabaseUrl(raw);
  if (isSameMachine(url)) return;

  // Local prod-mode runs (Compose app → host.docker.internal) opt out explicitly; never set in a deploy.
  if (process.env.DATABASE_TLS_POLICY === "allow-plaintext") {
    logger.warn(
      { event_type: "database_tls_policy_bypassed" },
      "DATABASE_TLS_POLICY=allow-plaintext: connecting to a remote database without verified TLS (local use only)",
    );
    return;
  }

  const sslmode = url.searchParams.get("sslmode") ?? "";
  if (sslmode !== FULL_VERIFICATION_MODE) {
    throw new DatabaseTlsPolicyError(
      `the database is remote and sslmode is ${sslmode ? `"${sslmode}"` : "not set"}, which does not fully verify the server. ${FIX}`,
    );
  }
}

/**
 * Throws DatabaseTlsPolicyError when production would connect to a remote database without full TLS
 * verification. Fails closed: an unexpected error while checking is also a refusal, logged without the URL.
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
