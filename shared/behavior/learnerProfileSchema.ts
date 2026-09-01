import { z } from "zod";

/** Caregiver-facing reinforcer category tokens (prefix:label). */
export const reinforcerCategorySchema = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z]+:[a-z0-9_-]+$/i, "Use format category:label (e.g. social:praise)");

export const learnerProfileInputSchema = z.object({
  childId: z.number().int().positive().optional(),
  reinforcerCategories: z.array(reinforcerCategorySchema).max(12).default([]),
  regulationStrategies: z.array(z.string().min(1).max(120)).max(12).default([]),
  knownDifficultyContexts: z.array(z.string().min(1).max(120)).max(12).default([]),
  availableSettings: z.array(z.string().min(1).max(120)).max(12).default([]),
  highAversionTriggers: z.array(z.string().min(1).max(120)).max(12).default([]),
});

export const learnerProfileResponseSchema = learnerProfileInputSchema.extend({
  childId: z.number().int().positive(),
  updatedAt: z.coerce.date(),
});

export type LearnerProfileInput = z.infer<typeof learnerProfileInputSchema>;
export type LearnerProfileResponse = z.infer<typeof learnerProfileResponseSchema>;

export function isLearnerProfileComplete(profile: {
  reinforcerCategories: string[];
} | null | undefined): boolean {
  return (profile?.reinforcerCategories.length ?? 0) >= 2;
}

export const REINFORCER_PRESETS: Array<{ value: string; label: string }> = [
  { value: "social:praise", label: "Social — praise" },
  { value: "social:attention", label: "Social — attention" },
  { value: "tangible:tablet_time", label: "Tangible — tablet time" },
  { value: "tangible:preferred_toy", label: "Tangible — preferred toy" },
  { value: "sensory:movement", label: "Sensory — movement" },
  { value: "sensory:deep_pressure", label: "Sensory — deep pressure" },
  { value: "motor:jumping", label: "Motor — jumping" },
  { value: "motor:fidget", label: "Motor — fidget" },
];
