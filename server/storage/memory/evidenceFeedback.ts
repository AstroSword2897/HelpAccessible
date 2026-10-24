/** Plan 5.F F-3 storage in memory, matching Postgres. Marks carry childId, so account deletion sweeps them. */
import type { EvidenceMark, EvidenceWeight } from "@shared/rag/evidenceWeights";
import type { MemoryStorage } from "../MemoryStorage";
import type { NewEvidenceFeedback } from "../types";

const markKey = (r: Pick<NewEvidenceFeedback, "householdId" | "evidenceId" | "interventionId" | "weekStart">) =>
  `${r.householdId}|${r.evidenceId}|${r.interventionId}|${r.weekStart}`;

export async function recordEvidenceFeedback(store: MemoryStorage, row: NewEvidenceFeedback): Promise<void> {
  const others = store.evidenceFeedbackList.filter((r) => markKey(r) !== markKey(row));
  store.evidenceFeedbackList = [...others, { ...row, createdAt: new Date() }];
}

export async function countEvidenceFeedbackSince(store: MemoryStorage, householdId: number, since: Date): Promise<number> {
  return store.evidenceFeedbackList.filter((r) => r.householdId === householdId && r.createdAt >= since).length;
}

export async function listEvidenceMarksSince(store: MemoryStorage, weekStart: string): Promise<EvidenceMark[]> {
  return store.evidenceFeedbackList
    .filter((r) => r.weekStart >= weekStart)
    .map(({ householdId, evidenceId, interventionId, helpful, weekStart: w }) => ({ householdId, evidenceId, interventionId, helpful, weekStart: w }));
}

export async function latestEvidenceWeights(store: MemoryStorage): Promise<{ version: number; weights: EvidenceWeight[] }> {
  const version = store.evidenceWeightsList.reduce((m, w) => Math.max(m, w.version), 0);
  return {
    version,
    weights: store.evidenceWeightsList
      .filter((w) => w.version === version)
      .map(({ interventionId, evidenceId, score, households, swingReview }) => ({ interventionId, evidenceId, score, households, swingReview }))
      .sort((a, b) => b.score - a.score),
  };
}

export async function insertEvidenceWeights(store: MemoryStorage, version: number, weights: readonly EvidenceWeight[]): Promise<void> {
  const existing = new Set(store.evidenceWeightsList.filter((w) => w.version === version).map((w) => `${w.interventionId}|${w.evidenceId}`));
  const fresh = weights.filter((w) => !existing.has(`${w.interventionId}|${w.evidenceId}`));
  store.evidenceWeightsList = [...store.evidenceWeightsList, ...fresh.map((w) => ({ version, ...w }))];
}
