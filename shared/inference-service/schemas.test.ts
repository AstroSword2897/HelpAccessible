import { describe, expect, it } from "vitest";
import { predictTilesRequestSchema, predictTilesResponseSchema } from "./schemas";

describe("inference contracts", () => {
  it("parses a predict tiles request and response", () => {
    expect(
      predictTilesRequestSchema.safeParse({
        childId: 1,
        boardId: "daily-activities",
        candidateTileIds: ["eat"],
      }).success,
    ).toBe(true);
    expect(
      predictTilesResponseSchema.safeParse({
        rankedTileIds: ["eat"],
        confidence: 0.7,
        modelVersion: "v1",
        featureSnapshotHash: "abc",
      }).success,
    ).toBe(true);
  });
});
