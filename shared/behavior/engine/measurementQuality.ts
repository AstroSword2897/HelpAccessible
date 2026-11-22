import { z } from "zod";
import type { BehaviorEvent } from "../../schema";
import type { PipelineLoadMeta } from "./types";

/**
 * Why the BLM withheld its result. Only a cut-off ABC history abstains (owner review of #278, 2026-11-21). No ABC
 * entries, or a tablet-event cap, are warnings (warningCodes.ts): tablet-based patterns still run, as before.
 */
export const measurementAbstentionReasonSchema = z.enum(["EVENTS_TRUNCATED"]);

export type MeasurementAbstentionReason = z.infer<
  typeof measurementAbstentionReasonSchema
>;

export const measurementQualitySchema = z.object({
  status: z.enum(["sufficient", "abstained"]),
  analysisPeriod: z.literal("intervention"),
  abstentionReasons: z.array(measurementAbstentionReasonSchema),
  baselineObservationCount: z.number().int().nonnegative(),
  interventionObservationCount: z.number().int().nonnegative(),
  excludedBaselineObservationCount: z.number().int().nonnegative(),
  baselineComparison: z.enum([
    "unavailable",
    "available_not_used_for_eligibility",
  ]),
  skillStateUse: z.literal("context_only"),
  promptLevelObservations: z.object({
    full: z.number().int().nonnegative(),
    partial: z.number().int().nonnegative(),
    gesture: z.number().int().nonnegative(),
    independent: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
  }),
});

export type MeasurementQuality = z.infer<typeof measurementQualitySchema>;

/**
 * Current recommendations describe the intervention period. Baseline observations
 * remain available for a future exposure-adjusted comparison, but must not be mixed
 * into current pattern counts or independently make an intervention eligible.
 */
export function evaluateMeasurementQuality(input: {
  behaviorEvents: readonly BehaviorEvent[];
  loadMeta?: PipelineLoadMeta;
  windowStartMs: number;
  windowEndMs: number;
  promptLevelObservations: {
    full: number;
    partial: number;
    gesture: number;
    independent: number;
    unknown: number;
  };
}): {
  interventionEvents: BehaviorEvent[];
  quality: MeasurementQuality;
} {
  let baselineObservationCount = 0;
  let interventionObservationCount = 0;
  const interventionEvents: BehaviorEvent[] = [];

  for (const event of input.behaviorEvents) {
    const occurredAtMs = new Date(String(event.occurredAt ?? "")).getTime();
    const isInWindow =
      Number.isFinite(occurredAtMs) &&
      occurredAtMs >= input.windowStartMs &&
      occurredAtMs <= input.windowEndMs;
    if (event.analysisPeriod === "baseline") {
      if (isInWindow) baselineObservationCount += 1;
    } else {
      interventionEvents.push(event);
      if (isInWindow) interventionObservationCount += 1;
    }
  }

  const abstentionReasons: MeasurementAbstentionReason[] = [];
  if (input.loadMeta?.abcEventsTruncated) {
    abstentionReasons.push("EVENTS_TRUNCATED");
  }

  return {
    interventionEvents,
    quality: measurementQualitySchema.parse({
      status: abstentionReasons.length > 0 ? "abstained" : "sufficient",
      analysisPeriod: "intervention",
      abstentionReasons,
      baselineObservationCount,
      interventionObservationCount,
      excludedBaselineObservationCount: baselineObservationCount,
      baselineComparison:
        baselineObservationCount > 0
          ? "available_not_used_for_eligibility"
          : "unavailable",
      skillStateUse: "context_only",
      promptLevelObservations: input.promptLevelObservations,
    }),
  };
}
