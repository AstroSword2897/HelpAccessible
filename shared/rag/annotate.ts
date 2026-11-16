/**
 * E1–E3 (RAG-1 §2.3, ADR-015 §2): pure and deterministic. Given the interventions the BLM recommended and the
 * passages retrieved for each, it says what published sources hold. It returns evidence only: it cannot add,
 * remove, reorder or re-score a recommendation, and its output is never read by the BLM or the gate.
 */
import {
  EVIDENCE_COPY,
  MAX_RECORDS_PER_INTERVENTION,
  RAG_ANNOTATE_VERSION,
  type EvidenceAnnotation,
  type EvidenceRecord,
  type EvidenceSet,
} from "./evidence";

/** A retrieved passage and whether an approved caution tag ties it to the intervention it was retrieved for. */
export type RetrievedPassage = { record: EvidenceRecord; caution: boolean };

export function annotateOne(passages: readonly RetrievedPassage[]): EvidenceAnnotation {
  const kept = passages.slice(0, MAX_RECORDS_PER_INTERVENTION);
  // E3: the card shows EVIDENCE_COPY.noSourceEvidence; cautions stay empty unless E2 (RAG-1 §2.1).
  if (kept.length === 0) return { rule: "E3", records: [], cautions: [] };
  const records = kept.map((p) => p.record);
  const cautioned = kept.filter((p) => p.caution);
  if (cautioned.length === 0) return { rule: "E1", records, cautions: [] };
  const limitations = cautioned.flatMap((passage) => [
    passage.record.limitations,
    ...(passage.record.claims ?? []).flatMap((claim) => [claim.limitations, ...claim.safetyConsiderations]),
  ]).filter((limitation): limitation is string => !!limitation && limitation.trim() !== "");
  return { rule: "E2", records, cautions: [EVIDENCE_COPY.caution, ...new Set(limitations)] };
}

/** Evidence for each recommended intervention, keyed by intervention id. Interventions with nothing get E3. */
export function annotate(
  interventionIds: readonly string[],
  retrieved: ReadonlyMap<string, readonly RetrievedPassage[]>,
): EvidenceSet {
  const byIntervention: Record<string, EvidenceAnnotation> = {};
  for (const id of interventionIds) byIntervention[id] = annotateOne(retrieved.get(id) ?? []);
  return { rulesetVersion: RAG_ANNOTATE_VERSION, byIntervention };
}
