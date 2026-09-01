import { createHash } from "crypto";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import type { InsertOutcomeSnapshot } from "@shared/schema";
import type { CarePlanItem } from "@shared/schema";
import type { IStorage } from "./storage";
import { DuplicateApplyIdempotencyError } from "./storage/duplicateApply";
import { recordBehaviorApplyDuplicate, recordBehaviorApplyTotal } from "./observability/metrics";

export function buildRecommendationsIdempotencyKey(
  childId: number,
  recommendations: BehaviorRecommendations,
  clientKey?: string,
): string {
  if (clientKey?.trim()) return `client:${childId}:${clientKey.trim()}`;
  const payload = JSON.stringify({
    childId,
    computedAt: recommendations.computedAt,
    ids: recommendations.recommendations.map((r) => r.interventionId).sort(),
  });
  return `hash:${childId}:${createHash("sha256").update(payload).digest("hex").slice(0, 32)}`;
}

export type ApplyRecommendationsAuditInput = {
  childId: number;
  items: CarePlanPatchItem[];
  snapshot: InsertOutcomeSnapshot;
  idempotencyKey?: string;
};

export type ApplyRecommendationsAuditResult =
  | { ok: true; inserted: CarePlanItem[]; idempotencyKey: string }
  | { ok: false; reason: "duplicate"; idempotencyKey: string }
  | { ok: false; reason: "transaction_failed"; error: unknown };

/**
 * Atomic care-plan append + outcome snapshot + idempotency claim.
 */
export async function applyRecommendationsWithAudit(
  storage: IStorage,
  input: ApplyRecommendationsAuditInput,
): Promise<ApplyRecommendationsAuditResult> {
  const idempotencyKey =
    input.idempotencyKey ?? `apply:${input.childId}:${Date.now()}`;

  recordBehaviorApplyTotal();
  try {
    const inserted = await storage.applyCarePlanWithOutcomeSnapshot(
      input.childId,
      input.items,
      input.snapshot,
      { idempotencyKey },
    );
    return { ok: true, inserted, idempotencyKey };
  } catch (error) {
    if (error instanceof DuplicateApplyIdempotencyError) {
      recordBehaviorApplyDuplicate();
      return { ok: false, reason: "duplicate", idempotencyKey };
    }
    return { ok: false, reason: "transaction_failed", error };
  }
}

/** @deprecated In-process map removed; idempotency lives in storage. Kept for test imports. */
export function clearIdempotencyMemory(): void {
  /* no-op */
}
