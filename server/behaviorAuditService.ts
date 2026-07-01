import { createHash } from "crypto";
import type { BehaviorRecommendations } from "@shared/behavior/recommendations";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import type { InsertOutcomeSnapshot } from "@shared/schema";
import type { CarePlanItem } from "@shared/schema";
import type { IStorage } from "./storage";

const idempotencyMemory = new Map<string, { appliedAt: string; childId: number }>();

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

export function checkIdempotencyDuplicate(key: string, childId: number): boolean {
  const existing = idempotencyMemory.get(key);
  return existing != null && existing.childId === childId;
}

export function recordIdempotencyKey(key: string, childId: number): void {
  idempotencyMemory.set(key, { appliedAt: new Date().toISOString(), childId });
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
 * Atomic care-plan append + outcome snapshot. Rolls back both on failure.
 */
export async function applyRecommendationsWithAudit(
  storage: IStorage,
  input: ApplyRecommendationsAuditInput,
): Promise<ApplyRecommendationsAuditResult> {
  const idempotencyKey =
    input.idempotencyKey ?? `apply:${input.childId}:${Date.now()}`;

  if (checkIdempotencyDuplicate(idempotencyKey, input.childId)) {
    return { ok: false, reason: "duplicate", idempotencyKey };
  }

  try {
    const inserted = await storage.applyCarePlanWithOutcomeSnapshot(
      input.childId,
      input.items,
      input.snapshot,
    );
    recordIdempotencyKey(idempotencyKey, input.childId);
    return { ok: true, inserted, idempotencyKey };
  } catch (error) {
    return { ok: false, reason: "transaction_failed", error };
  }
}

/** Test helper */
export function clearIdempotencyMemory(): void {
  idempotencyMemory.clear();
}
