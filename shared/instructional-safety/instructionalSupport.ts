import { z } from "zod";

export const promptModalitySchema = z.enum(["visual", "text", "verbal", "model", "gesture"]);
export type PromptModality = z.infer<typeof promptModalitySchema>;

export const instructionalSupportSchema = z.object({
  waitTimeMsBeforePrompt: z.number().int().min(0).max(60_000).default(5000),
  maxPromptsPerItem: z.number().int().min(0).max(8).default(2),
  promptModalities: z.array(promptModalitySchema).default(["visual", "text"]),
  workedExamplesAllowed: z.boolean().default(true),
  promptFadeTarget: z.enum(["independent", "gesture", "partial"]).default("independent"),
  promptsToAvoid: z.array(z.string().max(80)).default([]),
});

export type InstructionalSupport = {
  waitTimeMsBeforePrompt: number;
  maxPromptsPerItem: number;
  promptModalities: PromptModality[];
  workedExamplesAllowed: boolean;
  promptFadeTarget: "independent" | "gesture" | "partial";
  promptsToAvoid: string[];
};

export const DEFAULT_INSTRUCTIONAL_SUPPORT: InstructionalSupport = {
  waitTimeMsBeforePrompt: 5000,
  maxPromptsPerItem: 2,
  promptModalities: ["visual", "text"],
  workedExamplesAllowed: true,
  promptFadeTarget: "independent",
  promptsToAvoid: [],
};
