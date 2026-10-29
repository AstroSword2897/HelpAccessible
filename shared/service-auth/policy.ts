/**
 * Boot-time rule for internal services that handle child data (aac-service, assessment-service;
 * inference-service mirrors it in Python). Invariant: no such service is reachable without an
 * authenticated boundary, so a missing service token is a startup failure, not an open door.
 *
 * The only exception is local development that opts in explicitly AND binds loopback AND is not
 * production. Anything else without a token refuses to start.
 */

/** Opt-in for local development only. Exactly "1"; ignored in production and on public binds. */
export const DEV_UNAUTHENTICATED_FLAG = "AUXEL_ALLOW_UNAUTHENTICATED_SERVICES";

export const MIN_SERVICE_TOKEN_LENGTH = 16;

export type ServiceTokenMode = "token" | "unauthenticated-dev";

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === "localhost" || h === "::1" || /^127(\.\d{1,3}){3}$/.test(h);
}

/** The one server-side meaning of "production" (D-12): also used by the feature registry. Case and spaces ignored. */
export function isProductionEnv(env: Record<string, string | undefined>): boolean {
  return env.AUXEL_ENV?.trim().toLowerCase() === "production" || env.NODE_ENV?.trim().toLowerCase() === "production";
}

export function assertServiceTokenPolicy(input: {
  serviceName: string;
  tokenEnvName: string;
  token: string | undefined;
  host: string;
  env: Record<string, string | undefined>;
}): ServiceTokenMode {
  const { serviceName, tokenEnvName, host, env } = input;
  const token = input.token?.trim();
  if (token) {
    if (token.length < MIN_SERVICE_TOKEN_LENGTH) {
      throw new Error(`${tokenEnvName} must be at least ${MIN_SERVICE_TOKEN_LENGTH} characters.`);
    }
    return "token";
  }
  if (env[DEV_UNAUTHENTICATED_FLAG] === "1") {
    if (isProductionEnv(env)) {
      throw new Error(`${tokenEnvName} is required in production; ${DEV_UNAUTHENTICATED_FLAG} is ignored there.`);
    }
    if (!isLoopbackHost(host)) {
      throw new Error(
        `${tokenEnvName} is required: ${DEV_UNAUTHENTICATED_FLAG}=1 only applies to a loopback bind, and ${serviceName} would listen on ${host}.`,
      );
    }
    return "unauthenticated-dev";
  }
  throw new Error(
    `${tokenEnvName} is required: ${serviceName} refuses to start without a service token. ` +
      `For local development on a loopback bind only, set ${DEV_UNAUTHENTICATED_FLAG}=1.`,
  );
}
