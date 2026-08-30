import { describe, expect, it } from "vitest";
import {
  findTierViolations,
  reorderTilesWithinTiers,
  type RankableTile,
} from "./reorderTiles";

function tile(tileId: string, frequencyTier: RankableTile["frequencyTier"]): RankableTile {
  return { tileId, frequencyTier };
}

const daily = [tile("eat", "daily"), tile("drink", "daily"), tile("help", "daily")];
const mixed = [
  tile("eat", "daily"),
  tile("drink", "daily"),
  tile("wait", "sometimes"),
  tile("later", "sometimes"),
  tile("icu-call", "rare"),
];

describe("reorderTilesWithinTiers", () => {
  it("returns empty candidates without applying ranking", () => {
    const result = reorderTilesWithinTiers({
      tiles: [],
      rankedTileIds: ["eat"],
      confidence: 1,
      threshold: 0.55,
    });
    expect(result).toEqual({
      tiles: [],
      rankingApplied: false,
      fallbackReason: "empty_candidates",
      tierViolations: [],
    });
  });

  it("keeps catalog order when confidence is below threshold", () => {
    const result = reorderTilesWithinTiers({
      tiles: daily,
      rankedTileIds: ["help", "drink", "eat"],
      confidence: 0.54,
      threshold: 0.55,
    });
    expect(result.rankingApplied).toBe(false);
    expect(result.fallbackReason).toBe("low_confidence");
    expect(result.tiles.map((t) => t.tileId)).toEqual(["eat", "drink", "help"]);
  });

  it("applies ranking when confidence equals threshold", () => {
    const result = reorderTilesWithinTiers({
      tiles: daily,
      rankedTileIds: ["help", "drink", "eat"],
      confidence: 0.55,
      threshold: 0.55,
    });
    expect(result.rankingApplied).toBe(true);
    expect(result.tiles.map((t) => t.tileId)).toEqual(["help", "drink", "eat"]);
  });

  it("reorders only within each frequency tier", () => {
    const result = reorderTilesWithinTiers({
      tiles: mixed,
      rankedTileIds: ["drink", "eat", "later", "wait", "icu-call"],
      confidence: 0.9,
      threshold: 0.55,
    });
    expect(result.rankingApplied).toBe(true);
    expect(result.tiles.map((t) => t.tileId)).toEqual([
      "drink",
      "eat",
      "later",
      "wait",
      "icu-call",
    ]);
    expect(result.tiles.map((t) => t.frequencyTier)).toEqual([
      "daily",
      "daily",
      "sometimes",
      "sometimes",
      "rare",
    ]);
  });

  it("appends unranked tiles in catalog order at the end of their tier", () => {
    const result = reorderTilesWithinTiers({
      tiles: daily,
      rankedTileIds: ["help"],
      confidence: 0.8,
      threshold: 0.55,
    });
    expect(result.tiles.map((t) => t.tileId)).toEqual(["help", "eat", "drink"]);
  });

  it("ignores ranked ids that are not on the board", () => {
    const result = reorderTilesWithinTiers({
      tiles: daily,
      rankedTileIds: ["off-board", "drink", "eat", "help"],
      confidence: 0.8,
      threshold: 0.55,
    });
    expect(result.tiles.map((t) => t.tileId)).toEqual(["drink", "eat", "help"]);
    expect(result.tiles.some((t) => t.tileId === "off-board")).toBe(false);
  });

  it("falls back when a ranking would move a tile across tiers", () => {
    const crossing = ["wait", "eat", "drink", "later", "icu-call"];
    const result = reorderTilesWithinTiers({
      tiles: mixed,
      rankedTileIds: crossing,
      confidence: 0.99,
      threshold: 0.55,
    });
    expect(result.rankingApplied).toBe(false);
    expect(result.fallbackReason).toBe("tier_violation");
    expect(result.tierViolations.length).toBeGreaterThan(0);
    expect(result.tiles.map((t) => t.tileId)).toEqual(mixed.map((t) => t.tileId));
  });

  it("handles partial overlap without inventing tiles", () => {
    const result = reorderTilesWithinTiers({
      tiles: daily,
      rankedTileIds: ["drink"],
      confidence: 1,
      threshold: 0,
    });
    expect(new Set(result.tiles.map((t) => t.tileId))).toEqual(new Set(["eat", "drink", "help"]));
    expect(result.tiles).toHaveLength(3);
  });
});

describe("findTierViolations", () => {
  it("is empty when ranks stay inside each tier group", () => {
    expect(findTierViolations(mixed, ["drink", "eat", "later", "wait", "icu-call"])).toEqual([]);
  });

  it("reports a violation when a sometimes tile is proposed for a daily slot", () => {
    const v = findTierViolations(mixed, ["wait", "eat", "drink", "later", "icu-call"]);
    expect(v.length).toBeGreaterThan(0);
    expect(v[0]).toContain("wait");
  });
});
