import { z } from "zod";

export const skippedEventSchema = z.object({
  source: z.enum(["abc", "tablet"]),
  eventId: z.union([z.number(), z.string()]),
  reason: z.literal("invalid_timestamp"),
  rawOccurredAt: z.unknown(),
});
