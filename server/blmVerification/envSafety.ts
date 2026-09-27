/**
 * Environment safety for BLM verification — refuses production by default.
 */

export type BlmEnvAssessment = {
  allowed: boolean;
  environment: string;
  reason: string;
  requiresProductionSyntheticFlags: boolean;
};

function envFlag(name: string): string | undefined {
  return process.env[name]?.trim();
}

function isTruthy(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.toLowerCase();
  return v === "1" || v === "true" || v === "on" || v === "yes";
}

function hasProductionMarker(): boolean {
  const markers = [
    envFlag("NODE_ENV"),
    envFlag("ENVIRONMENT"),
    envFlag("APP_ENV"),
    envFlag("AUXEL_ENV"),
  ];
  return markers.some((m) => m?.toLowerCase() === "production");
}

/**
 * Assess whether BLM verification writes are permitted.
 * Production requires ALLOW_SYNTHETIC_BLM_VERIFICATION + BLM_VERIFICATION_ENV=production-synthetic
 * plus CLI `--allow-production-synthetic`.
 */
export function assessBlmVerificationEnvironment(options?: {
  allowProductionSyntheticCli?: boolean;
}): BlmEnvAssessment {
  const nodeEnv = envFlag("NODE_ENV") ?? "development";
  const blmEnv = envFlag("BLM_VERIFICATION_ENV") ?? nodeEnv;
  const production = hasProductionMarker();

  if (production) {
    const allow = isTruthy(envFlag("ALLOW_SYNTHETIC_BLM_VERIFICATION"));
    const envOk = blmEnv === "production-synthetic";
    const cliOk = options?.allowProductionSyntheticCli === true;
    if (allow && envOk && cliOk) {
      return {
        allowed: true,
        environment: "production-synthetic",
        reason: "Explicit production-synthetic override with CLI confirmation.",
        requiresProductionSyntheticFlags: true,
      };
    }
    return {
      allowed: false,
      environment: blmEnv || "production",
      reason:
        "Production markers present. Refusing BLM verification writes unless ALLOW_SYNTHETIC_BLM_VERIFICATION=true, BLM_VERIFICATION_ENV=production-synthetic, and --allow-production-synthetic.",
      requiresProductionSyntheticFlags: true,
    };
  }

  if (nodeEnv === "test" || process.env.VITEST) {
    return {
      allowed: true,
      environment: "test",
      reason: "Vitest / NODE_ENV=test.",
      requiresProductionSyntheticFlags: false,
    };
  }

  if (nodeEnv === "development" || nodeEnv === "staging" || blmEnv === "staging" || blmEnv === "local") {
    return {
      allowed: true,
      environment: blmEnv === "staging" ? "staging" : nodeEnv === "development" ? "local" : blmEnv,
      reason: "Non-production environment.",
      requiresProductionSyntheticFlags: false,
    };
  }

  return {
    allowed: true,
    environment: nodeEnv,
    reason: "No production markers detected.",
    requiresProductionSyntheticFlags: false,
  };
}
