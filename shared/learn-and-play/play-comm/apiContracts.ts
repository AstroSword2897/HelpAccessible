import { z } from "zod";
import { HELP_ME_SAY_MORE_EVENT_PREFIX } from "./helpMeSayMore";
import {
  communicationOutputModeSchema,
  messageSegmentSchema,
} from "./schemas";
import {
  functionalSupportEventSchema,
  partnerResponseEventSchema,
  repairActionUsedEventSchema,
} from "./events";
import { functionalSupportPlanSchema } from "./functionalSupport/planSchema";
import { AAC_SHADOW_MAX_SLOTS } from "./aac-shadow";

const childIdSchema = z.coerce.number().int().positive();

export const playCommDraftInputSchema = z
  .object({
    id: z.string().min(1).max(128).optional(),
    childId: childIdSchema,
    sessionId: z.string().min(1).max(128),
    deviceId: z.string().min(1).max(128),
    segments: z.array(messageSegmentSchema).max(50),
    outputMode: communicationOutputModeSchema.default("both"),
  })
  .strict();

export const playCommSendInputSchema = z.object({}).strict();

export const playCommAacShadowQuerySchema = z.object({
  childId: childIdSchema,
  context: z.string().max(500).optional(),
});

export const playCommAacExpansionsQuerySchema = z.object({
  childId: childIdSchema,
  seg: z.string().max(2000).optional(),
  context: z.string().max(128).optional(),
});

export const playCommSupportPlanWriteInputSchema = z
  .object({
    selection: z.enum(["explicit_child_selection", "explicit_partner_selection"]),
    plan: functionalSupportPlanSchema.extend({
      id: z.string().min(1).max(128).optional(),
      childId: z.union([z.string().min(1).max(64), childIdSchema]),
    }),
  })
  .strict();

export const playCommSupportPlansQuerySchema = z.object({
  childId: childIdSchema.optional(),
});

export const playCommDraftResponseSchema = z
  .object({
    id: z.string().min(1).max(128),
    childId: z.string().min(1).max(64),
    sessionId: z.string().min(1).max(128),
    deviceId: z.string().min(1).max(128),
    segments: z.array(messageSegmentSchema).max(50),
    childConfirmed: z.boolean(),
    outputMode: communicationOutputModeSchema,
    createdAt: z.string().min(1),
    status: z.enum(["draft", "sent"]),
  })
  .strict();

export const playCommAacShadowResponseSchema = z.object({
  childId: z.number().int().positive(),
  maxSlots: z.literal(AAC_SHADOW_MAX_SLOTS),
  symbols: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      corePriority: z.number(),
      tags: z.array(z.string()),
    }),
  ),
});

export const playCommHelpMeSayMoreResponseSchema = z.object({
  eventType: z.literal(HELP_ME_SAY_MORE_EVENT_PREFIX),
  childId: z.number().int().positive(),
  suggestions: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      fromFunctionalSupport: z.boolean(),
    }),
  ),
});

export const playCommListFunctionalSupportEventsQuerySchema = z.object({
  childId: childIdSchema,
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const playCommFunctionalSupportEventListItemSchema = z.object({
  id: z.string().min(1),
  childId: z.number().int().positive(),
  sessionId: z.string().min(1),
  contextId: z.string().nullable(),
  responseId: z.string().min(1),
  modality: z.string().min(1),
  initiatedBy: z.enum(["child", "partner_assisted"]),
  occurredAt: z.string().min(1),
});

export const playCommListFunctionalSupportEventsResponseSchema = z.object({
  childId: z.number().int().positive(),
  events: z.array(playCommFunctionalSupportEventListItemSchema),
});

export const playCommEventAcceptedSchema = z.object({
  id: z.string().min(1),
  accepted: z.literal(1),
  eventType: z.string().min(1),
});

export const playCommSupportPlanListResponseSchema = z.object({
  childId: z.number().int().positive(),
  plans: z.array(functionalSupportPlanSchema.extend({ established: z.boolean() })),
});

export const playCommSupportPlanWriteResponseSchema = z.object({
  plan: functionalSupportPlanSchema.extend({ established: z.boolean() }),
  reviewQueued: z.boolean(),
});

export {
  functionalSupportEventSchema,
  partnerResponseEventSchema,
  repairActionUsedEventSchema,
  functionalSupportPlanSchema,
};

export type PlayCommDraftInput = z.infer<typeof playCommDraftInputSchema>;
export type PlayCommSupportPlanWriteInput = z.infer<typeof playCommSupportPlanWriteInputSchema>;
