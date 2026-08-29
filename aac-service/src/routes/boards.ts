import type { Request, Response } from "express";
import { AAC_BOARD_CATALOG } from "@shared/communicationBoards";
import { AAC_CATALOG_VERSION } from "@shared/aac-service/catalogVersion";
import { reorderTilesWithinTiers, type RankableTile } from "@shared/aac-service/reorderTiles";
import { aacBoardsResponseSchema } from "@shared/aac-service/schemas";
import { predictTiles } from "../inferenceClient";
import { requestIdOf } from "../http";
import { logger } from "../log";

const THRESHOLD = Number(process.env.INFERENCE_CONFIDENCE_THRESHOLD ?? "0.55");

type Hotspot = (typeof AAC_BOARD_CATALOG)[number]["hotspots"][number];

function asRankable(boardId: string, hotspot: Hotspot, tier: RankableTile["frequencyTier"]): RankableTile & Hotspot {
  return { ...hotspot, tileId: hotspot.tileId, frequencyTier: tier };
}

export function boardsHandler() {
  return async (req: Request, res: Response): Promise<void> => {
    const childId = Number(req.query.childId ?? req.header("x-child-id") ?? 0);
    const prevTileId = typeof req.query.prevTileId === "string" ? req.query.prevTileId : undefined;

    const boards = [];
    for (const board of AAC_BOARD_CATALOG) {
      const deterministic = board.hotspots;
      const candidates = deterministic.map((h) => asRankable(board.id, h, board.frequencyTier));
      let ranked = deterministic;
      let rankingApplied = false;
      let modelVersion: string | undefined;
      let confidence: number | undefined;
      let fallbackReason: string | undefined;
      let tierViolations: string[] = [];

      if (childId > 0) {
        const inference = await predictTiles({
          childId,
          boardId: board.id,
          prevTileId,
          candidateTileIds: candidates.map((t) => t.tileId),
        });
        if (inference.ok) {
          const result = reorderTilesWithinTiers({
            tiles: candidates,
            rankedTileIds: inference.rankedTileIds,
            confidence: inference.confidence,
            threshold: THRESHOLD,
          });
          rankingApplied = result.rankingApplied;
          fallbackReason = result.fallbackReason;
          tierViolations = result.tierViolations;
          confidence = inference.confidence;
          modelVersion = inference.modelVersion;
          if (result.rankingApplied) {
            const byId = new Map(deterministic.map((h) => [h.tileId, h]));
            ranked = result.tiles.map((t) => byId.get(t.tileId)).filter(Boolean) as typeof deterministic;
          }
          if (tierViolations.length) {
            logger.error(
              { event_type: "aac_tier_integrity_violation", boardId: board.id, count: tierViolations.length },
              "tier integrity violation",
            );
          }
        } else {
          fallbackReason = inference.reason;
        }
      }

      boards.push({
        ...board,
        tilesDeterministic: deterministic,
        tilesRanked: ranked,
        rankingApplied,
        modelVersion,
        confidence,
        fallbackReason,
      });
    }

    const payload = { catalogVersion: AAC_CATALOG_VERSION, boards };
    const parsed = aacBoardsResponseSchema.safeParse(payload);
    if (!parsed.success) {
      res.status(500).json({
        code: "internal_error",
        message: "board contract mismatch",
        requestId: requestIdOf(req),
      });
      return;
    }
    res.status(200).json(parsed.data);
  };
}
