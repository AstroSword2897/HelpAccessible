import type { LapThemeId } from "./themeRegistry";
import { LAP_THEME_IDS } from "./themeRegistry";
import type { DomainId } from "./taxonomy";

export type LayerName = "far" | "bg" | "mid" | "character" | "fg";

export const LAYER_NAMES: LayerName[] = ["far", "bg", "mid", "character", "fg"];

export const PRIORITY_SCENE_DOMAINS: DomainId[] = [
  "communication",
  "social",
  "play_leisure",
];

/** Canonical asset paths. Missing files are omitted at render time (CSS fallback). */
export function layerAssetPath(themeId: LapThemeId, layer: LayerName): string {
  return `/assets/themes/${themeId}/layers/${layer}.svg`;
}

export function themeBackgroundPath(themeId: LapThemeId): string {
  return `/assets/themes/${themeId}/background.svg`;
}

export function characterPosePath(
  themeId: LapThemeId,
  pose: "idle" | "look" | "point" | "success",
): string {
  return `/assets/themes/${themeId}/character/${pose}.svg`;
}

export function stepAssetPath(themeId: LapThemeId, step: number): string {
  return `/assets/themes/${themeId}/steps/${step}.svg`;
}

export function domainMidPath(themeId: LapThemeId, domainId: DomainId): string {
  return `/assets/themes/${themeId}/scenes/${domainId}/mid.svg`;
}

export type SceneLayerSet = Partial<Record<LayerName, string>>;

/** Paths that must exist for CI (placeholders OK until contractor packs). */
export function requiredAssetPaths(themeId: LapThemeId): string[] {
  const paths = [
    themeBackgroundPath(themeId),
    stepAssetPath(themeId, 1),
    stepAssetPath(themeId, 2),
    ...LAYER_NAMES.map((l) => layerAssetPath(themeId, l)),
    ...(["idle", "look", "point", "success"] as const).map((p) =>
      characterPosePath(themeId, p),
    ),
  ];
  for (const d of PRIORITY_SCENE_DOMAINS) {
    paths.push(domainMidPath(themeId, d));
  }
  return paths;
}

export function allRequiredAssetPaths(): string[] {
  return LAP_THEME_IDS.flatMap(requiredAssetPaths);
}

export type { DomainId };
