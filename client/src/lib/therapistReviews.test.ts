// Package 5: placement of therapist reviews on Overview and the therapist dashboard.
import { describe, expect, it } from "vitest";
import type { TherapistReview } from "@shared/behavior/therapistReviewContract";
import { awaitingDecision, openRequestFor, openRequests } from "./therapistReviews";

const review = (id: number, extra: Partial<TherapistReview>): TherapistReview => ({
  id,
  childId: 1,
  openedBy: "therapist",
  status: "reviewed",
  interventionId: null,
  carePlanItemId: null,
  finding: "concern",
  note: null,
  reviewedAt: `2026-11-${10 + id}T00:00:00.000Z`,
  decision: null,
  decidedAt: null,
  createdAt: `2026-11-${10 + id}T00:00:00.000Z`,
  ...extra,
});

describe("therapist review placement", () => {
  it("only undecided reviews wait for the caregiver, newest first", () => {
    const rows = [
      review(1, {}),
      review(2, { decision: "agree", decidedAt: "2026-11-20T00:00:00.000Z" }),
      review(3, {}),
      review(4, { status: "requested", finding: null, reviewedAt: null }),
    ];
    expect(awaitingDecision(rows).map((r) => r.id)).toEqual([3, 1]);
  });

  it("finds the open request for a plan item, and lists open requests oldest first", () => {
    const rows = [
      review(5, { status: "requested", finding: null, reviewedAt: null, carePlanItemId: 9 }),
      review(2, { status: "requested", finding: null, reviewedAt: null }),
      review(3, { carePlanItemId: 9 }),
    ];
    expect(openRequestFor({ id: 9 }, rows)?.id).toBe(5);
    expect(openRequestFor({ id: 8 }, rows)).toBeUndefined();
    expect(openRequests(rows).map((r) => r.id)).toEqual([2, 5]);
  });
});
