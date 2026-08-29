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

  it("hard-codes maxSlots at 6", () => {
    expect(AAC_SHADOW_MAX_SLOTS).toBe(6);
    expect(rankAacShadowSlots({ contextTagIds: [] })).toHaveLength(6);
  });

  it("cannot be pushed past 6 slots by any caller input", () => {
    const overrides = [
      { contextTagIds: CORE40_CATALOG.flatMap((s) => s.tags) },
      { contextTagIds: [], recency: CORE40_CATALOG.map((s) => ({ symbolId: s.id, recencyScore: 99 })) },
      { contextTagIds: [], symbolIdAllowlist: CORE40_CATALOG.map((s) => s.id) },
      { contextTagIds: [], maxSlots: 40 } as unknown as { contextTagIds: string[] },
    ];
    for (const input of overrides) {
      expect(rankAacShadowSlots(input).length).toBeLessThanOrEqual(AAC_SHADOW_MAX_SLOTS);
    }
  });

  it("scores by wRecency * recencyInContext + wCore * corePriorityTable only", () => {
    const source = rankAacShadowSlots.toString();
    expect(source).toMatch(/AAC_SHADOW_W_RECENCY|wRecency/);
    expect(source).toMatch(/AAC_SHADOW_W_CORE|wCore/);
    expect(source).not.toMatch(/fetch|http|model|predict|embedding/i);
  });
});
