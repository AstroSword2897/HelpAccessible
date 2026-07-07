import { z } from "zod";
import { detectedPatternSchema } from "../patternTaxonomy";
import type { PatternDetectionMetrics } from "../patternDetection";
import type { SkippedEvent } from "../windowing";

export const inferenceSchema = z.object({
  priority: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  summary: z.string(),
  rationale: z.array(z.string()),
  suggestedActions: z.array(z.string()),
  tags: z.array(z.string()).optional(),
  confirmed: z.literal(false),
  ruleId: z.string().optional(),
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
  skippedEvents: SkippedEvent[];
  meta: AnalysisMeta;
  metrics: PatternDetectionMetrics;
};

export type SkippedEventExport = SkippedEvent;
