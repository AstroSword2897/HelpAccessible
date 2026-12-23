import { z } from "zod";
import { detectedPatternSchema } from "../patternTaxonomy";
import type { PatternDetectionMetrics } from "../patternDetection";
import type { SkippedEvent } from "../windowing";
import type { InferenceValidation } from "../engine/inferenceValidation";

export const inferenceSchema = z.object({
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  summary: z.string(),
  rationale: z.array(z.string()),
  suggestedActions: z.array(z.string()),
  tags: z.array(z.string()).optional(),
  confirmed: z.literal(false),
  ruleId: z.string().optional(),
  /** The skill target a skill-based inference (R6, R7) is about, so B5 can check that target's current state. */
  skillTargetId: z.number().int().optional(),
});

export type Inference = z.infer<typeof inferenceSchema>;
export type Insight = z.infer<typeof detectedPatternSchema>;

export type AnalysisMeta = {
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  totalEventsProcessed: number;
  skippedEventCount: number;
  warnings: string[];
};

export type AnalysisResult = {
  childId: number;
  insights: Insight[];
  inferences: Inference[];
  /** B5: one result per generated inference, including those withheld (docs/behavior/INFERENCE_STATE_VALIDATION.md). */
  inferenceValidation?: InferenceValidation[];
  skippedEvents: SkippedEvent[];
  meta: AnalysisMeta;
  metrics: PatternDetectionMetrics;
};

export type SkippedEventExport = SkippedEvent;
