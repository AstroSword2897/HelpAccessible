/**
 * B4: auth-service opens its own PostgreSQL pool, so it applies the same database TLS contract as the monolith
 * (shared/databaseTlsPolicy.ts) before it listens. Refusal or an unexpected checking failure stops startup;
 * nothing logged contains the URL or anything taken from it.
 */
import { DatabaseTlsPolicyError, evaluateDatabaseTlsPolicy } from "@shared/databaseTlsPolicy";
import { isProductionEnv } from "@shared/service-auth/policy";
import { AUTH_SERVICE_ROUTES, evaluateTransportPolicy, TransportPolicyError } from "@shared/service-auth/transportPolicy";
import { logger } from "../log";

export function assertDatabaseTlsPolicy(env: NodeJS.ProcessEnv = process.env): void {
  let decision: ReturnType<typeof evaluateDatabaseTlsPolicy>;
  try {
    decision = evaluateDatabaseTlsPolicy({ production: isProductionEnv(env), env });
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
  if (decision.outcome === "exception") {
    logger.info(
      { event_type: "database_tls_policy_exception", mode: decision.mode, target: decision.target },
      "database connection exception granted by the TLS policy",
    );
  }
}

/** B4-T: auth-service's Redis route must use verified TLS in production (shared/service-auth/transportPolicy.ts). */
export function assertTransportPolicy(env: NodeJS.ProcessEnv = process.env): void {
  try {
    for (const e of evaluateTransportPolicy({ production: isProductionEnv(env), env, routes: AUTH_SERVICE_ROUTES })) {
      logger.info({ event_type: "transport_policy_exception", route: e.route, mode: e.mode, target: e.target }, "transport exception granted");
    }
  } catch (err) {
    const refused = err instanceof TransportPolicyError;
    logger.error(
      refused
        ? { event_type: "transport_policy_refused", reason: err.message }
        : { event_type: "transport_policy_check_failed", errorType: err instanceof Error ? err.name : typeof err },
      "transport policy refused startup",
    );
    throw refused ? err : new TransportPolicyError("the service URLs could not be checked, so startup is refused.");
  }
}
