import { LAP_THEME_IDS, type LapThemeId } from "./themeRegistry";

export type WorldObjectKind = "object" | "decoration";

export type WorldObjectUnlock = {
  id: string;
  locationId: LapThemeId;
  kind: WorldObjectKind;
  /** Unlocked once that location's own activity count reaches this. */
  threshold: number;
};

/** Small, fixed, hand-authored catalog — not derived from any behavioral/clinical signal. */
export const WORLD_OBJECT_CATALOG: WorldObjectUnlock[] = [
  { id: "train_station.bench", locationId: "train_station", kind: "decoration", threshold: 1 },
  { id: "train_station.ticket_booth", locationId: "train_station", kind: "object", threshold: 2 },
  { id: "train_station.train_car", locationId: "train_station", kind: "object", threshold: 3 },
  { id: "dino_dig.flag", locationId: "dino_dig", kind: "decoration", threshold: 1 },
  { id: "dino_dig.fossil", locationId: "dino_dig", kind: "object", threshold: 2 },
];

/** Ticket's own example: "completing three activities may unlock a train car." */
export const DINO_DIG_UNLOCK_THRESHOLD = 3;

export type WorldStateCounts = Record<LapThemeId, number>;

export type ComputedWorldState = {
  unlockedLocationIds: LapThemeId[];
  unlockedObjectIds: string[];
};

function totalCount(countsByLocation: WorldStateCounts): number {
  return LAP_THEME_IDS.reduce((sum, id) => sum + (countsByLocation[id] ?? 0), 0);
}

/**
 * Pure, single-argument, deterministic. Input is a non-clinical per-location activity tally
 * (trial.themeId is documented elsewhere in this module as "analytics/skin only" — never
 * behavioral/clinical data). No theme-resolution, no IA/behavioral input.
 */
export function computeWorldState(countsByLocation: WorldStateCounts): ComputedWorldState {
  const unlockedLocationIds: LapThemeId[] = ["train_station"];
  if (totalCount(countsByLocation) >= DINO_DIG_UNLOCK_THRESHOLD) {
    unlockedLocationIds.push("dino_dig");
  }

  const unlockedObjectIds = WORLD_OBJECT_CATALOG.filter(
    (obj) => (countsByLocation[obj.locationId] ?? 0) >= obj.threshold,
  ).map((obj) => obj.id);

  return { unlockedLocationIds, unlockedObjectIds };
}
