/** Plan 5.F F-3 storage (Postgres): caregiver marks (child-linked) and versioned weights (aggregate). */
import { and, count, desc, eq, gte, max } from "drizzle-orm";
import { evidenceFeedback, evidenceWeights } from "@shared/schema";
import type { EvidenceMark, EvidenceWeight } from "@shared/rag/evidenceWeights";
import { requireDatabase } from "../helpers";
import type { NewEvidenceFeedback } from "../types";

/** One mark per household, passage and week: a later mark that week replaces the earlier one. */
export async function recordEvidenceFeedback(row: NewEvidenceFeedback): Promise<void> {
  const db = requireDatabase();
  await db
    .insert(evidenceFeedback)
    .values(row)
    .onConflictDoUpdate({
      target: [evidenceFeedback.householdId, evidenceFeedback.evidenceId, evidenceFeedback.interventionId, evidenceFeedback.weekStart],
      set: { helpful: row.helpful, childId: row.childId, createdAt: new Date() },
    });
}

export async function countEvidenceFeedbackSince(householdId: number, since: Date): Promise<number> {
  const db = requireDatabase();
  const [row] = await db
    .select({ n: count() })
    .from(evidenceFeedback)
    .where(and(eq(evidenceFeedback.householdId, householdId), gte(evidenceFeedback.createdAt, since)));
  return Number(row?.n ?? 0);
}

export async function listEvidenceMarksSince(weekStart: string): Promise<EvidenceMark[]> {
  const db = requireDatabase();
  const rows = await db
    .select({
      householdId: evidenceFeedback.householdId,
      evidenceId: evidenceFeedback.evidenceId,
      interventionId: evidenceFeedback.interventionId,
      helpful: evidenceFeedback.helpful,
      weekStart: evidenceFeedback.weekStart,
    })
    .from(evidenceFeedback)
    .where(gte(evidenceFeedback.weekStart, weekStart));
  return rows.map((r) => ({ ...r, weekStart: String(r.weekStart) }));
}

export async function latestEvidenceWeights(): Promise<{ version: number; weights: EvidenceWeight[] }> {
  const db = requireDatabase();
  const [top] = await db.select({ v: max(evidenceWeights.version) }).from(evidenceWeights);
  const version = top?.v ?? 0;
  if (version === 0) return { version: 0, weights: [] };
  const rows = await db.select().from(evidenceWeights).where(eq(evidenceWeights.version, version)).orderBy(desc(evidenceWeights.score));
  return {
    version,
    weights: rows.map(({ interventionId, evidenceId, score, households, swingReview }) => ({ interventionId, evidenceId, score, households, swingReview })),
  };
}

export async function insertEvidenceWeights(version: number, weights: readonly EvidenceWeight[]): Promise<void> {
  if (weights.length === 0) return;
  const db = requireDatabase();
  await db.insert(evidenceWeights).values(weights.map((w) => ({ version, ...w }))).onConflictDoNothing();
}
