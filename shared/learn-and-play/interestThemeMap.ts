import { resolveLapTheme } from "./resolveLapTheme";
import type { LapThemeId, LapThemeOverride } from "./themeRegistry";

export type { LapThemeId, LapThemeOverride } from "./themeRegistry";
export { LAP_THEME_IDS } from "./themeRegistry";

/**
 * @deprecated Prefer resolveLapTheme. Thin wrapper for callers that still pass IA levels.
 * caregiverOverride: theme forces that theme; omit or pass undefined for auto fallthrough.
 */
export function defaultThemeFromInterests(
  iaIndependentLevels: number[],
  caregiverOverride?: LapThemeId,
): LapThemeId {
  const override: LapThemeOverride = caregiverOverride ?? "auto";
  return resolveLapTheme({
    override,
    kidPreference: null,
    iaIndependentLevels,
  }).themeId;
}
