import { describe, expect, it } from "vitest";
import {
  buildL123Inventory,
  inventoryDegradedForLevel,
  inventoryRowForLevel,
} from "./l123Inventory";

describe("Adaptive L1–3 inventory (AUX-124 / P6)", () => {
  it("maps low, moderate, and high support to progressively simpler UI", () => {
    const rows = buildL123Inventory();
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.recommendedComplexity)).toEqual([3, 2, 1]);
    expect(rows.map((r) => r.choiceLimitCap)).toEqual([4, 3, 2]);
    expect(rows.map((r) => r.maxSimultaneousChoices)).toEqual([4, 3, 2]);
    expect(rows.map((r) => r.presentationPacePreset)).toEqual([1, 2 / 3, 1 / 3]);
    expect(new Set(rows.map((r) => r.choiceLimitCap)).size).toBe(3);
  });

  it.each([1, 2, 3] as const)("level %i keeps Talk/communicate available", (level) => {
    const row = inventoryRowForLevel(level);
    expect(row.communicateAvailable).toBe(true);
  });

  it.each([1, 2, 3] as const)(
    "level %i degraded MINIMAL_OVERLOAD keeps communicationAlwaysAvailable",
    (level) => {
      const degraded = inventoryDegradedForLevel(level);
      expect(degraded.communicationAlwaysAvailable).toBe(true);
      expect(degraded.communicateInAllowed).toBe(true);
    },
  );
});
