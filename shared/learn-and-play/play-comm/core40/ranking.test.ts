import { describe, expect, it } from "vitest";
import { CORE40_CATALOG, CORE40_COUNT, rankAacShadowSlots, AAC_SHADOW_MAX_SLOTS } from "./index";

describe("core40", () => {
  it("exposes exactly 40 symbols", () => {
    expect(CORE40_COUNT).toBe(40);
    expect(CORE40_CATALOG).toHaveLength(40);
  });

  it("ranks at most 6 shadow slots deterministically", () => {
    const a = rankAacShadowSlots({ contextTagIds: ["support"] });
    const b = rankAacShadowSlots({ contextTagIds: ["support"] });
    expect(a).toHaveLength(AAC_SHADOW_MAX_SLOTS);
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id));
  });
});
