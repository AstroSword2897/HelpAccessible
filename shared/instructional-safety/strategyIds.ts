import { z } from "zod";

export const strategyIdSchema = z.enum([
  "visual_schedule",
  "task_analysis",
  "wait_time",
  "visual_prompt",
  "worked_example",
  "choice_making",
  "break_offer",
  "mastered_content_review",
  "generalization_probe",
  "sensory_reduction",
]);
export type StrategyId = z.infer<typeof strategyIdSchema>;
