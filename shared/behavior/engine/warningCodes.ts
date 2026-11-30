import { z } from "zod";

/** Canonical pipeline warning codes (wire + meta). */
export const PIPELINE_WARNING_CODES = [
  "PROFILE_INCOMPLETE",
  "EVENTS_SKIPPED",
  "EVENTS_TRUNCATED",
  "INSUFFICIENT_SAMPLE",
  "NO_INTERVENTION_OBSERVATIONS",
  "TABLET_EVENTS_TRUNCATED",
] as const;

export type PipelineWarningCode = (typeof PIPELINE_WARNING_CODES)[number];

export const pipelineWarningSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("PROFILE_INCOMPLETE") }),
  z.object({ code: z.literal("EVENTS_TRUNCATED") }),
  z.object({ code: z.literal("NO_INTERVENTION_OBSERVATIONS") }),
  /** Only the tablet history hit the loader's cap; the BLM still runs (owner review of #278). */
  z.object({ code: z.literal("TABLET_EVENTS_TRUNCATED") }),
  z.object({
    code: z.literal("EVENTS_SKIPPED"),
    count: z.number().int().nonnegative(),
  }),
  /** M2: a pattern met its condition on fewer observations than its threshold, so it was held back. */
  z.object({
    code: z.literal("INSUFFICIENT_SAMPLE"),
    count: z.number().int().positive(),
  }),
]);

export type PipelineWarning = z.infer<typeof pipelineWarningSchema>;

/** Deterministic serialization order for wire `string[]`. */
export const WARNING_CODE_ORDER: readonly PipelineWarningCode[] = [
  "PROFILE_INCOMPLETE",
  "EVENTS_SKIPPED",
  "EVENTS_TRUNCATED",
  "INSUFFICIENT_SAMPLE",
  "NO_INTERVENTION_OBSERVATIONS",
  "TABLET_EVENTS_TRUNCATED",
];

export function serializePipelineWarnings(
  warnings: readonly PipelineWarning[],
): PipelineWarningCode[] {
  const codes = new Set(warnings.map((w) => w.code));
  return WARNING_CODE_ORDER.filter((code) => codes.has(code));
}

export function buildPipelineWarnings(input: {
  profileIncomplete: boolean;
  eventsSkipped: number;
  eventsTruncated: boolean;
  insufficientSample?: number;
  noInterventionObservations?: boolean;
  tabletEventsTruncated?: boolean;
}): PipelineWarning[] {
  const out: PipelineWarning[] = [];
  if (input.profileIncomplete) {
    out.push({ code: "PROFILE_INCOMPLETE" });
  }
  if (input.eventsSkipped > 0) {
    out.push({ code: "EVENTS_SKIPPED", count: input.eventsSkipped });
  }
  if (input.eventsTruncated) {
    out.push({ code: "EVENTS_TRUNCATED" });
  }
  if ((input.insufficientSample ?? 0) > 0) {
    out.push({ code: "INSUFFICIENT_SAMPLE", count: input.insufficientSample ?? 0 });
  }
  if (input.noInterventionObservations) {
    out.push({ code: "NO_INTERVENTION_OBSERVATIONS" });
  }
  if (input.tabletEventsTruncated) {
    out.push({ code: "TABLET_EVENTS_TRUNCATED" });
  }
  return out;
}
