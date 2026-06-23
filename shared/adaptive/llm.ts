import { z } from "zod";
import { ADAPTIVE_STATE_SCHEMA_VERSION } from "./constants";

export const adaptiveLlmSuggestionSchema = z.object({
  kind: z.enum(["caregiver_note", "ui_copy", "observation"]),
  content: z.string().min(1).max(400),
  confidence: z.number().min(0).max(1),
});
export type AdaptiveLlmSuggestion = z.infer<typeof adaptiveLlmSuggestionSchema>;

export const adaptiveLlmAdvisorySchema = z
  .object({
    advisoryId: z.string().min(8).max(128),
    childId: z.number().int().positive(),
    schemaVersion: z.literal(ADAPTIVE_STATE_SCHEMA_VERSION),
    generatedAtMs: z.number().int().min(0),
    suggestions: z.array(adaptiveLlmSuggestionSchema).max(5),
  })
  .strict();
export type AdaptiveLlmAdvisory = z.infer<typeof adaptiveLlmAdvisorySchema>;

export function parseAdaptiveLlmAdvisory(input: unknown): AdaptiveLlmAdvisory {
  return adaptiveLlmAdvisorySchema.parse(input);
}

export function assertAdvisoryOnly(advisory: AdaptiveLlmAdvisory): {
  allowed: true;
  effect: "advisory_only";
} {
  adaptiveLlmAdvisorySchema.parse(advisory);
  return {
    allowed: true,
    effect: "advisory_only",
  };
}
