/**
 * BLM verification isolation + result contracts.
 *
 * Synthetic verification ABC events are marked with reserved contextTags and excluded
 * from ordinary pipeline / list / export / adaptive / crisis paths unless an explicit
 * verifier option opts in.
 */

import { z } from "zod";
import type { BehaviorEvent } from "../schema";

/** Reserved marker present on every verification ABC event. */
export const BLM_VERIFY_TAG = "blm-verify";

/** Prefix for run-scoped tags: `blm-verify:<runId>` (normalized lowercase). */
export const BLM_VERIFY_RUN_PREFIX = "blm-verify:";

export function blmVerifyRunTag(runId: string): string {
  return `${BLM_VERIFY_RUN_PREFIX}${runId.trim().toLowerCase()}`;
}

export function isBlmVerificationTag(tag: string): boolean {
  const t = tag.trim().toLowerCase();
  return t === BLM_VERIFY_TAG || t.startsWith(BLM_VERIFY_RUN_PREFIX);
}

export function isBlmVerificationEvent(event: {
  contextTags?: readonly string[] | null;
}): boolean {
  return (event.contextTags ?? []).some(isBlmVerificationTag);
}

export function filterOutBlmVerificationEvents<T extends { contextTags?: readonly string[] | null }>(
  events: readonly T[],
): T[] {
  return events.filter((e) => !isBlmVerificationEvent(e));
}

export function filterBlmVerificationEventsForRun<T extends { contextTags?: readonly string[] | null }>(
  events: readonly T[],
  runId: string,
): T[] {
  const runTag = blmVerifyRunTag(runId);
  return events.filter((e) => (e.contextTags ?? []).includes(runTag));
}

/** Deterministic golden-path labels (synthetic only — never clinical claims). */
export const BLM_GOLDEN_ANTECEDENT = "blm verify transition prompt";
export const BLM_GOLDEN_BEHAVIOR = "blm verify leave attempt";
export const BLM_GOLDEN_CONSEQUENCE = "blm verify transition delayed";

/** Expected pattern / intervention from real PATTERN_INTERVENTION_MAP for A→B loops. */
export const BLM_GOLDEN_PATTERN_IDS = [
  "A_B_HIGH_CORRELATION",
  "A_B_HIGH_CORRELATION_ESCALATING",
] as const;
export const BLM_GOLDEN_INTERVENTION_ID = "PRE_TRANSITION_VISUAL_SCHEDULE" as const;

/** Minimum identical A→B pairs (see CORRELATION_LOOP_MIN_COUNT = 2; we seed 3 for margin). */
export const BLM_GOLDEN_EVENT_COUNT = 3;

export const blmVerificationStatusSchema = z.enum([
  "passed",
  "failed",
  "skipped",
  "degraded",
  "inconclusive",
]);
export type BlmVerificationStatus = z.infer<typeof blmVerificationStatusSchema>;

export const blmVerificationCheckSchema = z.object({
  name: z.string(),
  status: blmVerificationStatusSchema,
  durationMs: z.number().nonnegative(),
  summary: z.string(),
  evidence: z.record(z.unknown()),
  error: z
    .object({
      code: z.string().optional(),
      message: z.string(),
    })
    .optional(),
});
export type BlmVerificationCheck = z.infer<typeof blmVerificationCheckSchema>;

export const blmVerificationResultSchema = z.object({
  runId: z.string(),
  scenario: z.string(),
  environment: z.string(),
  startedAt: z.string(),
  completedAt: z.string(),
  overallStatus: z.enum(["passed", "failed", "degraded", "inconclusive"]),
  checks: z.array(blmVerificationCheckSchema),
  artifacts: z.object({
    syntheticTenantId: z.string().optional(),
    syntheticCaregiverId: z.string().optional(),
    syntheticChildId: z.string().optional(),
    syntheticSessionId: z.string().optional(),
    eventCount: z.number().int().nonnegative(),
    patternCount: z.number().int().nonnegative().optional(),
    recommendationCount: z.number().int().nonnegative().optional(),
    traceCount: z.number().int().nonnegative().optional(),
    workerJobId: z.string().optional(),
  }),
  cleanup: z.object({
    attempted: z.boolean(),
    succeeded: z.boolean(),
    retainedByRequest: z.boolean(),
    failures: z.array(z.string()).optional(),
  }),
});
export type BlmVerificationResult = z.infer<typeof blmVerificationResultSchema>;

export type BlmVerificationOptions = {
  scenario?: "golden-path" | "single-event-support" | "insufficient-evidence";
  keepData?: boolean;
  requireMetrics?: boolean;
  requireWorker?: boolean;
  /** When true, pipeline loads include blm-verify tagged events (verifier-only). */
  includeBlmVerification?: boolean;
  timeoutSeconds?: number;
};

export function newBlmVerifyRunId(now = new Date()): string {
  const ts = now.getTime().toString(36);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `blm-verify-${ts}-${suffix}`;
}

/** Type guard used by list/export handlers — strips verification rows from caregiver views. */
export function excludeVerificationFromCaregiverFeed(events: BehaviorEvent[]): BehaviorEvent[] {
  return filterOutBlmVerificationEvents(events);
}
