import type { DomainId } from "./taxonomy";
import type { LapThemeId } from "./themeRegistry";
import {
  domainMidPath,
  layerAssetPath,
  PRIORITY_SCENE_DOMAINS,
  type LayerName,
  type SceneLayerSet,
} from "./assetRegistry";

export const PRIORITY_DOMAINS = PRIORITY_SCENE_DOMAINS;

/**
 * themeId + domainId → layer set. Missing domain uses theme default layers.
 */
export function resolveSceneLayers(
  themeId: LapThemeId,
  domainId?: DomainId,
): SceneLayerSet {
  const base: SceneLayerSet = {
    far: layerAssetPath(themeId, "far"),
    bg: layerAssetPath(themeId, "bg"),
    mid: layerAssetPath(themeId, "mid"),
    character: layerAssetPath(themeId, "character"),
    fg: layerAssetPath(themeId, "fg"),
  };

  if (domainId && PRIORITY_DOMAINS.includes(domainId)) {
    return {
      ...base,
      mid: domainMidPath(themeId, domainId),
    };
  }
  return base;
}

export function isPriorityDomain(domainId: DomainId): boolean {
  return PRIORITY_DOMAINS.includes(domainId);
}

export type { LayerName };
