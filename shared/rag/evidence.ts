/**
 * The RAG evidence contract (v1_intel §7.3; ADR-015; RAG-1 §2.1). Evidence annotates a recommendation the BLM
 * already produced; it carries no field that could select, order or gate one.
 */
import { z } from "zod";

/** Version of the E1–E3 annotation rules. Bump when the rules or their wording change. */
export const RAG_ANNOTATE_VERSION = "rag-annotate-1";

export const evidenceRecordSchema = z.object({
  evidenceId: z.string().min(1),
  sourceId: z.string().min(1),
  sourceTitle: z.string().min(1),
  sourceUrl: z.string().url().nullable(),
  sourceSection: z.string().nullable(),
  /** Original source text (a licensed excerpt), never a generated summary. */
  passage: z.string().min(1),
  /** The support category the passage was approved for: an intervention or pattern id. */
  topic: z.string().min(1),
  retrievalScore: z.number().nullable(),
  publicationDate: z.string().nullable(),
  retrievedAt: z.string(),
  limitations: z.string().nullable(),
});
export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;

export const evidenceRuleSchema = z.enum(["E1", "E2", "E3"]);
export type EvidenceRule = z.infer<typeof evidenceRuleSchema>;

export const evidenceAnnotationSchema = z.object({
  rule: evidenceRuleSchema,
  records: z.array(evidenceRecordSchema).max(3),
  cautions: z.array(z.string()),
});
export type EvidenceAnnotation = z.infer<typeof evidenceAnnotationSchema>;

export const evidenceSetSchema = z.object({
  rulesetVersion: z.literal(RAG_ANNOTATE_VERSION),
  byIntervention: z.record(z.string(), evidenceAnnotationSchema),
});
export type EvidenceSet = z.infer<typeof evidenceSetSchema>;

/** RAG-1 §2.3, approved wording. */
export const EVIDENCE_COPY = {
  caution: "Review this with a clinician before using it",
  noSourceEvidence: "No published source in AuXel's library covers this yet.",
} as const;

/** At most this many records per intervention (RAG-1 §2.2). */
export const MAX_RECORDS_PER_INTERVENTION = 3;
