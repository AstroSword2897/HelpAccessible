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
    return scored.slice(0, q.limit).map(({ c, source, textRank, caution, topic }) => ({
      caution,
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
      },
    }));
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
             ${tagRank} AS tag_rank
      FROM rag_chunks c
      JOIN rag_sources s ON s.source_id = c.source_id
      JOIN rag_chunk_tags t ON t.chunk_id = c.id AND t.status = 'approved'
      WHERE s.permission_status = 'granted' AND s.review_due >= ${q.today}::date
      GROUP BY c.id, s.source_id
      HAVING ${tagRank} > 0
      ORDER BY tag_rank DESC, text_rank DESC, c.evidence_id ASC
      LIMIT ${q.limit}`);
    const rows = (Array.isArray(result) ? result : (result as unknown as { rows: Row[] }).rows) as Row[];
    return rows.map((r) => ({
      caution: r.caution === true,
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
      },
    }));
  }
}

/** The index the recommendations route searches: Postgres when there is a database, else an empty corpus (all E3). */
export function defaultEvidenceIndex(): EvidenceIndex {
  return isDatabaseConfigured ? new PostgresEvidenceIndex() : new MemoryEvidenceIndex([], []);
}
