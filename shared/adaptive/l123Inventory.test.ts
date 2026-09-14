import { describe, expect, it } from "vitest";
import {
  buildL123Inventory,
  inventoryDegradedForLevel,
  inventoryRowForLevel,
} from "./l123Inventory";

describe("Adaptive L1–3 inventory (AUX-124 / P6)", () => {
  it("documents distinct choiceLimitCap for levels 1–3", () => {
    const rows = buildL123Inventory();
    expect(rows).toHaveLength(3);
    // formula: clampChoiceLimit(5 - complexity) → L1=4, L2=3, L3=2
    expect(rows.map((r) => r.choiceLimitCap)).toEqual([4, 3, 2]);
    expect(rows.map((r) => r.presentationPacePreset)).toEqual([
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
    ]);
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
