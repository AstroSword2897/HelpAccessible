import type { LapThemeId } from "./themeRegistry";

export type ProgressionItemKind = "structure" | "vehicle" | "destination" | "fossil" | "area";

/**
 * One collectible thing a child can add to their world.
 *
 * `earnedBy` names the single explicit product interaction that earns it — a specific hotspot
 * and a specific variant of that hotspot. Never a count, a threshold, a score, or whether the
 * child got the activity right: finishing the interaction is what earns the item. That rule is
 * what keeps progression free of clinical data. The progression route added later in this stack
 * (registerPlaytimeWorldStateRoutes) accepts only an item id, never a result, and its tests assert
 * that (registerPlaytimeWorldStateRoutes.progression.test.ts).
 *
 * The server can't see the interaction itself: the device reports which item it earned, and the
 * route checks only that the item exists and its location is playable. That's acceptable because
 * collectibles are cosmetic and decide nothing, but it means `earnedBy` is enforced on the device.
 */
export type ProgressionItem = {
  id: string;
  locationId: LapThemeId;
  collectionId: string;
  kind: ProgressionItemKind;
  label: string;
  earnedBy: { hotspotId: string; variantIndex: number };
};

export type ProgressionCollection = {
  id: string;
  locationId: LapThemeId;
  label: string;
};

export const PROGRESSION_COLLECTIONS: ProgressionCollection[] = [
  { id: "train_station.station_build", locationId: "train_station", label: "Station Build" },
  { id: "train_station.train_cars", locationId: "train_station", label: "Train Cars" },
  { id: "train_station.destinations", locationId: "train_station", label: "Destinations" },
  { id: "dino_dig.museum", locationId: "dino_dig", label: "Fossil Museum" },
  { id: "dino_dig.areas", locationId: "dino_dig", label: "Dig Areas" },
];

/** Small, fixed, hand-authored catalog — pure product content, no behavioural input. */
export const PROGRESSION_CATALOG: ProgressionItem[] = [
  // Train Station — working the departure board builds the station out.
  {
    id: "train_station.platform_canopy",
    locationId: "train_station",
    collectionId: "train_station.station_build",
    kind: "structure",
    label: "Platform Canopy",
    earnedBy: { hotspotId: "departure_board", variantIndex: 0 },
  },
  {
    id: "train_station.station_clock",
    locationId: "train_station",
    collectionId: "train_station.station_build",
    kind: "structure",
    label: "Station Clock",
    earnedBy: { hotspotId: "departure_board", variantIndex: 1 },
  },
  {
    id: "train_station.signboard",
    locationId: "train_station",
    collectionId: "train_station.station_build",
    kind: "structure",
    label: "Departure Signboard",
    earnedBy: { hotspotId: "departure_board", variantIndex: 2 },
  },

  // Train Station — learning to board adds carriages to the train.
  {
    id: "train_station.passenger_car",
    locationId: "train_station",
    collectionId: "train_station.train_cars",
    kind: "vehicle",
    label: "Passenger Car",
    earnedBy: { hotspotId: "board_the_train", variantIndex: 0 },
  },
  {
    id: "train_station.dining_car",
    locationId: "train_station",
    collectionId: "train_station.train_cars",
    kind: "vehicle",
    label: "Dining Car",
    earnedBy: { hotspotId: "board_the_train", variantIndex: 1 },
  },
  {
    id: "train_station.observation_car",
    locationId: "train_station",
    collectionId: "train_station.train_cars",
    kind: "vehicle",
    label: "Observation Car",
    earnedBy: { hotspotId: "board_the_train", variantIndex: 2 },
  },

  // Train Station — buying tickets opens places the train can go.
  {
    id: "train_station.mountain_village",
    locationId: "train_station",
    collectionId: "train_station.destinations",
    kind: "destination",
    label: "Mountain Village",
    earnedBy: { hotspotId: "ticket_booth", variantIndex: 0 },
  },
  {
    id: "train_station.seaside_town",
    locationId: "train_station",
    collectionId: "train_station.destinations",
    kind: "destination",
    label: "Seaside Town",
    earnedBy: { hotspotId: "ticket_booth", variantIndex: 1 },
  },
  {
    id: "train_station.forest_halt",
    locationId: "train_station",
    collectionId: "train_station.destinations",
    kind: "destination",
    label: "Forest Halt",
    earnedBy: { hotspotId: "ticket_booth", variantIndex: 2 },
  },

  // Dino Dig — every dig turns up one specific find for the museum.
  {
    id: "dino_dig.ammonite",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Ammonite",
    earnedBy: { hotspotId: "dig_site_a", variantIndex: 0 },
  },
  {
    id: "dino_dig.dinosaur_tooth",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Dinosaur Tooth",
    earnedBy: { hotspotId: "dig_site_a", variantIndex: 1 },
  },
  {
    id: "dino_dig.claw_print",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Claw Print",
    earnedBy: { hotspotId: "dig_site_a", variantIndex: 2 },
  },
  {
    id: "dino_dig.quartz_rock",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Quartz Rock",
    earnedBy: { hotspotId: "dig_site_b", variantIndex: 0 },
  },
  {
    id: "dino_dig.tiny_crystal",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Tiny Crystal",
    earnedBy: { hotspotId: "dig_site_b", variantIndex: 1 },
  },
  {
    id: "dino_dig.sea_shell",
    locationId: "dino_dig",
    collectionId: "dino_dig.museum",
    kind: "fossil",
    label: "Sea Shell",
    earnedBy: { hotspotId: "dig_site_b", variantIndex: 2 },
  },

  // Dino Dig — sorting finds opens the next patch of ground to work.
  {
    id: "dino_dig.riverbed_dig",
    locationId: "dino_dig",
    collectionId: "dino_dig.areas",
    kind: "area",
    label: "Riverbed Dig",
    earnedBy: { hotspotId: "sifting_tray", variantIndex: 0 },
  },
  {
    id: "dino_dig.cliffside_dig",
    locationId: "dino_dig",
    collectionId: "dino_dig.areas",
    kind: "area",
    label: "Cliffside Dig",
    earnedBy: { hotspotId: "sifting_tray", variantIndex: 1 },
  },
  {
    id: "dino_dig.canyon_dig",
    locationId: "dino_dig",
    collectionId: "dino_dig.areas",
    kind: "area",
    label: "Canyon Dig",
    earnedBy: { hotspotId: "sifting_tray", variantIndex: 2 },
  },
];

export function isProgressionItemId(value: unknown): value is string {
  return typeof value === "string" && PROGRESSION_CATALOG.some((item) => item.id === value);
}

export function progressionItemById(itemId: string): ProgressionItem | null {
  return PROGRESSION_CATALOG.find((item) => item.id === itemId) ?? null;
}

/**
 * Which item — if any — a completed interaction earns. Takes the interaction's identity only:
 * no result, no correctness, no help level, nothing a child could be judged on.
 */
export function itemForInteraction(
  locationId: LapThemeId,
  hotspotId: string,
  variantIndex: number,
): ProgressionItem | null {
  return (
    PROGRESSION_CATALOG.find(
      (item) =>
        item.locationId === locationId &&
        item.earnedBy.hotspotId === hotspotId &&
        item.earnedBy.variantIndex === variantIndex,
    ) ?? null
  );
}

export type CollectionView = {
  id: string;
  locationId: LapThemeId;
  label: string;
  items: Array<{ id: string; label: string; kind: ProgressionItemKind; earned: boolean }>;
};

/**
 * Pure, single-argument, deterministic. Shows every item in the catalog, earned or not, so a
 * collection reads as "here is what lives here" rather than a score to chase.
 */
export function computeCollections(earnedItemIds: string[]): CollectionView[] {
  const earned = new Set(earnedItemIds);
  return PROGRESSION_COLLECTIONS.map((collection) => ({
    id: collection.id,
    locationId: collection.locationId,
    label: collection.label,
    items: PROGRESSION_CATALOG.filter((item) => item.collectionId === collection.id).map((item) => ({
      id: item.id,
      label: item.label,
      kind: item.kind,
      earned: earned.has(item.id),
    })),
  }));
}
