import type { InstructionalSafetyDecision } from "@shared/instructional-safety";
import type {
  InstructionalReviewQueueKind,
  InstructionalReviewQueueRow,
  InstructionalReviewQueueStatus,
} from "@shared/instructional-safety";
import type { MemoryStorage } from "../MemoryStorage";

export async function insertInstructionalDecision(
  store: MemoryStorage,
  row: { childId: number; decision: InstructionalSafetyDecision },
): Promise<{ id: number; childId: number; decision: InstructionalSafetyDecision; createdAt: Date }> {
  const created = {
    id: store.nextInstructionalDecisionId++,
    childId: row.childId,
    decision: row.decision,
    createdAt: new Date(),
  };
  store.instructionalDecisions.unshift(created);
  return created;
}

export async function listInstructionalDecisions(
  store: MemoryStorage,
  childId: number,
  options?: { limit?: number; offset?: number },
): Promise<Array<{ id: number; childId: number; decision: InstructionalSafetyDecision; createdAt: Date }>> {
  const offset = options?.offset ?? 0;
  const limit = options?.limit ?? 50;
  return store.instructionalDecisions
    .filter((row) => row.childId === childId)
    .slice(offset, offset + limit);
}

export async function insertInstructionalReviewQueueItem(
  store: MemoryStorage,
  row: {
    childId: number;
    kind: InstructionalReviewQueueKind;
    payload: Record<string, unknown>;
    status?: InstructionalReviewQueueStatus;
  },
): Promise<InstructionalReviewQueueRow> {
  const created: InstructionalReviewQueueRow = {
    id: store.nextInstructionalReviewQueueId++,
    childId: row.childId,
    kind: row.kind,
    payload: row.payload,
    status: row.status ?? "open",
    decidedBy: null,
    decidedAt: null,
    createdAt: new Date().toISOString(),
  };
  store.instructionalReviewQueue.unshift(created);
  return created;
}

export async function listInstructionalReviewQueue(
  store: MemoryStorage,
  childId: number,
  options?: { status?: InstructionalReviewQueueStatus },
): Promise<InstructionalReviewQueueRow[]> {
  return store.instructionalReviewQueue.filter(
    (row) => row.childId === childId && (options?.status == null || row.status === options.status),
  );
}

export async function getInstructionalReviewQueueItem(
  store: MemoryStorage,
  id: number,
): Promise<InstructionalReviewQueueRow | undefined> {
  return store.instructionalReviewQueue.find((row) => row.id === id);
}

export async function decideInstructionalReviewQueueItem(
  store: MemoryStorage,
  args: {
    id: number;
    status: InstructionalReviewQueueStatus;
    decidedBy: string;
    note?: string;
  },
): Promise<InstructionalReviewQueueRow | undefined> {
  const existing = store.instructionalReviewQueue.find((row) => row.id === args.id);
  if (!existing) return undefined;
  existing.status = args.status;
  existing.decidedBy = args.decidedBy;
  existing.decidedAt = new Date().toISOString();
  existing.note = args.note ?? null;
  return existing;
}
