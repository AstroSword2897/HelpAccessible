/** Consolidation package 5 storage in memory, matching Postgres (including the conditional update). */
import type { InsertTherapistReview, TherapistReviewRow } from "@shared/schema";
import { MAX_LISTED_REVIEWS, type ReviewStatus } from "@shared/behavior/therapistReviewContract";
import type { MemoryStorage } from "../MemoryStorage";
import type { TherapistReviewPatch } from "../types";

export async function insertTherapistReview(store: MemoryStorage, row: InsertTherapistReview): Promise<TherapistReviewRow> {
  const inserted: TherapistReviewRow = { ...row, id: store.nextTherapistReviewId, createdAt: row.createdAt ?? new Date() };
  store.nextTherapistReviewId += 1;
  store.therapistReviewsList = [...store.therapistReviewsList, inserted];
  return inserted;
}

export async function getTherapistReview(store: MemoryStorage, id: number): Promise<TherapistReviewRow | undefined> {
  return store.therapistReviewsList.find((r) => r.id === id);
}

export async function updateTherapistReviewIf(
  store: MemoryStorage,
  id: number,
  expectedStatus: ReviewStatus,
  patch: TherapistReviewPatch,
): Promise<TherapistReviewRow | undefined> {
  const current = store.therapistReviewsList.find((r) => r.id === id && r.status === expectedStatus);
  if (!current) return undefined;
  const updated: TherapistReviewRow = { ...current, ...patch };
  store.therapistReviewsList = store.therapistReviewsList.map((r) => (r.id === id ? updated : r));
  return updated;
}

export async function listTherapistReviews(store: MemoryStorage, childId: number): Promise<TherapistReviewRow[]> {
  return store.therapistReviewsList
    .filter((r) => r.childId === childId)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
    .slice(0, MAX_LISTED_REVIEWS);
}
