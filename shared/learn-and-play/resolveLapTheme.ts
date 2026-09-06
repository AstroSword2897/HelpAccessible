import {
  FALLBACK_THEME_ID,
  IA_AFFINITY_INDEPENDENT_THRESHOLD,
  type LapThemeId,
  type LapThemeOverride,
  type LapThemeResolutionSource,
} from "./themeRegistry";

export type ResolveLapThemeInput = {
  override: LapThemeOverride;
  kidPreference: LapThemeId | null;
  iaIndependentLevels: number[];
};

export type ResolvedLapTheme = {
  themeId: LapThemeId;
  source: LapThemeResolutionSource;
};

export function resolveLapTheme(input: ResolveLapThemeInput): ResolvedLapTheme {
  if (input.override !== "auto") {
    return { themeId: input.override, source: "override" };
  }
  if (input.kidPreference != null) {
    return { themeId: input.kidPreference, source: "kid_preference" };
  }
  if (
    input.iaIndependentLevels.some(
      (level) => level >= IA_AFFINITY_INDEPENDENT_THRESHOLD,
    )
  ) {
    return { themeId: "dino_dig", source: "ia_affinity" };
  }
  return { themeId: FALLBACK_THEME_ID, source: "default" };
}
