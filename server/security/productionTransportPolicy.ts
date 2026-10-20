import { evaluateTransportPolicy, MONOLITH_ROUTES, TransportPolicyError } from "@shared/service-auth/transportPolicy";
import { isProductionRuntime } from "../storage";
import { logger } from "../log";

export { TransportPolicyError };

/**
 * B4-T: the monolith's startup check that every non-database route carrying data or credentials uses verified
 * TLS (shared/service-auth/transportPolicy.ts). Fails closed; never logs a URL, host or secret.
 */
export function assertProductionTransportPolicy(): void {
  let exceptions: ReturnType<typeof evaluateTransportPolicy>;
  try {
    exceptions = evaluateTransportPolicy({ production: isProductionRuntime(), env: process.env, routes: MONOLITH_ROUTES });
  } catch (err) {
    if (err instanceof TransportPolicyError) {
      logger.error({ event_type: "transport_policy_refused", reason: err.message }, "transport policy refused startup");
      throw err;
    }
    logger.error(
      { event_type: "transport_policy_check_failed", errorType: err instanceof Error ? err.name : typeof err },
      "transport policy could not be checked; refusing startup",
    );
    throw new TransportPolicyError("the service URLs could not be checked, so startup is refused.");
  }
  for (const e of exceptions) {
    logger.warn(
      { event_type: "transport_policy_exception", route: e.route, mode: e.mode, target: e.target },
      "route without TLS to a same-machine target, granted by TRANSPORT_TLS_POLICY",
    );
  }
}
