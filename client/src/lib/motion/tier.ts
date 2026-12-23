/**
 * Intensity tier (docs/UI_REFRESH.md). One tier decides how lively a screen is; the most restrictive
 * signal wins. Inputs are existing settings only: OS reduced motion, Playtime Quiet Mode (Playtime
 * callers), the child profile theme, and Playtime sensoryIntensity (null when Playtime is unavailable).
 */
export type MotionTier = "calm" | "standard" | "lively";

export type SensoryIntensity = "calm" | "standard" | "high";

export interface MotionTierInputs {
  prefersReducedMotion: boolean;
  quietMode: boolean;
  profileTheme: string | null | undefined;
  sensoryIntensity: SensoryIntensity | null | undefined;
}

export function resolveMotionTier(inputs: MotionTierInputs): MotionTier {
  const forcesCalm =
    inputs.prefersReducedMotion ||
    inputs.quietMode ||
    inputs.profileTheme === "calm" ||
    inputs.sensoryIntensity === "calm";
  if (forcesCalm) return "calm";
  return inputs.sensoryIntensity === "high" ? "lively" : "standard";
}
