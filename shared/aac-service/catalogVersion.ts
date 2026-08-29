import { AAC_BOARD_CATALOG } from "../communicationBoards/catalog";

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function computeCatalogVersion(catalog = AAC_BOARD_CATALOG): string {
  const payload = catalog
    .map((b) => `${b.id}:${b.frequencyTier}:${b.hotspots.map((h) => h.tileId).join(",")}`)
    .join("|");
  return fnv1a(payload);
}

export const AAC_CATALOG_VERSION = computeCatalogVersion();
