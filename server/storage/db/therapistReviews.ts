/** Consolidation package 5 storage (Postgres): the therapist review channel. Child data; also deleted with the therapist. */
import { and, desc, eq } from "drizzle-orm";
import { therapistReviews, type InsertTherapistReview, type TherapistReviewRow } from "@shared/schema";
import { MAX_LISTED_REVIEWS, type ReviewStatus } from "@shared/behavior/therapistReviewContract";
import { requireDatabase } from "../helpers";
import type { TherapistReviewPatch } from "../types";

export async function insertTherapistReview(row: InsertTherapistReview): Promise<TherapistReviewRow> {
  const db = requireDatabase();
  const [inserted] = await db.insert(therapistReviews).values(row).returning();
  return inserted;
}

export async function getTherapistReview(id: number): Promise<TherapistReviewRow | undefined> {
  const db = requireDatabase();
  const [row] = await db.select().from(therapistReviews).where(eq(therapistReviews.id, id)).limit(1);
  return row;
}

/** One conditional UPDATE, so two writers can't both move a row out of `expectedStatus`. */
export async function updateTherapistReviewIf(
  id: number,
  expectedStatus: ReviewStatus,
  patch: TherapistReviewPatch,
): Promise<TherapistReviewRow | undefined> {
  const db = requireDatabase();
  const [row] = await db
    .update(therapistReviews)
    .set(patch)
    .where(and(eq(therapistReviews.id, id), eq(therapistReviews.status, expectedStatus)))
    .returning();
  return row;
}

export async function listTherapistReviews(childId: number): Promise<TherapistReviewRow[]> {
  const db = requireDatabase();
  return db
    .select()
    .from(therapistReviews)
    .where(eq(therapistReviews.childId, childId))
    .orderBy(desc(therapistReviews.createdAt), desc(therapistReviews.id))
    .limit(MAX_LISTED_REVIEWS);
}
