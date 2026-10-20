import { DatabaseTlsPolicyError, evaluateDatabaseTlsPolicy } from "@shared/databaseTlsPolicy";
import { isProductionRuntime } from "../storage";
import { logger } from "../log";

export { DatabaseTlsPolicyError };

/**
 * B4 (docs/backlog/B4-db-tls-policy.md): the monolith's startup check of the database TLS contract
 * (shared/databaseTlsPolicy.ts). Throws DatabaseTlsPolicyError when production would connect without full TLS
 * verification. Fails closed: an unexpected error while checking is also a refusal. Nothing logged or thrown
 * contains the URL or anything taken from it.
 */
export function assertDatabaseTlsPolicy(): void {
  let decision: ReturnType<typeof evaluateDatabaseTlsPolicy>;
  try {
    decision = evaluateDatabaseTlsPolicy({ production: isProductionRuntime(), env: process.env });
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
  // Only an exception the policy actually granted is logged, with its mode and kind of target (never the URL).
  if (decision.outcome === "exception") {
    const fields = { event_type: "database_tls_policy_exception", mode: decision.mode, target: decision.target };
    if (decision.mode === "allow-plaintext") {
      logger.warn(fields, "database connection without TLS: local run or drill, database on this machine");
    } else {
      logger.info(fields, "database connection through a same-machine proxy that encrypts upstream");
    }
  }
}
