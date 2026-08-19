import { z } from "zod";
import { explanationContainsBannedLanguage } from "./bannedExplanation";

export const INSTRUCTIONAL_EXPLANATION_TEMPLATES = [
  "Lowered sound because sensory load was high.",
  "Reduced the layout because regulation was critically low.",
  "This is an optional support idea from ABC and tablet logs.",
  "Tablet and ABC logs do not overlap in this window.",
  "Learner requested a break or stop.",
  "Kept the current layout because auto-landscape is off.",
  "Choice count stayed at the caregiver floor.",
  "Talk stayed available.",
  "A reviewer must approve this change before it applies.",
  "This child is not opted into the instructional pilot.",
  "This Learn prompt is optional and can be skipped.",
] as const;

export const instructionalExplanationSchema = z.enum(INSTRUCTIONAL_EXPLANATION_TEMPLATES);
export type InstructionalExplanation = z.infer<typeof instructionalExplanationSchema>;

export function closedExplanation(text: InstructionalExplanation): InstructionalExplanation {
  if (explanationContainsBannedLanguage(text)) {
    throw new Error(`Banned explanation language: ${text}`);
  }
  return text;
}
