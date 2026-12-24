/** @vitest-environment node */
/**
 * RAG-1/RAG-2 (ADR-015): evidence annotates, it never decides. Retrieval reads only approved tags on passages
 * from permitted, fresh sources; queries hold BLM ids only; a timeout or error attaches nothing.
 * The corpus is synthetic: no real source text is used.
 */
import { describe, expect, it, vi } from "vitest";
import { annotate } from "@shared/rag/annotate";
import { EVIDENCE_COPY } from "@shared/rag/evidence";
import { chunkTagSchema } from "@shared/rag/tags";
import { MemoryEvidenceIndex, type EvidenceIndex, type MemoryChunk, type MemorySource } from "./evidenceIndex";
import { catalogTerms, evidenceQuerySchema, retrieveEvidence, RETRIEVAL_VOCABULARY } from "./retrieve";
import { INTERVENTION_CATALOG } from "@shared/behavior/interventionCatalog";
import { assertSourceUsable, isSourceUsable, ragSourceInputSchema } from "./sources";
import { evidenceIds, proposeTags, splitPassages } from "./ingest";
import { isRagEvidenceEnabled } from "./ragEnabled";
import { scheduleEvidenceWeightsJob } from "./evidenceWeightsJob";
import type { IStorage } from "../storage/types";

const IV = "PRE_TRANSITION_VISUAL_SCHEDULE";
const P = "A_B_HIGH_CORRELATION";
const NOW = new Date("2026-10-17T12:00:00Z");

const sources: MemorySource[] = [
  { sourceId: "syn-ok", title: "Synthetic OK", url: "https://example.invalid/ok", permissionStatus: "granted", reviewDue: "2027-12-31" },
  { sourceId: "syn-pending", title: "Synthetic pending", url: null, permissionStatus: "pending", reviewDue: "2027-12-31" },
  { sourceId: "syn-expired", title: "Synthetic expired", url: null, permissionStatus: "granted", reviewDue: "2020-01-01" },
];
type Status = "proposed" | "approved" | "rejected";
const tag = (kind: MemoryChunk["tags"][number]["kind"], value: string, status: Status = "approved") => ({ kind, value, status });
const chunk = (evidenceId: string, sourceId: string, passage: string, tags: MemoryChunk["tags"], limitations: string | null = null): MemoryChunk => ({
  evidenceId,
  sourceId,
  section: null,
  passage,
  sourceUrl: null,
  publicationDate: null,
  limitations,
  tags,
});
const chunks: MemoryChunk[] = [
  chunk("syn-ok:a:1", "syn-ok", "A transition visual schedule helps before changes.", [tag("intervention", IV)], "Small studies"),
  chunk("syn-ok:b:1", "syn-ok", "Recurring antecedent behavior correlation.", [tag("pattern", P)]),
  chunk("syn-ok:c:1", "syn-ok", "Use a visual before transition with care.", [tag("intervention", IV), tag("caution", IV)], "Not for all ages"),
  chunk("syn-ok:d:1", "syn-ok", "Transition visual schedule.", [tag("intervention", IV, "proposed")]),
  chunk("syn-ok:e:1", "syn-ok", "When a schedule is hard to start, try one picture.", [tag("barriers", IV)]),
  chunk("syn-ok:f:1", "syn-ok", "Another visual schedule note.", [tag("intervention", IV)]),
  chunk("syn-ok:g:1", "syn-ok", "Yet another visual schedule note.", [tag("intervention", IV)]),
  chunk("syn-pending:a:1", "syn-pending", "Transition visual schedule.", [tag("intervention", IV)]),
  chunk("syn-expired:a:1", "syn-expired", "Transition visual schedule.", [tag("intervention", IV)]),
];
const index = new MemoryEvidenceIndex(sources, chunks);
const ids = (m: Map<string, { record: { evidenceId: string } }[]> | null, key: string) => m?.get(key)?.map((p) => p.record.evidenceId);

describe("retrieval (RAG-2)", () => {
  it("returns at most 3 approved passages from permitted, fresh sources, in a fixed order", async () => {
    const got = await retrieveEvidence(index, [{ interventionId: IV, patternIds: [P] }], { now: NOW });
    const first = ids(got, IV);
    expect(first).toHaveLength(3);
    for (const excluded of ["syn-ok:d:1", "syn-pending:a:1", "syn-expired:a:1"]) expect(first).not.toContain(excluded);
    expect(ids(await retrieveEvidence(index, [{ interventionId: IV, patternIds: [P] }], { now: NOW }), IV)).toEqual(first);
  });

  it.each<Status>(["proposed", "rejected"])("a passage whose only tag is %s is never returned", async (status) => {
    const only = new MemoryEvidenceIndex(sources, [chunk("syn-ok:z:1", "syn-ok", "Transition visual schedule.", [tag("intervention", IV, status)])]);
    expect(ids(await retrieveEvidence(only, [{ interventionId: IV, patternIds: [] }], { now: NOW }), IV)).toEqual([]);
  });

  it("ranks the intervention's own passages above a supporting pattern's", async () => {
    const got = await retrieveEvidence(index, [{ interventionId: IV, patternIds: [P] }], { now: NOW });
    expect(ids(got, IV)).not.toContain("syn-ok:b:1");
  });

  it("falls back to a supporting pattern's passage when the intervention has none", async () => {
    const got = await retrieveEvidence(index, [{ interventionId: "PREPARE_QUIET_SPACE", patternIds: [P] }], { now: NOW });
    expect(ids(got, "PREPARE_QUIET_SPACE")).toEqual(["syn-ok:b:1"]);
  });

  it("the barriers focus returns only barrier and caregiver-tip passages (5.F F-2)", async () => {
    const got = await retrieveEvidence(index, [{ interventionId: IV, patternIds: [P], focus: "barriers" }], { now: NOW });
    expect(ids(got, IV)).toEqual(["syn-ok:e:1"]);
  });

  it("returns only reviewed claims and preserves context, safety, contradictions, and passage provenance", async () => {
    const contextual: MemoryChunk = {
      ...chunk("syn-ok:claims:1", "syn-ok", "A reviewed passage about visual schedules.", [tag("intervention", IV)]),
      claims: [
        {
          claimId: 1,
          relationship: "contradicts",
          interventionId: IV,
          patternId: P,
          claimText: "The strategy did not help every participant in this setting.",
          ageGroups: ["school age"],
          communicationMethods: ["AAC", "speech"],
          limitations: "Small sample",
          safetyConsiderations: ["Stop if distress increases."],
          contextualInformation: "Reviewed in a classroom setting.",
          status: "approved",
          reviewedBy: "Clinical reviewer",
          reviewerRole: "multidisciplinary",
          reviewedOn: "2026-10-17",
        },
        {
          claimId: 2,
          relationship: "supports",
          interventionId: IV,
          patternId: null,
          claimText: "This unreviewed statement must not be returned.",
          ageGroups: [],
          communicationMethods: [],
          limitations: null,
          safetyConsiderations: [],
          contextualInformation: null,
          status: "proposed",
          reviewedBy: null,
          reviewerRole: null,
          reviewedOn: null,
        },
      ],
    };
    const got = await retrieveEvidence(new MemoryEvidenceIndex(sources, [contextual]), [
      { interventionId: IV, patternIds: [P] },
    ], { now: NOW });
    const passage = got?.get(IV)?.[0];
    expect(passage?.caution).toBe(true);
    expect(passage?.record.evidenceId).toBe("syn-ok:claims:1");
    expect(passage?.record.claims).toEqual([
      expect.objectContaining({
        claimId: 1,
        relationship: "contradicts",
        ageGroups: ["school age"],
        communicationMethods: ["AAC", "speech"],
        safetyConsiderations: ["Stop if distress increases."],
        reviewedBy: "Clinical reviewer",
        reviewerRole: "multidisciplinary",
      }),
    ]);
    expect(annotate([IV], got!).byIntervention[IV].cautions).toEqual([
      EVIDENCE_COPY.caution,
      "Small sample",
      "Stop if distress increases.",
    ]);
  });

  it("withdraws an approved claim once its passage's intervention tag is rejected, even when the passage is still reached through a pattern tag", async () => {
    // Found 2026-12-07 in a real ingestion run: the claim stayed visible through the pattern tag after the reviewer
    // rejected the intervention tag it was approved under.
    const reviewedClaim = (claimId: number) => ({
      claimId,
      relationship: "limits" as const,
      interventionId: IV,
      patternId: null,
      claimText: `Reviewed claim ${claimId}.`,
      ageGroups: [],
      communicationMethods: [],
      limitations: "Small sample",
      safetyConsiderations: [],
      contextualInformation: null,
      status: "approved" as const,
      reviewedBy: "Clinical reviewer",
      reviewerRole: "multidisciplinary" as const,
      reviewedOn: "2026-12-07",
    });
    const withdrawn: MemoryChunk = {
      ...chunk("syn-ok:tag-rejected:1", "syn-ok", "A passage whose intervention tag was rejected.", [
        tag("intervention", IV, "rejected"),
        tag("pattern", P),
      ]),
      claims: [reviewedClaim(10)],
    };
    const kept: MemoryChunk = {
      ...chunk("syn-ok:tag-approved:1", "syn-ok", "A passage whose intervention tag is approved.", [
        tag("intervention", IV),
        tag("pattern", P),
      ]),
      claims: [reviewedClaim(11)],
    };
    const got = await retrieveEvidence(new MemoryEvidenceIndex(sources, [withdrawn, kept]), [
      { interventionId: IV, patternIds: [P] },
    ], { now: NOW });
    const byId = new Map(got?.get(IV)?.map((p) => [p.record.evidenceId, p]));

    // Deny: the passage itself still comes back through the approved pattern tag, but without the claim,
    // and the withdrawn "limits" claim no longer raises a caution.
    const passage = byId.get("syn-ok:tag-rejected:1");
    expect(passage?.record.topic).toBe(P);
    expect(passage?.record.claims).toEqual([]);
    expect(passage?.caution).toBe(false);
    // Allow: the same claim shape on a passage that keeps its approved intervention tag is shown.
    expect(byId.get("syn-ok:tag-approved:1")?.record.claims.map((c) => c.claimId)).toEqual([11]);
  });

  it("a query holds BLM ids only: anything else is rejected", () => {
    expect(evidenceQuerySchema.safeParse({ interventionId: IV, patternIds: [], note: "child said..." }).success).toBe(false);
    expect(evidenceQuerySchema.safeParse({ interventionId: "MADE_UP", patternIds: [] }).success).toBe(false);
  });

  it("search words come only from the fixed vocabulary for the ids", () => {
    expect(catalogTerms(IV, [P]).every((w) => /^[a-z]+$/.test(w))).toBe(true);
    expect(catalogTerms(IV, [])).toContain("visual");
  });

  // 2026-10-27: caregiver copy was rewritten in plain words; what RAG searches for must not move with it.
  it("the caregiver title does not decide the search words: every intervention has its own vocabulary", () => {
    for (const id of Object.keys(INTERVENTION_CATALOG) as (keyof typeof INTERVENTION_CATALOG)[]) {
      expect(RETRIEVAL_VOCABULARY[id], id).toBeTruthy();
    }
    expect(catalogTerms("PRE_TRANSITION_VISUAL_SCHEDULE", [])).toEqual(["changes", "transition", "use", "visual"]);
  });

  it("a timeout or an index error returns null (no evidence), never a partial answer", async () => {
    const slow: EvidenceIndex = { search: () => new Promise((r) => setTimeout(() => r([]), 200)) };
    const broken: EvidenceIndex = { search: () => Promise.reject(new Error("db down")) };
    expect(await retrieveEvidence(slow, [{ interventionId: IV, patternIds: [] }], { now: NOW, budgetMs: 20 })).toBeNull();
    expect(await retrieveEvidence(broken, [{ interventionId: IV, patternIds: [] }], { now: NOW })).toBeNull();
  });
});

describe("E1–E3 annotation (RAG-1 §2.3)", () => {
  it("E2 when an attached passage has an approved caution; cautions carry the approved text and its limitations", async () => {
    const got = await retrieveEvidence(index, [{ interventionId: IV, patternIds: [P] }, { interventionId: "PREPARE_QUIET_SPACE", patternIds: [] }], { now: NOW });
    const set = annotate([IV, "PREPARE_QUIET_SPACE"], got!);
    expect(set.byIntervention[IV]).toMatchObject({ rule: "E2", cautions: [EVIDENCE_COPY.caution, "Not for all ages"] });
    expect(set.byIntervention.PREPARE_QUIET_SPACE).toEqual({ rule: "E3", records: [], cautions: [] });
  });

  it("E1 with passages and no caution", () => {
    const record = { evidenceId: "x:a:1", sourceId: "x", sourceTitle: "X", sourceUrl: null, sourceSection: null, passage: "p", topic: IV, retrievalScore: 1, publicationDate: null, retrievedAt: NOW.toISOString(), limitations: null };
    expect(annotate([IV], new Map([[IV, [{ record, caution: false }]]])).byIntervention[IV]).toEqual({ rule: "E1", records: [record], cautions: [] });
  });

  it("annotates exactly the interventions given, in their order, and nothing else", () => {
    expect(Object.keys(annotate(["B_ID", "A_ID"], new Map()).byIntervention)).toEqual(["B_ID", "A_ID"]);
  });
});

describe("source registry and ingestion (RAG-2)", () => {
  it("a source is usable only when granted and not past review", () => {
    expect(isSourceUsable({ sourceId: "s", permissionStatus: "granted", reviewDue: "2026-10-17" }, "2026-10-17")).toBe(true);
    expect(isSourceUsable({ sourceId: "s", permissionStatus: "granted", reviewDue: "2026-10-16" }, "2026-10-17")).toBe(false);
    expect(() => assertSourceUsable({ sourceId: "s", permissionStatus: "pending", reviewDue: "2027-01-01" }, "2026-10-17")).toThrow(/no recorded permission/);
  });

  it("a granted source must cite its permission", () => {
    const base = { sourceId: "s", title: "T", publisher: "P", url: null, licence: "L", perspective: "organizational", reviewDue: "2027-01-01" };
    expect(ragSourceInputSchema.safeParse({ ...base, permissionStatus: "granted", permissionRef: null }).success).toBe(false);
    expect(ragSourceInputSchema.safeParse({ ...base, permissionStatus: "granted", permissionRef: "Letter 2026-10-01" }).success).toBe(true);
  });

  it("splits by heading with stable evidence ids, and only proposes tags", () => {
    const passages = splitPassages("# Guide\nIntro.\n\n## Visual schedules\nA visual schedule before a transition helps.\n\n## Other\nNothing.");
    expect(passages.map((p) => p.section)).toEqual(["Guide", "Visual schedules", "Other"]);
    expect(evidenceIds("syn", passages)).toEqual(["syn:guide:1", "syn:visual-schedules:1", "syn:other:1"]);
    expect(proposeTags(passages[1])).toEqual([{ kind: "intervention", value: IV }]);
  });

  it("a tag must name a BLM id of its kind", () => {
    expect(chunkTagSchema.safeParse({ kind: "pattern", value: P }).success).toBe(true);
    expect(chunkTagSchema.safeParse({ kind: "pattern", value: IV }).success).toBe(false);
    expect(chunkTagSchema.safeParse({ kind: "caution", value: "anything" }).success).toBe(false);
  });
});

// 3.10 / AUDIT-029: the ragEvidence reader (moved from its own file). Off unless explicitly on, in every environment.
const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv;

describe("isRagEvidenceEnabled (3.10)", () => {
  it.each(["production", "development", "test"])("is off by default when NODE_ENV=%s", (nodeEnv) => {
    expect(isRagEvidenceEnabled(env({ NODE_ENV: nodeEnv }))).toBe(false);
  });

  it.each(["1", "true", "yes"])("is on only for an explicit on value (%s), production included", (value) => {
    expect(isRagEvidenceEnabled(env({ NODE_ENV: "production", RAG_EVIDENCE: value }))).toBe(true);
  });

  it.each(["0", "false", "maybe", ""])("stays off for an off or unreadable value (%j)", (value) => {
    expect(isRagEvidenceEnabled(env({ NODE_ENV: "production", RAG_EVIDENCE: value }))).toBe(false);
  });

  it("reads its own flag, not Learn & Play's", () => {
    expect(isRagEvidenceEnabled(env({ NODE_ENV: "production", ENABLE_LEARN_AND_PLAY: "1" }))).toBe(false);
  });
});

// D-21: the passage-weights job is scheduled only while source evidence is on.
describe("scheduleEvidenceWeightsJob (D-21)", () => {
  const storage = {} as IStorage;

  it("schedules nothing with RAG off", () => {
    const every = vi.fn();
    expect(scheduleEvidenceWeightsJob(storage, { enabled: false, every: every as unknown as typeof setInterval })).toBeNull();
    expect(every).not.toHaveBeenCalled();
  });

  it("schedules the job once a day with RAG on", () => {
    const timer = {} as ReturnType<typeof setInterval>;
    const every = vi.fn(() => timer);
    expect(scheduleEvidenceWeightsJob(storage, { enabled: true, every: every as unknown as typeof setInterval })).toBe(timer);
    expect(every).toHaveBeenCalledOnce();
    expect(every).toHaveBeenCalledWith(expect.any(Function), 24 * 60 * 60 * 1000);
  });
});
