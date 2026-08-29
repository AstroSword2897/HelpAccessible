import { describe, expect, it } from "vitest";
import { AAC_CATALOG_VERSION } from "./catalogVersion";
import { aacBoardsResponseSchema } from "./schemas";
import { AAC_BOARD_CATALOG } from "../communicationBoards/catalog";

describe("aac boards contract", () => {
  it("accepts dual-order catalog payload", () => {
    const parsed = aacBoardsResponseSchema.safeParse({
      catalogVersion: AAC_CATALOG_VERSION,
      boards: AAC_BOARD_CATALOG.slice(0, 1).map((board) => ({
        ...board,
        tilesDeterministic: board.hotspots,
        tilesRanked: board.hotspots,
        rankingApplied: false,
      })),
    });
    expect(parsed.success).toBe(true);
  });
});
