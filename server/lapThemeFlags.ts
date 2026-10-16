import { isFeatureEnabled } from "@shared/featureRegistry";

/**
 * Nested under ENABLE_LEARN_AND_PLAY (enforced by the registry, S3-1). Kid onboarding stays off until
 * the legal gate is signed. Rules and defaults live in shared/featureRegistry.ts.
 */
export function isLapThemeResolverEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("lapThemeResolver", env, "server");
}

export function isLapCaregiverOverrideEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("lapCaregiverOverride", env, "server");
}

/** Always off until legal gate signs — CI enforces. */
export function isLapKidOnboardingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("lapKidOnboarding", env, "server");
}

export function isLapIllustratedWorldEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("lapIllustratedWorld", env, "server");
}

export function lapIllustratedWorldPercent(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number.parseInt(env.LAP_ILLUSTRATED_WORLD_PERCENT ?? "0", 10);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/**
 * Deterministic illustrated-world cohort. childId is used only for this
 * assignment math — it must never be sent in RUM payloads or client telemetry.
 */
export function isIllustratedWorldForChild(
  childId: number,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!isLapIllustratedWorldEnabled(env)) return false;
  return childId % 100 < lapIllustratedWorldPercent(env);
}

export function isLapGameFeelEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("lapGameFeel", env, "server");
}
