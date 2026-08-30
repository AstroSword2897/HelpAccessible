import { describe, expect, it } from "vitest";
import { rankAacShadowSlots as fromShared } from "./ranking";
import { rankAacShadowSlots as fromServer } from "../../../../server/play-comm/shadowRank";
import { AAC_SHADOW_MAX_SLOTS } from "./ranking";

const GOLDEN_INPUT = {
  contextTagIds: ["support"],
  recency: [
    { symbolId: "help", recencyScore: 1 },
    { symbolId: "show", recencyScore: 0.8 },
    { symbolId: "play", recencyScore: 0.55 },
    { symbolId: "not_that", recencyScore: 0.4 },
  ],
} as const;

describe("ranking.golden", () => {
  it("proves client/server identity: same function reference", () => {
    expect(fromServer).toBe(fromShared);
  });

  it("proves client/server identity: same ranked ids", () => {
    const sharedIds = fromShared({
      contextTagIds: [...GOLDEN_INPUT.contextTagIds],
      recency: [...GOLDEN_INPUT.recency],
    }).map((s) => s.id);
    const serverIds = fromServer({
      contextTagIds: [...GOLDEN_INPUT.contextTagIds],
      recency: [...GOLDEN_INPUT.recency],
    }).map((s) => s.id);
    expect(sharedIds).toEqual(serverIds);
    expect(sharedIds).toHaveLength(AAC_SHADOW_MAX_SLOTS);
  });

  it("does not accept adaptive state vector fields as ranking inputs", () => {
    const fn = fromShared.toString();
    expect(fn).not.toMatch(/adaptive/i);
    expect(fn).not.toMatch(/\bml\b/i);
  });
});
