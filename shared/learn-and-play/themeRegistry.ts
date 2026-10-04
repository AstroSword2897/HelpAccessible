export const LAP_THEME_IDS = ["train_station", "dino_dig"] as const;
export type LapThemeId = (typeof LAP_THEME_IDS)[number];
export type LapThemeOverride = "auto" | LapThemeId;
export type LapThemeResolutionSource =
  | "override"
  | "kid_preference"
  | "ia_affinity"
  | "default"
  /** The resolver's pick was not in the caregiver's allowed worlds (AU-PLAY-02). */
  | "allowed_worlds";

export const FALLBACK_THEME_ID: LapThemeId = "train_station";

/** v1 product rule: independent IA ≥ this → dino_dig. Tunable — change const + unit tests. */
export const IA_AFFINITY_INDEPENDENT_THRESHOLD = 2;

export function isLapThemeId(value: unknown): value is LapThemeId {
  return typeof value === "string" && (LAP_THEME_IDS as readonly string[]).includes(value);
}

/** Untrusted input (persisted payloads, query params, API bodies) -> a valid theme. */
export function coerceLapThemeId(value: unknown): LapThemeId {
  return isLapThemeId(value) ? value : FALLBACK_THEME_ID;
}

export function themeLabel(id: LapThemeId): string {
  switch (id) {
    case "train_station":
      return "Train Station";
    case "dino_dig":
      return "Dino Dig";
  }
}
