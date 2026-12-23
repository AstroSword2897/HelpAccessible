/**
 * RAG-2 evidence index: where approved passages are searched. Two implementations follow the same rules:
 * - only passages from usable sources (granted, not past review);
 * - only through approved tags: the intervention's own tag (or, for focus "barriers", its barriers or
 *   caregiver-tips tag) ranks above a supporting pattern's tag;
 * - then text rank against terms taken from the BLM's own catalog wording, then evidence id, so the order is
 *   deterministic.
 * A human-approved tag is the relevance judgement; text rank only orders within it.
 */
import { sql, type SQL } from "drizzle-orm";
import type { RetrievedPassage } from "@shared/rag/annotate";
import type { EvidenceClaim, EvidenceRelationship } from "@shared/rag/evidence";
import type { TagKind } from "@shared/rag/tags";
import { isDatabaseConfigured, requireDatabase } from "../storage/helpers";
import { isSourceUsable } from "./sources";

export type IndexQuery = {
  interventionId: string;
  patternIds: readonly string[];
  focus: "recommendation" | "barriers";
  /** Lower-case words from the BLM catalog for these ids; never child data or free text. */
  terms: readonly string[];
  today: string;
  retrievedAt: string;
  limit: number;
};

export interface EvidenceIndex {
  search(query: IndexQuery): Promise<RetrievedPassage[]>;
}

const primaryKinds = (focus: IndexQuery["focus"]): TagKind[] =>
  focus === "barriers" ? ["barriers", "caregiver_tips"] : ["intervention"];

// ── In memory (tests, development, the synthetic corpus) ───────────────────────────────────────────────

export type MemorySource = { sourceId: string; title: string; url: string | null; permissionStatus: string; reviewDue: string };
export type MemoryChunk = {
  evidenceId: string;
  sourceId: string;
  section: string | null;
  passage: string;
  sourceUrl: string | null;
  publicationDate: string | null;
  limitations: string | null;
  tags: { kind: TagKind; value: string; status: "proposed" | "approved" | "rejected" }[];
  claims?: {
    claimId: number;
    relationship: EvidenceRelationship;
    interventionId: string;
    patternId: string | null;
    claimText: string;
    ageGroups: string[];
    communicationMethods: string[];
    limitations: string | null;
    safetyConsiderations: string[];
    contextualInformation: string | null;
    status: "proposed" | "approved" | "rejected";
    reviewedBy: string | null;
    reviewerRole: "behavior_clinical" | "slp_aac" | "multidisciplinary" | null;
    reviewedOn: string | null;
  }[];
};

export class MemoryEvidenceIndex implements EvidenceIndex {
  constructor(
    private readonly sources: readonly MemorySource[],
    private readonly chunks: readonly MemoryChunk[],
  ) {}

  async search(q: IndexQuery): Promise<RetrievedPassage[]> {
    const sources = new Map(this.sources.map((s) => [s.sourceId, s]));
    const primary = primaryKinds(q.focus);
    const scored = this.chunks.flatMap((c) => {
      const source = sources.get(c.sourceId);
      if (!source || !isSourceUsable(source, q.today)) return [];
      const approved = c.tags.filter((t) => t.status === "approved");
      const direct = approved.some((t) => primary.includes(t.kind) && t.value === q.interventionId);
      const viaPattern =
        q.focus === "recommendation" ? approved.find((t) => t.kind === "pattern" && q.patternIds.includes(t.value)) : undefined;
      const tagRank = direct ? 2 : viaPattern ? 1 : 0;
      if (tagRank === 0) return [];
      const text = `${c.section ?? ""} ${c.passage}`.toLowerCase();
      const textRank = q.terms.filter((w) => text.includes(w)).length / Math.max(1, q.terms.length);
      const caution = approved.some((t) => t.kind === "caution" && t.value === q.interventionId);
      return [{ c, source, tagRank, textRank, caution, topic: direct ? q.interventionId : viaPattern!.value }];
    });
    scored.sort((a, b) => b.tagRank - a.tagRank || b.textRank - a.textRank || a.c.evidenceId.localeCompare(b.c.evidenceId));
    return scored.slice(0, q.limit).map(({ c, source, textRank, caution, topic }) => {
      // A claim keeps its approval prerequisite while it is shown: its passage must still carry an approved
      // intervention tag for the claim's intervention (docs/rag/EVIDENCE_CLAIMS.md, "Staying valid").
      const taggedFor = (interventionId: string) =>
        c.tags.some((t) => t.status === "approved" && t.kind === "intervention" && t.value === interventionId);
      const claims: EvidenceClaim[] = (c.claims ?? [])
        .filter(
          (claim) =>
            claim.status === "approved" &&
            claim.interventionId === q.interventionId &&
            taggedFor(claim.interventionId) &&
            (claim.patternId == null || q.patternIds.includes(claim.patternId)) &&
            claim.reviewedBy != null &&
            claim.reviewerRole != null &&
            claim.reviewedOn != null,
        )
        .map((claim) => ({
          claimId: claim.claimId,
          relationship: claim.relationship,
          interventionId: claim.interventionId,
          patternId: claim.patternId,
          claimText: claim.claimText,
          ageGroups: claim.ageGroups,
          communicationMethods: claim.communicationMethods,
          limitations: claim.limitations,
          safetyConsiderations: claim.safetyConsiderations,
          contextualInformation: claim.contextualInformation,
          reviewedBy: claim.reviewedBy!,
          reviewerRole: claim.reviewerRole!,
          reviewedOn: claim.reviewedOn!,
        }));
      return {
        caution:
          caution ||
          claims.some(
            (claim) =>
              claim.relationship === "limits" ||
              claim.relationship === "contradicts" ||
              claim.safetyConsiderations.length > 0,
          ),
        record: {
          evidenceId: c.evidenceId,
          sourceId: c.sourceId,
          sourceTitle: source.title,
          sourceUrl: c.sourceUrl ?? source.url,
          sourceSection: c.section,
          passage: c.passage,
          topic,
          retrievalScore: textRank,
          publicationDate: c.publicationDate,
          retrievedAt: q.retrievedAt,
          limitations: c.limitations,
          claims,
        },
      };
    });
  }
}

// ── Postgres (migration 081) ─────────────────────────────────────────────────────────────────────────

type Row = {
  evidence_id: string;
  source_id: string;
  source_title: string;
  source_url: string | null;
  section: string | null;
  passage: string;
  publication_date: string | Date | null;
  limitations: string | null;
  topic: string;
  text_rank: number | string;
  caution: boolean;
  claims: EvidenceClaim[] | string | null;
};

/** `column IN (values)` as parameters; an empty list matches nothing. */
function inList(column: SQL, values: readonly string[]): SQL {
  if (values.length === 0) return sql`false`;
  return sql`${column} IN (${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )})`;
}

const isoDate = (d: string | Date | null) => (d == null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));

export class PostgresEvidenceIndex implements EvidenceIndex {
  async search(q: IndexQuery): Promise<RetrievedPassage[]> {
    const db = requireDatabase();
    const primary = primaryKinds(q.focus);
    const patterns = q.focus === "recommendation" ? [...q.patternIds] : [];
    const claimPatterns = ["*", ...q.patternIds];
    // Terms are [a-z]+ from the catalog; joined as OR so any shared word ranks.
    const tsquery = q.terms.filter((w) => /^[a-z]+$/.test(w)).join(" | ");
    const rank = tsquery ? sql`ts_rank(c.tsv, to_tsquery('english', ${tsquery}))` : sql`0`;
    const direct = sql`(${inList(sql`t.kind`, primary)} AND t.value = ${q.interventionId})`;
    const viaPattern = sql`(t.kind = 'pattern' AND ${inList(sql`t.value`, patterns)})`;
    const tagRank = sql`max(CASE WHEN ${direct} THEN 2 WHEN ${viaPattern} THEN 1 ELSE 0 END)`;
    const result = await db.execute(sql`
      SELECT c.evidence_id, c.source_id, s.title AS source_title, coalesce(c.source_url, s.url) AS source_url,
             c.section, c.passage, c.publication_date, c.limitations,
             CASE
               WHEN bool_or(${direct}) THEN ${q.interventionId}
               ELSE (array_agg(t.value ORDER BY t.value) FILTER (WHERE ${viaPattern}))[1]
             END AS topic,
             ${rank} AS text_rank,
             bool_or(t.kind = 'caution' AND t.value = ${q.interventionId}) AS caution,
             ${tagRank} AS tag_rank,
             coalesce((
               SELECT jsonb_agg(jsonb_build_object(
                 'claimId', ec.id,
                 'relationship', ec.relationship,
                 'interventionId', ec.intervention_id,
                 'patternId', CASE WHEN ec.pattern_id = '*' THEN NULL ELSE ec.pattern_id END,
                 'claimText', ec.claim_text,
                 'ageGroups', ec.age_groups,
                 'communicationMethods', ec.communication_methods,
                 'limitations', ec.limitations,
                 'safetyConsiderations', ec.safety_considerations,
                 'contextualInformation', ec.contextual_information,
                 'reviewedBy', ec.reviewed_by,
                 'reviewerRole', ec.reviewer_role,
                 'reviewedOn', ec.reviewed_on
               ) ORDER BY ec.id)
               FROM rag_evidence_claims ec
               WHERE ec.chunk_id = c.id
                 AND ec.status = 'approved'
                 AND ec.intervention_id = ${q.interventionId}
                 AND ${inList(sql`ec.pattern_id`, claimPatterns)}
                 AND EXISTS (
                   SELECT 1 FROM rag_chunk_tags it
                   WHERE it.chunk_id = c.id AND it.kind = 'intervention'
                     AND it.value = ec.intervention_id AND it.status = 'approved'
                 )
             ), '[]'::jsonb) AS claims
      FROM rag_chunks c
      JOIN rag_sources s ON s.source_id = c.source_id
      JOIN rag_chunk_tags t ON t.chunk_id = c.id AND t.status = 'approved'
      WHERE s.permission_status = 'granted' AND s.review_due >= ${q.today}::date
        -- F-13: narrow to chunks with a matching tag first (uses rag_chunk_tags_lookup). A semi-join, so every
        -- approved tag of a surviving chunk still reaches the aggregates (topic, caution); HAVING states the rule.
        AND c.id IN (
          SELECT ft.chunk_id FROM rag_chunk_tags ft
          WHERE ft.status = 'approved'
            AND ((${inList(sql`ft.kind`, primary)} AND ft.value = ${q.interventionId})
              OR (ft.kind = 'pattern' AND ${inList(sql`ft.value`, patterns)}))
        )
      GROUP BY c.id, s.source_id
      HAVING ${tagRank} > 0
      ORDER BY tag_rank DESC, text_rank DESC, c.evidence_id ASC
      LIMIT ${q.limit}`);
    const rows = (Array.isArray(result) ? result : (result as unknown as { rows: Row[] }).rows) as Row[];
    return rows.map((r) => {
      const claims = (typeof r.claims === "string" ? JSON.parse(r.claims) : r.claims ?? []) as EvidenceClaim[];
      return {
        caution:
          r.caution === true ||
          claims.some(
            (claim) =>
              claim.relationship === "limits" ||
              claim.relationship === "contradicts" ||
              claim.safetyConsiderations.length > 0,
          ),
        record: {
          evidenceId: r.evidence_id,
          sourceId: r.source_id,
          sourceTitle: r.source_title,
          sourceUrl: r.source_url,
          sourceSection: r.section,
          passage: r.passage,
          topic: r.topic,
          retrievalScore: Number(r.text_rank),
          publicationDate: isoDate(r.publication_date),
          retrievedAt: q.retrievedAt,
          limitations: r.limitations,
          claims,
        },
      };
    });
  }
}

/** The index the recommendations route searches: Postgres when there is a database, else an empty corpus (all E3). */
export function defaultEvidenceIndex(): EvidenceIndex {
  return isDatabaseConfigured ? new PostgresEvidenceIndex() : new MemoryEvidenceIndex([], []);
}
// Task (PR #310): a RAG claim is withdrawn when its passage's intervention tag is rejected.
