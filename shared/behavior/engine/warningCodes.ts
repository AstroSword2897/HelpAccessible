import { z } from "zod";

/** Canonical pipeline warning codes (wire + meta). */
export const PIPELINE_WARNING_CODES = [
  "PROFILE_INCOMPLETE",
  "EVENTS_SKIPPED",
  "EVENTS_TRUNCATED",
  "NO_INTERVENTION_OBSERVATIONS",
] as const;

export type PipelineWarningCode = (typeof PIPELINE_WARNING_CODES)[number];

export const pipelineWarningSchema = z.discriminatedUnion("code", [
  z.object({ code: z.literal("PROFILE_INCOMPLETE") }),
  z.object({ code: z.literal("EVENTS_TRUNCATED") }),
  z.object({ code: z.literal("NO_INTERVENTION_OBSERVATIONS") }),
  z.object({
    code: z.literal("EVENTS_SKIPPED"),
    count: z.number().int().nonnegative(),
  }),
]);

export type PipelineWarning = z.infer<typeof pipelineWarningSchema>;

/** Deterministic serialization order for wire `string[]`. */
export const WARNING_CODE_ORDER: readonly PipelineWarningCode[] = [
  "PROFILE_INCOMPLETE",
  "EVENTS_SKIPPED",
  "EVENTS_TRUNCATED",
  "NO_INTERVENTION_OBSERVATIONS",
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
  noInterventionObservations?: boolean;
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
  if (input.noInterventionObservations) {
    out.push({ code: "NO_INTERVENTION_OBSERVATIONS" });
  }
  return out;
}
