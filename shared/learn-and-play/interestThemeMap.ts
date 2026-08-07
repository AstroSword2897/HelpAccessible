export type LapThemeId = "train_station" | "dino_dig" | "default";

export const LAP_THEME_IDS: LapThemeId[] = ["train_station", "dino_dig", "default"];

/** Auto-default theme from Interests & Affinities independence. */
export function defaultThemeFromInterests(
  iaIndependentLevels: number[],
  caregiverOverride?: LapThemeId,
): LapThemeId {
  if (caregiverOverride) return caregiverOverride;
  if (iaIndependentLevels.some((level) => level >= 2)) return "dino_dig";
  return "train_station";
}
