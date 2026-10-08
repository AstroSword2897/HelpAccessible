import { LAP_THEME_IDS, type LapThemeId } from "./themeRegistry";

/**
 * Cosmetic choices a child may make about their own world.
 *
 * Deliberately a closed set of preset values — never free text, so nothing a child types can
 * become stored personal data. These choices are decoration only: they never feed theme
 * resolution, content selection, difficulty, or any inference about the child. Nothing here is
 * derived from how the child plays; a choice exists only because the child explicitly picked it.
 *
 * Caregivers decide whether customization is available at all and which options are offered —
 * see PlaytimeSettings.customizationEnabled / allowedCustomizationIds.
 */
export type CustomizationValue = {
  id: string;
  label: string;
};

export type CustomizationOption = {
  id: string;
  locationId: LapThemeId;
  label: string;
  /** Which decor slot in the scene this option dresses. */
  slot: string;
  values: CustomizationValue[];
};

export const CUSTOMIZATION_OPTIONS: CustomizationOption[] = [
  {
    id: "train_station.banner",
    locationId: "train_station",
    label: "Station Banner",
    slot: "banner",
    values: [
      { id: "cream", label: "Cream" },
      { id: "teal", label: "Teal" },
      { id: "rose", label: "Rose" },
    ],
  },
  {
    id: "train_station.planter",
    locationId: "train_station",
    label: "Planter Flowers",
    slot: "planter",
    values: [
      { id: "red", label: "Red" },
      { id: "yellow", label: "Yellow" },
      { id: "white", label: "White" },
    ],
  },
  {
    id: "dino_dig.pennant",
    locationId: "dino_dig",
    label: "Camp Pennant",
    slot: "pennant",
    values: [
      { id: "red", label: "Red" },
      { id: "blue", label: "Blue" },
      { id: "yellow", label: "Yellow" },
    ],
  },
  {
    id: "dino_dig.crate_tag",
    locationId: "dino_dig",
    label: "Crate Tag",
    slot: "crate_tag",
    values: [
      { id: "green", label: "Green" },
      { id: "orange", label: "Orange" },
      { id: "purple", label: "Purple" },
    ],
  },
];

export const CUSTOMIZATION_OPTION_IDS: string[] = CUSTOMIZATION_OPTIONS.map((o) => o.id);

/** What the scene shows when a child has not chosen (or may not choose) — never random. */
export const DEFAULT_CUSTOMIZATION_CHOICES: Record<string, string> = Object.fromEntries(
  CUSTOMIZATION_OPTIONS.map((option) => [option.id, option.values[0].id]),
);

export function customizationOptionById(optionId: string): CustomizationOption | null {
  return CUSTOMIZATION_OPTIONS.find((option) => option.id === optionId) ?? null;
}

export function isCustomizationValueId(optionId: string, valueId: string): boolean {
  const option = customizationOptionById(optionId);
  return !!option && option.values.some((value) => value.id === valueId);
}

export function customizationOptionsForLocation(locationId: LapThemeId): CustomizationOption[] {
  return CUSTOMIZATION_OPTIONS.filter((option) => option.locationId === locationId);
}

/**
 * Pure, single-argument, deterministic: stored choices in, a complete choice map out.
 * Unknown or invalid stored values fall back to the option's default rather than throwing, so a
 * catalog edit can never leave a child's scene unrenderable.
 */
export function resolveCustomizationChoices(stored: unknown): Record<string, string> {
  const resolved: Record<string, string> = { ...DEFAULT_CUSTOMIZATION_CHOICES };
  if (stored == null || typeof stored !== "object") return resolved;
  const raw = stored as Record<string, unknown>;
  for (const option of CUSTOMIZATION_OPTIONS) {
    const value = raw[option.id];
    if (typeof value === "string" && isCustomizationValueId(option.id, value)) {
      resolved[option.id] = value;
    }
  }
  return resolved;
}

export function isLocationWithCustomization(locationId: string): locationId is LapThemeId {
  return (LAP_THEME_IDS as readonly string[]).includes(locationId);
}
