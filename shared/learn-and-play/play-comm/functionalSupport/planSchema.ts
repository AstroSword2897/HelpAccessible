import { z } from "zod";
import { FUNCTIONAL_SUPPORT_CONTEXTS } from "./contexts";
import { communicationModalitySchema } from "../schemas";

export const functionalSupportResponseSchema = z.object({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(120),
  enabledModalities: z.array(communicationModalitySchema).min(1),
  partnerResponse: z.string().min(1).max(500),
  priority: z.enum(["primary", "secondary"]),
});

export const functionalSupportPlanSchema = z.object({
  id: z.string().min(1).max(128),
  childId: z.string().min(1).max(64),
  context: z.enum(FUNCTIONAL_SUPPORT_CONTEXTS),
  label: z.string().min(1).max(120),
  selectedBy: z.enum(["child", "caregiver", "teacher", "partner"]),
  reviewedBy: z.array(z.string().min(1)).default([]),
  reviewedAt: z.string().datetime({ offset: true }).or(z.string().min(1)),
  nextReviewAt: z.string().datetime({ offset: true }).or(z.string().min(1)),
  approvedResponses: z.array(functionalSupportResponseSchema).min(4).max(10),
  preventionSupports: z.array(z.string()).default([]),
  partnerNotes: z.string().max(2000).optional(),
  safetyNotes: z.string().max(2000).optional(),
});

export type FunctionalSupportPlan = z.infer<typeof functionalSupportPlanSchema>;
export type FunctionalSupportResponse = z.infer<typeof functionalSupportResponseSchema>;
