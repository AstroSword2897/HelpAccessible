/**
 * RAG-2 source registry rules (ADR-015 §7; v1_intel §7.6). A source is usable only with recorded permission
 * (`granted`, with a permission reference) and before its review-due date (freshness). The same rule guards
 * ingestion and retrieval, so a source whose permission lapses stops being shown without anyone deleting it.
 */
import { z } from "zod";

export const ragSourceInputSchema = z
  .object({
    sourceId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: z.string().min(1),
    publisher: z.string().min(1),
    url: z.string().url().nullable(),
    licence: z.string().min(1),
    permissionStatus: z.enum(["granted", "pending", "refused"]),
    permissionRef: z.string().min(1).nullable(),
    perspective: z.enum(["organizational", "professional", "autistic_led"]),
    reviewDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((s) => s.permissionStatus !== "granted" || s.permissionRef !== null, {
    message: "a granted source must cite its permission (permissionRef)",
  });
export type RagSourceInput = z.infer<typeof ragSourceInputSchema>;

type SourceGate = { sourceId: string; permissionStatus: string; reviewDue: string };

export function isSourceUsable(source: SourceGate, today: string): boolean {
  return source.permissionStatus === "granted" && source.reviewDue >= today;
}

/** Throws unless the source may be ingested today. */
export function assertSourceUsable(source: SourceGate, today: string): void {
  if (source.permissionStatus !== "granted") {
    throw new Error(`source ${source.sourceId} has no recorded permission (status ${source.permissionStatus})`);
  }
  if (source.reviewDue < today) {
    throw new Error(`source ${source.sourceId} is past its review date (${source.reviewDue})`);
  }
}

export const todayIso = (now: Date = new Date()) => now.toISOString().slice(0, 10);
