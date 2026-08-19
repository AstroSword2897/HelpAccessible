import { z } from "zod";

export const evidenceTierSchema = z.enum([
  "strong",
  "moderate",
  "emerging",
  "insufficient",
  "deprecated",
]);
export type EvidenceTier = z.infer<typeof evidenceTierSchema>;

export const reviewStateSchema = z.enum([
  "draft",
  "under_review",
  "approved",
  "expired",
  "rejected",
  "deprecated",
]);
export type ReviewState = z.infer<typeof reviewStateSchema>;
