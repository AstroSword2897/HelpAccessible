import { isProductionRuntime } from "../storage";
import { logger } from "../log";

/**
 * B4 (docs/backlog/B4-db-tls-policy.md): in production the database connection must be TLS with server
 * verification, unless the database is on the same machine (loopback or a unix socket).
 *
 * node-postgres (pg 8.16) treats require / verify-ca / verify-full as TLS with verification; `no-verify`,
 * and `require` under `uselibpqcompat=true` without `sslrootcert`, encrypt without checking the server.
 * `prefer` is refused for clarity (in libpq it silently falls back to clear text).
 */
const VERIFIED_MODES = new Set(["require", "verify-ca", "verify-full"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const FIX = "Set sslmode=require (or verify-full) on DATABASE_URL, or run the database on the same host.";

export function assertDatabaseTlsPolicy(): void {
  if (!isProductionRuntime()) return;
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Production database TLS policy: DATABASE_URL could not be parsed as a postgres URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("Production database TLS policy: DATABASE_URL must be a postgres:// or postgresql:// URL.");
  }

  const hostParam = url.searchParams.get("host") ?? "";
  const sameMachine = hostParam.startsWith("/") || url.hostname === "" || LOOPBACK_HOSTS.has(url.hostname);
  if (sameMachine) return;

  const sslmode = url.searchParams.get("sslmode") ?? "";
  // Local prod-mode runs (Compose app → host.docker.internal) opt out explicitly; never set in a deploy.
  if (process.env.DATABASE_TLS_POLICY === "allow-plaintext") {
    logger.warn(
      { event_type: "database_tls_policy_bypassed" },
      "DATABASE_TLS_POLICY=allow-plaintext: connecting to a remote database without verified TLS (local use only)",
    );
    return;
  }
  if (!VERIFIED_MODES.has(sslmode)) {
    throw new Error(
      `Production database TLS policy: the database is remote and sslmode is ${sslmode ? `"${sslmode}"` : "not set"}. ${FIX}`,
    );
  }
  const libpqCompat = url.searchParams.get("uselibpqcompat") === "true";
  if (libpqCompat && sslmode === "require" && !url.searchParams.get("sslrootcert")) {
    throw new Error(
      "Production database TLS policy: uselibpqcompat=true with sslmode=require and no sslrootcert does not verify the server. " +
        "Use sslmode=verify-full, or give sslrootcert.",
    );
  }
}
