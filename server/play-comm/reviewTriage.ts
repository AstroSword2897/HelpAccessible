import type { InstructionalReviewQueueRow } from "@shared/instructional-safety";
import { isFunctionalSupportContext } from "@shared/learn-and-play/play-comm";
import {
  assertObservableReviewCopy,
  type ObservableReviewCopy,
} from "@shared/learn-and-play/play-comm/reviewQueueCopy";
import type {
  FunctionalSupportEventRow,
  FunctionalSupportPlanRow,
  RepairEventRow,
} from "@shared/schema";

export const PLAY_COMM_TRIAGE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const PLAY_COMM_TRIAGE_THRESHOLD = 5;

export type PlayCommTriageSource = "functional_support" | "repair";
export type PlayCommTriageCopyVariant = "review_plan" | "propose_plan";

export interface PlayCommTriageInput {
  childId: number;
  contextId: string;
  actionOrResponseId: string;
  source: PlayCommTriageSource;
}

export interface PlayCommTriageStorage {
  listFunctionalSupportEvents(
    childId: number,
    options?: { since?: Date },
  ): Promise<FunctionalSupportEventRow[]>;
  listRepairEvents(childId: number, options?: { since?: Date }): Promise<RepairEventRow[]>;
  listFunctionalSupportPlans(childId: number): Promise<FunctionalSupportPlanRow[]>;
  listInstructionalReviewQueue(
    childId: number,
    options?: { status?: "open" },
  ): Promise<InstructionalReviewQueueRow[]>;
  insertInstructionalReviewQueueItem(row: {
    childId: number;
    kind: "functional_support_plan" | "play_comm_pattern";
    payload: Record<string, unknown>;
  }): Promise<InstructionalReviewQueueRow>;
}

export function triageFingerprint(contextId: string, actionOrResponseId: string): string {
  return `${contextId}::${actionOrResponseId}`;
}

export function normalizeContextId(contextId: string | null | undefined): string {
  return contextId?.trim() ?? "";
}

export function shouldEnqueuePlayCommTriage(args: {
  occurrenceCount: number;
  hasOpenItem: boolean;
}): boolean {
  return args.occurrenceCount >= PLAY_COMM_TRIAGE_THRESHOLD && !args.hasOpenItem;
}

/**
 * Application-level first match. There is no partial unique index on
 * (child_id, context) WHERE established = true — two established plans for
 * the same context would make this non-deterministic.
 */
export function establishedPlanForContext(
  plans: readonly FunctionalSupportPlanRow[],
  contextId: string,
): FunctionalSupportPlanRow | undefined {
  if (!isFunctionalSupportContext(contextId)) return undefined;
  return plans.find((plan) => plan.established && plan.context === contextId);
}

export function observableTriageCopy(
  input: PlayCommTriageInput & { occurrenceCount: number },
  variant: PlayCommTriageCopyVariant,
): ObservableReviewCopy {
  const label = input.source === "repair" ? "repair action" : "support response";
  const copy: ObservableReviewCopy = {
    whatHappened: `The same ${label} was selected ${input.occurrenceCount} times in 7 days.`,
    proposed:
      variant === "review_plan"
        ? "Review the functional support plan for this context."
        : "Write a functional support plan for this context.",
    why: "Repeated identical selections can mean the current plan cells need a team look.",
    evidenceTier: "count",
    source: "play_comm_triage",
  };
  assertObservableReviewCopy(copy);
  return copy;
}

export function hasOpenTriageItem(
  openItems: readonly InstructionalReviewQueueRow[],
  fingerprint: string,
): boolean {
  return openItems.some(
    (item) =>
      item.status === "open" &&
      (item.kind === "functional_support_plan" || item.kind === "play_comm_pattern") &&
      item.payload.source === "play_comm_triage" &&
      item.payload.fingerprint === fingerprint,
  );
}

export function countMatchingFunctionalSupportEvents(
  rows: readonly FunctionalSupportEventRow[],
  input: PlayCommTriageInput,
): number {
  const contextId = normalizeContextId(input.contextId);
  return rows.filter(
    (row) =>
      row.childId === input.childId &&
      row.responseId === input.actionOrResponseId &&
      normalizeContextId(row.contextId) === contextId,
  ).length;
}

export function countMatchingRepairEvents(
  rows: readonly RepairEventRow[],
  input: PlayCommTriageInput,
): number {
  return rows.filter(
    (row) => row.childId === input.childId && row.actionId === input.actionOrResponseId,
  ).length;
}

/**
 * After a repair or functional-support write: if the same
 * (childId, contextId, actionOrResponseId) appears ≥5 times in 7 days and
 * there is no open triage item, enqueue review. An established plan for the
 * context gets kind functional_support_plan + planId; otherwise play_comm_pattern.
 */
export async function maybeEnqueuePlayCommTriage(
  storage: PlayCommTriageStorage,
  input: PlayCommTriageInput,
): Promise<{ enqueued: boolean; count: number }> {
  const since = new Date(Date.now() - PLAY_COMM_TRIAGE_WINDOW_MS);
  const fingerprint = triageFingerprint(normalizeContextId(input.contextId), input.actionOrResponseId);

  const count =
    input.source === "repair"
      ? countMatchingRepairEvents(await storage.listRepairEvents(input.childId, { since }), input)
      : countMatchingFunctionalSupportEvents(
          await storage.listFunctionalSupportEvents(input.childId, { since }),
          input,
        );

  const open = await storage.listInstructionalReviewQueue(input.childId, { status: "open" });
  if (!shouldEnqueuePlayCommTriage({ occurrenceCount: count, hasOpenItem: hasOpenTriageItem(open, fingerprint) })) {
    return { enqueued: false, count };
  }

  const plan = establishedPlanForContext(
    await storage.listFunctionalSupportPlans(input.childId),
    normalizeContextId(input.contextId),
  );
  const variant: PlayCommTriageCopyVariant = plan ? "review_plan" : "propose_plan";
  const copy = observableTriageCopy({ ...input, occurrenceCount: count }, variant);
  await storage.insertInstructionalReviewQueueItem({
    childId: input.childId,
    kind: plan ? "functional_support_plan" : "play_comm_pattern",
    payload: {
      ...copy,
      fingerprint,
      contextId: normalizeContextId(input.contextId),
      actionOrResponseId: input.actionOrResponseId,
      occurrenceCount: count,
      windowDays: 7,
      ...(plan ? { planId: plan.id } : {}),
    },
  });
  return { enqueued: true, count };
}
