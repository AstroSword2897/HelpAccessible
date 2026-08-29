/**
 * Observable-only copy for play-comm review-queue payloads.
 * Never emotional, diagnostic, or inner-state inference.
 */

export const REVIEW_COPY_INFERENCE_BLOCKLIST = [
  "anxious",
  "anxiety",
  "meltdown",
  "distressed",
  "distress",
  "noncompliant",
  "non-compliant",
  "defiant",
  "aggressive",
  "overwhelmed",
  "dysregulated",
  "emotion",
] as const;

export interface ObservableReviewCopy {
  whatHappened: string;
  proposed: string;
  why: string;
  evidenceTier: string;
  source: string;
}

export function reviewCopyContainsInference(text: string): boolean {
  const lower = text.toLowerCase();
  return REVIEW_COPY_INFERENCE_BLOCKLIST.some((word) => lower.includes(word));
}

export function assertObservableReviewCopy(copy: ObservableReviewCopy): void {
  for (const value of Object.values(copy)) {
    if (reviewCopyContainsInference(value)) {
      throw new Error(`Review copy must stay observable: ${value}`);
    }
  }
}
