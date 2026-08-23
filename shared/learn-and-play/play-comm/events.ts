import { z } from "zod";
import { communicationModalitySchema } from "./schemas";
import { assertNoBannedPlayCommFields } from "./bannedFields";

const functionalSupportModalitySchema = z.union([
  communicationModalitySchema,
  z.literal("direct_touch"),
]);

export const functionalSupportEventSchema = z
  .object({
    eventType: z.literal("functional_support_requested"),
    childId: z.string().min(1),
    sessionId: z.string().min(1),
    contextId: z.string().min(1).optional(),
    responseId: z.string().min(1),
    modality: functionalSupportModalitySchema,
    initiatedBy: z.enum(["child", "partner_assisted"]),
    timestamp: z.string().min(1),
  })
  .strict()
  .superRefine((event, ctx) => {
    try {
      assertNoBannedPlayCommFields(event, "FunctionalSupportEvent");
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : "banned field",
      });
    }
  });

export const partnerResponseEventSchema = z
  .object({
    eventType: z.literal("partner_response_recorded"),
    functionalSupportEventId: z.string().min(1),
    actionId: z.string().min(1),
    recordedBy: z.enum(["caregiver", "teacher", "clinician"]),
    timestamp: z.string().min(1),
  })
  .strict()
  .superRefine((event, ctx) => {
    try {
      assertNoBannedPlayCommFields(event, "PartnerResponseEvent");
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : "banned field",
      });
    }
  });

export const repairActionUsedEventSchema = z
  .object({
    eventType: z.literal("repair_action_used"),
    actionId: z.string().min(1),
    childId: z.string().min(1),
    sessionId: z.string().min(1),
    priorMessageId: z.string().min(1).optional(),
    newSegmentId: z.string().min(1).optional(),
    timestamp: z.string().min(1),
  })
  .strict()
  .superRefine((event, ctx) => {
    try {
      assertNoBannedPlayCommFields(event, "RepairActionUsedEvent");
    } catch (e) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: e instanceof Error ? e.message : "banned field",
      });
    }
  });

export type FunctionalSupportEvent = z.infer<typeof functionalSupportEventSchema>;
export type PartnerResponseEvent = z.infer<typeof partnerResponseEventSchema>;
export type RepairActionUsedEvent = z.infer<typeof repairActionUsedEventSchema>;
