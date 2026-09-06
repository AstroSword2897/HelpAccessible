/**
 * Nested under ENABLE_LEARN_AND_PLAY. Kid onboarding stays off until legal gate is signed.
 */
export function isLapThemeResolverEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production") {
    const raw = env.LAP_THEME_RESOLVER?.trim().toLowerCase();
    return raw === "1" || raw === "true" || raw === "yes";
  }
  const raw = env.LAP_THEME_RESOLVER?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "no") return false;
  return true;
}

export function isLapCaregiverOverrideEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "production") {
    const raw = env.LAP_CAREGIVER_OVERRIDE?.trim().toLowerCase();
    return raw === "1" || raw === "true" || raw === "yes";
  }
  const raw = env.LAP_CAREGIVER_OVERRIDE?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "no") return false;
  return true;
}

/** Always off until legal gate signs — CI enforces. */
export function isLapKidOnboardingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.LAP_KID_ONBOARDING?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function isLapIllustratedWorldEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.LAP_ILLUSTRATED_WORLD?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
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
  const raw = env.LAP_GAME_FEEL?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}
