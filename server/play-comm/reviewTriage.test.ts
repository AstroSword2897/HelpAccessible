import { describe, expect, it } from "vitest";
import {
  countMatchingFunctionalSupportEvents,
  hasOpenTriageItem,
  maybeEnqueuePlayCommTriage,
  observableTriageCopy,
  PLAY_COMM_TRIAGE_THRESHOLD,
  shouldEnqueuePlayCommTriage,
  triageFingerprint,
} from "./reviewTriage";
import { REVIEW_COPY_INFERENCE_BLOCKLIST } from "@shared/learn-and-play/play-comm/reviewQueueCopy";
import type { FunctionalSupportEventRow } from "@shared/schema";
import type { InstructionalReviewQueueRow } from "@shared/instructional-safety";

function supportRow(
  overrides: Partial<FunctionalSupportEventRow> & Pick<FunctionalSupportEventRow, "responseId">,
): FunctionalSupportEventRow {
  return {
    id: overrides.id ?? 1,
    childId: overrides.childId ?? 7,
    sessionId: "s",
    contextId: overrides.contextId ?? "transition",
    responseId: overrides.responseId,
    modality: "direct_touch",
    initiatedBy: "child",
    occurredAt: overrides.occurredAt ?? new Date(),
    createdAt: new Date(),
  };
}

describe("reviewTriage", () => {
  it("enqueues only at ≥5 occurrences with no open item", () => {
    expect(shouldEnqueuePlayCommTriage({ occurrenceCount: 4, hasOpenItem: false })).toBe(false);
    expect(shouldEnqueuePlayCommTriage({ occurrenceCount: 5, hasOpenItem: false })).toBe(true);
    expect(shouldEnqueuePlayCommTriage({ occurrenceCount: 9, hasOpenItem: true })).toBe(false);
    expect(PLAY_COMM_TRIAGE_THRESHOLD).toBe(5);
  });

  it("counts only matching child, context, and response", () => {
    const rows = [
      supportRow({ id: 1, responseId: "quiet" }),
      supportRow({ id: 2, responseId: "quiet" }),
      supportRow({ id: 3, responseId: "help" }),
      supportRow({ id: 4, responseId: "quiet", contextId: "waiting" }),
      supportRow({ id: 5, responseId: "quiet", childId: 99 }),
    ];
    expect(
      countMatchingFunctionalSupportEvents(rows, {
        childId: 7,
        contextId: "transition",
        actionOrResponseId: "quiet",
        source: "functional_support",
      }),
    ).toBe(2);
  });

  it("treats an existing open triage fingerprint as blocking", () => {
    const fingerprint = triageFingerprint("transition", "quiet");
    const openPlan: InstructionalReviewQueueRow = {
      id: 1,
      childId: 7,
      kind: "functional_support_plan",
      payload: { source: "play_comm_triage", fingerprint },
      status: "open",
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };
    expect(hasOpenTriageItem([openPlan], fingerprint)).toBe(true);
    expect(hasOpenTriageItem([{ ...openPlan, kind: "play_comm_pattern" }], fingerprint)).toBe(true);
    expect(hasOpenTriageItem([openPlan], triageFingerprint("transition", "help"))).toBe(false);
  });

  it("uses observable copy only", () => {
    const copy = observableTriageCopy(
      {
        childId: 7,
        contextId: "transition",
        actionOrResponseId: "quiet",
        source: "functional_support",
        occurrenceCount: 5,
      },
      "review_plan",
    );
    const propose = observableTriageCopy(
      {
        childId: 7,
        contextId: "transition",
        actionOrResponseId: "quiet",
        source: "functional_support",
        occurrenceCount: 5,
      },
      "propose_plan",
    );
    expect(propose.proposed).toMatch(/Write a functional support plan/);
    const blob = `${copy.whatHappened} ${copy.proposed} ${copy.why} ${copy.evidenceTier} ${copy.source} ${propose.proposed}`.toLowerCase();
    for (const word of REVIEW_COPY_INFERENCE_BLOCKLIST) {
      expect(blob).not.toContain(word);
    }
  });

  it("enqueues functional_support_plan with planId when an established plan exists", async () => {
    const events = [1, 2, 3, 4, 5].map((id) => supportRow({ id, responseId: "quiet" }));
    const inserted: Array<{ kind: string; payload: Record<string, unknown> }> = [];
    const result = await maybeEnqueuePlayCommTriage(
      {
        listFunctionalSupportEvents: async () => events,
        listRepairEvents: async () => [],
        listFunctionalSupportPlans: async () => [
          {
            id: "plan-1",
            childId: 7,
            context: "transition",
            label: "Transition",
            selectedBy: "caregiver",
            reviewedBy: [],
            reviewedAt: new Date(),
            nextReviewAt: new Date(),
            approvedResponses: [],
            preventionSupports: [],
            partnerNotes: null,
            safetyNotes: null,
            established: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        listInstructionalReviewQueue: async () => [],
        insertInstructionalReviewQueueItem: async (row) => {
          inserted.push({ kind: row.kind, payload: row.payload });
          return {
            id: 99,
            childId: row.childId,
            kind: row.kind,
            payload: row.payload,
            status: "open",
            decidedBy: null,
            decidedAt: null,
            createdAt: new Date().toISOString(),
          };
        },
      },
      {
        childId: 7,
        contextId: "transition",
        actionOrResponseId: "quiet",
        source: "functional_support",
      },
    );
    expect(result).toEqual({ enqueued: true, count: 5 });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]?.kind).toBe("functional_support_plan");
    expect(inserted[0]?.payload.planId).toBe("plan-1");
  });

  it("enqueues play_comm_pattern without planId when no established plan exists", async () => {
    const events = [1, 2, 3, 4, 5].map((id) => supportRow({ id, responseId: "quiet" }));
    const inserted: Array<{ kind: string; payload: Record<string, unknown> }> = [];
    const result = await maybeEnqueuePlayCommTriage(
      {
        listFunctionalSupportEvents: async () => events,
        listRepairEvents: async () => [],
        listFunctionalSupportPlans: async () => [],
        listInstructionalReviewQueue: async () => [],
        insertInstructionalReviewQueueItem: async (row) => {
          inserted.push({ kind: row.kind, payload: row.payload });
          return {
            id: 99,
            childId: row.childId,
            kind: row.kind,
            payload: row.payload,
            status: "open",
            decidedBy: null,
            decidedAt: null,
            createdAt: new Date().toISOString(),
          };
        },
      },
      {
        childId: 7,
        contextId: "transition",
        actionOrResponseId: "quiet",
        source: "functional_support",
      },
    );
    expect(result).toEqual({ enqueued: true, count: 5 });
    expect(inserted[0]?.kind).toBe("play_comm_pattern");
    expect(inserted[0]?.payload.planId).toBeUndefined();
  });
});
