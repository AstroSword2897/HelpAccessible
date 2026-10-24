/**
 * RAG-2 retrieval (RAG-1 §2.2). The query is built only from BLM ids: an intervention and the patterns that
 * support it. Search words come from the BLM catalog's own wording for those ids, never from a child's data.
 * A time budget applies; on timeout or any error the result is null, and the caller attaches no evidence
 * (the response is then exactly today's).
 */
import { z } from "zod";
import { interventionIdSchema, INTERVENTION_CATALOG } from "@shared/behavior/interventionCatalog";
import { behaviorPatternIdSchema, PATTERN_TAXONOMY_META } from "@shared/behavior/patternTaxonomy";
import { MAX_RECORDS_PER_INTERVENTION } from "@shared/rag/evidence";
import type { RetrievedPassage } from "@shared/rag/annotate";
import type { EvidenceIndex } from "./evidenceIndex";
import { todayIso } from "./sources";
import { logger } from "../log";

/** Strict: a query holds ids and a focus, nothing else (RAG-1 test 7). */
export const evidenceQuerySchema = z
  .object({
    interventionId: interventionIdSchema,
    patternIds: z.array(behaviorPatternIdSchema),
    focus: z.enum(["recommendation", "barriers"]).default("recommendation"),
  })
  .strict();
export type EvidenceQuery = z.input<typeof evidenceQuerySchema>;

export const RETRIEVAL_BUDGET_MS = 300;

const STOP = new Set(["a", "an", "and", "the", "to", "of", "or", "for", "in", "on", "with", "before", "after", "one", "more", "than", "is"]);

/** Search words from the catalog wording of the ids: lower-case [a-z]+, stop words removed, sorted, unique. */
export function catalogTerms(interventionId: string, patternIds: readonly string[]): string[] {
  const texts = [
    INTERVENTION_CATALOG[interventionId as keyof typeof INTERVENTION_CATALOG]?.title ?? "",
    ...patternIds.map((p) => PATTERN_TAXONOMY_META[p as keyof typeof PATTERN_TAXONOMY_META]?.label ?? ""),
  ];
  const words = texts.join(" ").toLowerCase().match(/[a-z]+/g) ?? [];
  return [...new Set(words.filter((w) => w.length > 2 && !STOP.has(w)))].sort();
}

function withBudget<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`evidence retrieval exceeded ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Passages per intervention id, or null when retrieval failed or ran out of time (never a partial map).
 * Throws only for a malformed query: a programming error, never a runtime condition.
 */
export async function retrieveEvidence(
  index: EvidenceIndex,
  queries: readonly EvidenceQuery[],
  options: { now?: Date; budgetMs?: number } = {},
): Promise<Map<string, RetrievedPassage[]> | null> {
  const parsed = queries.map((q) => evidenceQuerySchema.parse(q));
  const now = options.now ?? new Date();
  const run = Promise.all(
    parsed.map(async (q) => {
      const passages = await index.search({
        interventionId: q.interventionId,
        patternIds: q.patternIds,
        focus: q.focus,
        terms: catalogTerms(q.interventionId, q.patternIds),
        today: todayIso(now),
        retrievedAt: now.toISOString(),
        limit: MAX_RECORDS_PER_INTERVENTION,
      });
      return [q.interventionId, passages] as const;
    }),
  );
  try {
    return new Map(await withBudget(run, options.budgetMs ?? RETRIEVAL_BUDGET_MS));
  } catch (err) {
    // The caller then attaches no evidence; recommendations are unaffected (ADR-015 §6).
    logger.warn(
      { err: err instanceof Error ? err.message : String(err), queries: parsed.length, event_type: "rag_retrieval_failed" },
      "evidence retrieval failed; recommendations returned without evidence",
    );
    return null;
  }
  
}
