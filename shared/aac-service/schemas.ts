import { z } from "zod";
import { aacBoardSchema, aacHotspotSchema } from "../communicationBoards/types";

export const aacErrorSchema = z
  .object({
    code: z.string().min(1),
    message: z.string(),
    requestId: z.string().min(1),
  })
  .strict();

export const aacRankableTileSchema = z
  .object({
    tileId: z.string().min(1).max(80),
    frequencyTier: z.enum(["daily", "sometimes", "rare"]),
  })
  .strict();

export const aacBoardResultSchema = aacBoardSchema.extend({
  tilesDeterministic: z.array(aacHotspotSchema),
  tilesRanked: z.array(aacHotspotSchema),
  rankingApplied: z.boolean(),
  modelVersion: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  fallbackReason: z.string().optional(),
});

export const aacBoardsResponseSchema = z
  .object({
    catalogVersion: z.string().min(1),
    boards: z.array(aacBoardResultSchema),
  })
  .strict();

export const aacTabletEventIngestSchema = z
  .object({
    childId: z.number().int().positive(),
    events: z
      .array(
        z.object({
          clientEventId: z.string().min(1).max(120),
          eventType: z.string().min(1),
          payload: z.record(z.string(), z.unknown()),
          occurredAt: z.string().min(1),
        }),
      )
      .min(1)
      .max(25),
  })
  .strict();

export const aacTabletEventIngestResponseSchema = z
  .object({
    accepted: z.number().int().nonnegative(),
    deduped: z.number().int().nonnegative(),
  })
  .strict();

export const aacTabletEventListQuerySchema = z
  .object({
    childId: z.coerce.number().int().positive(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    offset: z.coerce.number().int().min(0).optional(),
    eventType: z.string().min(1).optional(),
  })
  .strict();

export type AacBoardsResponse = z.infer<typeof aacBoardsResponseSchema>;
export type AacBoardResult = z.infer<typeof aacBoardResultSchema>;
export type AacError = z.infer<typeof aacErrorSchema>;
