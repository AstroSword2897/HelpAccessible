import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";

export type EnvironmentLayerName = "far" | "bg" | "mid" | "fg";

export const ENVIRONMENT_LAYER_NAMES: EnvironmentLayerName[] = ["far", "bg", "mid", "fg"];

export function environmentLayerAssetPath(locationId: LapThemeId, layer: EnvironmentLayerName): string {
  return `/assets/themes/${locationId}/environment/${layer}.svg`;
}

/** objectId is WORLD_OBJECT_CATALOG's `${locationId}.${name}` — only the name segment is the file. */
export function environmentObjectAssetPath(locationId: LapThemeId, objectId: string): string {
  const name = objectId.startsWith(`${locationId}.`) ? objectId.slice(locationId.length + 1) : objectId;
  return `/assets/themes/${locationId}/environment/objects/${name}.svg`;
}

/**
 * A customizable decoration (AU-PLAY-05): one file per slot/preset pair, so a child's choice is
 * an asset swap rather than a filter or a recolour of the baked scene layers.
 */
export function environmentDecorAssetPath(
  locationId: LapThemeId,
  slot: string,
  valueId: string,
): string {
  return `/assets/themes/${locationId}/environment/decor/${slot}-${valueId}.svg`;
}
