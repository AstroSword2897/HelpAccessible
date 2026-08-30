import { z } from "zod";

export const predictTilesRequestSchema = z
  .object({
    childId: z.number().int().positive(),
    boardId: z.string().min(1).max(40),
    prevTileId: z.string().min(1).max(80).optional(),
    candidateTileIds: z.array(z.string().min(1).max(80)).min(1),
    modelVersion: z.string().min(1).optional(),
  })
  .strict();

export const predictTilesResponseSchema = z
  .object({
    rankedTileIds: z.array(z.string().min(1).max(80)),
    confidence: z.number().min(0).max(1),
    modelVersion: z.string().min(1),
    featureSnapshotHash: z.string().min(1),
    fallbackReason: z.string().optional(),
  })
  .strict();

export const predictSymbolsRequestSchema = z
  .object({
    childId: z.number().int().positive(),
    contextTagIds: z.array(z.string()),
    candidateSymbolIds: z.array(z.string().min(1)).min(1),
    recency: z
      .array(z.object({ symbolId: z.string(), recencyScore: z.number() }).strict())
      .optional(),
    modelVersion: z.string().min(1).optional(),
  })
  .strict();

export const predictSymbolsResponseSchema = z
  .object({
    rankedSymbolIds: z.array(z.string().min(1)),
    confidence: z.number().min(0).max(1),
    modelVersion: z.string().min(1),
    fallbackReason: z.string().optional(),
  })
  .strict();

export type PredictTilesRequest = z.infer<typeof predictTilesRequestSchema>;
export type PredictTilesResponse = z.infer<typeof predictTilesResponseSchema>;
export type PredictSymbolsRequest = z.infer<typeof predictSymbolsRequestSchema>;
export type PredictSymbolsResponse = z.infer<typeof predictSymbolsResponseSchema>;
