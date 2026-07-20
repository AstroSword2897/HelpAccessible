import { z } from "zod";

export const aacFrequencyTierSchema = z.enum(["daily", "sometimes", "rare"]);
export type AacFrequencyTier = z.infer<typeof aacFrequencyTierSchema>;

export const aacOwningModuleSchema = z.enum(["communication", "crisis", "behavior", "health", "adaptive"]);
export type AacOwningModule = z.infer<typeof aacOwningModuleSchema>;

export const aacBoardLayoutSchema = z.enum(["image-hotspots", "tiles", "pain-composer", "spell"]);
export type AacBoardLayout = z.infer<typeof aacBoardLayoutSchema>;

export const aacTileKindSchema = z.enum(["phrase", "letter", "scale-point", "safety"]);
export type AacTileKind = z.infer<typeof aacTileKindSchema>;

export const aacRouteToSchema = z.enum(["crisis"]);
export type AacRouteTo = z.infer<typeof aacRouteToSchema>;

export const aacHotspotSchema = z.object({
  tileId: z.string().min(1).max(80),
  page: z.number().int().min(0).max(4),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
  label: z.string().min(1).max(120),
  speak: z.string().min(1).max(300),
  kind: aacTileKindSchema,
  routeTo: aacRouteToSchema.optional(),
  painCategory: z.enum(["location", "quality", "severity"]).optional(),
  adaptiveSignal: z.enum(["distress", "regulation"]).optional(),
});

export type AacHotspot = z.infer<typeof aacHotspotSchema>;

export const aacBoardPageSchema = z.object({
  path: z.string().min(1).optional(),
  label: z.string().min(1).max(80).optional(),
});

export type AacBoardPage = z.infer<typeof aacBoardPageSchema>;

export const aacBoardSchema = z.object({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(80),
  frequencyTier: aacFrequencyTierSchema,
  owningModule: aacOwningModuleSchema,
  layout: aacBoardLayoutSchema,
  pages: z.array(aacBoardPageSchema).min(1),
  hotspots: z.array(aacHotspotSchema),
});

export type AacBoard = z.infer<typeof aacBoardSchema>;

export const FREQUENCY_TIER_LABELS: Record<AacFrequencyTier, string> = {
  daily: "Most of the time",
  sometimes: "Sometimes",
  rare: "Once in a while",
};

export const communicationTapPayloadSchema = z.object({
  boardId: z.string().min(1).max(40),
  tileId: z.string().min(1).max(80),
  page: z.number().int().min(0).max(4).optional(),
  text: z.string().min(1).max(300),
  kind: aacTileKindSchema,
  intent: z.enum(["need", "distress", "refusal", "help"]).optional(),
  painComposition: z
    .object({
      location: z.string().optional(),
      quality: z.string().optional(),
      severity: z.string().optional(),
    })
    .optional(),
});

export type CommunicationTapPayload = z.infer<typeof communicationTapPayloadSchema>;

export const childSafetySignalBodySchema = z.object({
  childId: z.coerce.number().int().positive().optional(),
  boardId: z.string().min(1).max(40),
  tileId: z.string().min(1).max(80),
});

export type ChildSafetySignalBody = z.infer<typeof childSafetySignalBodySchema>;
