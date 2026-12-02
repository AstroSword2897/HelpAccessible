/**
 * RAG-2 offline ingestion CLI (never an HTTP route; ADR-015 §5). Postgres only (DATABASE_URL).
 *
 *   register <source.json>                         record a source and its permission
 *   ingest <sourceId> <file.md>                    split a permitted source into passages; propose tags
 *   approve-tag <evidenceId> <kind> <value> <name> a named person approves one tag (only then retrievable)
 *   reject-tag <evidenceId> <kind> <value> <name>
 *   proposed                                       list tags awaiting a person's review
 *   propose-claim <evidenceId> <claim.json> <name>  add evidence context for review; the proposer is recorded
 *   approve-claim <claimId> <role> <name>           approve a claim after checking its passage (not its proposer)
 *   reject-claim <claimId> <role> <name>
 *   proposed-claims                                 list claims awaiting review
 *
 * Ingesting needs the source's recorded permission and an unexpired review date. Tags are only proposed here;
 * this tool never approves one on its own.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ragChunks, ragChunkTags, ragEvidenceClaims, ragSources } from "@shared/schema";
import { interventionIdSchema } from "@shared/behavior/interventionCatalog";
import { behaviorPatternIdSchema } from "@shared/behavior/patternTaxonomy";
import { evidenceRelationshipSchema } from "@shared/rag/evidence";
import { RETRIEVAL_VOCABULARY } from "./retrieve";
import { chunkTagSchema, type TagKind } from "@shared/rag/tags";
import { requireDatabase } from "../storage/helpers";
import { assertSourceUsable, ragSourceInputSchema, todayIso } from "./sources";

export type Passage = { section: string | null; passage: string };

const MAX_PASSAGE_CHARS = 1200;

export const evidenceClaimInputSchema = z.object({
  relationship: evidenceRelationshipSchema,
  interventionId: interventionIdSchema,
  patternId: behaviorPatternIdSchema.nullable().optional(),
  claimText: z.string().trim().min(1),
  ageGroups: z.array(z.string().trim().min(1)).default([]),
  communicationMethods: z.array(z.string().trim().min(1)).default([]),
  limitations: z.string().trim().min(1).nullable().optional(),
  safetyConsiderations: z.array(z.string().trim().min(1)).default([]),
  contextualInformation: z.string().trim().min(1).nullable().optional(),
});
const reviewerRoleSchema = z.enum(["behavior_clinical", "slp_aac", "multidisciplinary"]);
type ReviewerRole = z.infer<typeof reviewerRoleSchema>;

/** The reviewable content of a claim. Relationship, intervention and pattern are its identity (the unique key). */
export type ClaimContent = {
  claimText: string;
  ageGroups: readonly string[];
  communicationMethods: readonly string[];
  limitations: string | null;
  safetyConsiderations: readonly string[];
  contextualInformation: string | null;
};

const samePerson = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Why a claim can't be approved by this reviewer, or null when it can (owner review of #278, Gate 4):
 * - the proposer can't approve their own claim;
 * - claims about communication methods need an slp_aac or multidisciplinary reviewer;
 * - the passage must carry an approved intervention tag for the claim's intervention (a pattern tag is not enough).
 */
export function claimApprovalProblem(input: {
  claim: { proposedBy: string; interventionId: string; communicationMethods: readonly string[] };
  tags: readonly { kind: string; value: string; status: string }[];
  reviewer: string;
  reviewerRole: ReviewerRole;
}): string | null {
  const { claim, tags, reviewer, reviewerRole } = input;
  if (samePerson(reviewer, claim.proposedBy)) {
    return "a claim can't be approved by the person who proposed it";
  }
  if (claim.communicationMethods.length > 0 && reviewerRole === "behavior_clinical") {
    return "this claim includes communication methods and requires an slp_aac or multidisciplinary reviewer";
  }
  const tagged = tags.some((t) => t.status === "approved" && t.kind === "intervention" && t.value === claim.interventionId);
  if (!tagged) {
    return `its passage needs an approved intervention tag for ${claim.interventionId} first`;
  }
  return null;
}

/**
 * Why a claim can't be decided now, or null when it can: a decision is made once, while the claim is proposed. An
 * approved or rejected claim is never silently re-decided (that would overwrite who reviewed it); re-propose it.
 */
export function claimDecisionProblem(claim: {
  id: number;
  status: "proposed" | "approved" | "rejected";
  reviewedBy: string | null;
}): string | null {
  if (claim.status === "proposed") return null;
  return `claim ${claim.id} is already ${claim.status} by ${claim.reviewedBy ?? "unknown"}; re-propose it to review it again`;
}

const normalizedContent = (c: ClaimContent) =>
  JSON.stringify({
    claimText: c.claimText.trim(),
    ageGroups: [...new Set(c.ageGroups)].sort(),
    communicationMethods: [...new Set(c.communicationMethods)].sort(),
    limitations: c.limitations,
    safetyConsiderations: [...new Set(c.safetyConsiderations)].sort(),
    contextualInformation: c.contextualInformation,
  });

/**
 * What re-proposing a claim does (owner review of #278): identical content keeps any review; changed content returns
 * the claim to "proposed", and a cleared approval or rejection is named, never cleared silently.
 */
export function reproposalEffect(
  existing:
    | { id: number; status: "proposed" | "approved" | "rejected"; reviewedBy: string | null; reviewedOn: string | null; content: ClaimContent }
    | undefined,
  incoming: ClaimContent,
): { action: "insert" } | { action: "unchanged" } | { action: "reset"; warning: string | null } {
  if (!existing) return { action: "insert" };
  if (normalizedContent(existing.content) === normalizedContent(incoming)) return { action: "unchanged" };
  const warning =
    existing.status === "proposed"
      ? null
      : `claim ${existing.id}: re-proposal clears the ${existing.status} review by ${existing.reviewedBy ?? "unknown"} on ${existing.reviewedOn ?? "unknown date"}`;
  return { action: "reset", warning };
}

/** Splits markdown by headings; long sections are split on paragraph boundaries. Deterministic. */
export function splitPassages(markdown: string): Passage[] {
  const out: Passage[] = [];
  let section: string | null = null;
  let buffer: string[] = [];
  const flush = () => {
    const text = buffer.join("\n").trim();
    buffer = [];
    if (!text) return;
    let current = "";
    for (const para of text.split(/\n\s*\n/)) {
      if (current && current.length + para.length + 2 > MAX_PASSAGE_CHARS) {
        out.push({ section, passage: current.trim() });
        current = "";
      }
      current += (current ? "\n\n" : "") + para;
    }
    if (current.trim()) out.push({ section, passage: current.trim() });
  };
  for (const line of markdown.split("\n")) {
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      flush();
      section = heading[1].trim();
    } else {
      buffer.push(line);
    }
  }
  flush();
  return out;
}

const slug = (s: string | null) => (s ?? "intro").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "section";

/** Stable evidence id: source, section slug and the passage's position within the section. */
export function evidenceIds(sourceId: string, passages: readonly Passage[]): string[] {
  const seen = new Map<string, number>();
  return passages.map((p) => {
    const key = slug(p.section);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return `${sourceId}:${key}:${n}`;
  });
}

/** Proposed intervention tags: the passage mentions at least two words of its retrieval vocabulary. A person decides. */
export function proposeTags(passage: Passage): { kind: TagKind; value: string }[] {
  const text = `${passage.section ?? ""} ${passage.passage}`.toLowerCase();
  return Object.entries(RETRIEVAL_VOCABULARY).flatMap(([id, vocabulary]) => {
    const words = [...new Set(vocabulary.toLowerCase().match(/[a-z]{4,}/g) ?? [])];
    const hits = words.filter((w) => text.includes(w)).length;
    return hits >= 2 ? [{ kind: "intervention" as const, value: id }] : [];
  });
}

async function register(file: string) {
  const input = ragSourceInputSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const db = requireDatabase();
  await db
    .insert(ragSources)
    .values(input)
    .onConflictDoUpdate({ target: ragSources.sourceId, set: { ...input } });
  console.log(`registered ${input.sourceId} (${input.permissionStatus})`);
}

async function ingest(sourceId: string, file: string) {
  const db = requireDatabase();
  const [source] = await db.select().from(ragSources).where(eq(ragSources.sourceId, sourceId)).limit(1);
  if (!source) throw new Error(`unknown source ${sourceId}: register it first`);
  assertSourceUsable({ sourceId, permissionStatus: source.permissionStatus, reviewDue: String(source.reviewDue) }, todayIso());
  const passages = splitPassages(readFileSync(file, "utf8"));
  const ids = evidenceIds(sourceId, passages);
  let added = 0;
  let proposed = 0;
  for (const [i, p] of passages.entries()) {
    const [row] = await db
      .insert(ragChunks)
      .values({ evidenceId: ids[i], sourceId, section: p.section, passage: p.passage, sourceUrl: source.url })
      .onConflictDoNothing()
      .returning({ id: ragChunks.id });
    if (!row) continue;
    added++;
    for (const tag of proposeTags(p)) {
      await db.insert(ragChunkTags).values({ chunkId: row.id, ...tag }).onConflictDoNothing();
      proposed++;
    }
  }
  console.log(`${sourceId}: ${added} new passage(s), ${proposed} proposed tag(s) awaiting review`);
}

async function decideTag(evidenceId: string, kind: string, value: string, person: string, decision: "approved" | "rejected") {
  const tag = chunkTagSchema.parse({ kind, value });
  if (!person.trim()) throw new Error("a person's name is required to decide a tag");
  const db = requireDatabase();
  const [chunk] = await db.select({ id: ragChunks.id }).from(ragChunks).where(eq(ragChunks.evidenceId, evidenceId)).limit(1);
  if (!chunk) throw new Error(`unknown passage ${evidenceId}`);
  await db
    .insert(ragChunkTags)
    .values({ chunkId: chunk.id, ...tag, status: decision, approvedBy: person.trim(), approvedOn: todayIso() })
    .onConflictDoUpdate({
      target: [ragChunkTags.chunkId, ragChunkTags.kind, ragChunkTags.value],
      set: { status: decision, approvedBy: person.trim(), approvedOn: todayIso() },
    });
  console.log(`${evidenceId} ${tag.kind}=${tag.value}: ${decision} by ${person.trim()}`);
}

async function listProposed() {
  const db = requireDatabase();
  const rows = await db
    .select({ evidenceId: ragChunks.evidenceId, kind: ragChunkTags.kind, value: ragChunkTags.value })
    .from(ragChunkTags)
    .innerJoin(ragChunks, eq(ragChunks.id, ragChunkTags.chunkId))
    .where(and(eq(ragChunkTags.status, "proposed")));
  for (const r of rows) console.log(`${r.evidenceId}\t${r.kind}\t${r.value}`);
  console.log(`${rows.length} proposed tag(s)`);
}

async function proposeClaim(evidenceId: string, file: string, proposer: string) {
  if (!proposer.trim()) throw new Error("the proposer's name is required to propose a claim");
  const input = evidenceClaimInputSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  const db = requireDatabase();
  const [chunk] = await db.select({ id: ragChunks.id }).from(ragChunks).where(eq(ragChunks.evidenceId, evidenceId)).limit(1);
  if (!chunk) throw new Error(`unknown passage ${evidenceId}`);

  const identity = {
    chunkId: chunk.id,
    relationship: input.relationship,
    interventionId: input.interventionId,
    patternId: input.patternId ?? "*",
  };
  const content: ClaimContent = {
    claimText: input.claimText,
    ageGroups: [...new Set(input.ageGroups)],
    communicationMethods: [...new Set(input.communicationMethods)],
    limitations: input.limitations ?? null,
    safetyConsiderations: [...new Set(input.safetyConsiderations)],
    contextualInformation: input.contextualInformation ?? null,
  };
  // One transaction with a row lock, so a concurrent decision can't slip between the read and the write.
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(ragEvidenceClaims)
      .where(
        and(
          eq(ragEvidenceClaims.chunkId, identity.chunkId),
          eq(ragEvidenceClaims.relationship, identity.relationship),
          eq(ragEvidenceClaims.interventionId, identity.interventionId),
          eq(ragEvidenceClaims.patternId, identity.patternId),
        ),
      )
      .for("update")
      .limit(1);
    const effect = reproposalEffect(
      existing
        ? {
            id: existing.id,
            status: existing.status,
            reviewedBy: existing.reviewedBy,
            reviewedOn: existing.reviewedOn == null ? null : String(existing.reviewedOn),
            content: existing,
          }
        : undefined,
      content,
    );
    if (effect.action === "unchanged") {
      console.log(`claim ${existing!.id} for ${evidenceId} is unchanged; its ${existing!.status} status stands`);
      return;
    }
    const values = {
      ...identity,
      ...content,
      ageGroups: [...content.ageGroups],
      communicationMethods: [...content.communicationMethods],
      safetyConsiderations: [...content.safetyConsiderations],
      proposedBy: proposer.trim(),
      status: "proposed" as const,
      reviewedBy: null,
      reviewerRole: null,
      reviewedOn: null,
    };
    if (effect.action === "reset" && effect.warning) console.warn(`warning: ${effect.warning}`);
    const [claim] = existing
      ? await tx.update(ragEvidenceClaims).set(values).where(eq(ragEvidenceClaims.id, existing.id)).returning({ id: ragEvidenceClaims.id })
      : await tx.insert(ragEvidenceClaims).values(values).returning({ id: ragEvidenceClaims.id });
    console.log(`claim ${claim.id} proposed for ${evidenceId} by ${proposer.trim()}; it is not retrievable until another person approves it`);
  });
}

async function decideClaim(
  claimId: string,
  role: string,
  person: string,
  decision: "approved" | "rejected",
) {
  const id = z.coerce.number().int().positive().parse(claimId);
  const reviewerRole = reviewerRoleSchema.parse(role);
  if (!person.trim()) throw new Error("a person's name is required to decide a claim");
  const db = requireDatabase();
  // One transaction with row locks: the claim can't change, and its passage's tags can't be rejected, between the
  // checks and the update (review of the #278 split).
  await db.transaction(async (tx) => {
    const [claim] = await tx
      .select({
        id: ragEvidenceClaims.id,
        chunkId: ragEvidenceClaims.chunkId,
        interventionId: ragEvidenceClaims.interventionId,
        communicationMethods: ragEvidenceClaims.communicationMethods,
        proposedBy: ragEvidenceClaims.proposedBy,
        status: ragEvidenceClaims.status,
        reviewedBy: ragEvidenceClaims.reviewedBy,
      })
      .from(ragEvidenceClaims)
      .where(eq(ragEvidenceClaims.id, id))
      .for("update")
      .limit(1);
    if (!claim) throw new Error(`unknown claim ${id}`);
    const notDecidable = claimDecisionProblem(claim);
    if (notDecidable) throw new Error(notDecidable);
    if (decision === "approved") {
      const tags = await tx.select().from(ragChunkTags).where(eq(ragChunkTags.chunkId, claim.chunkId)).for("share");
      const problem = claimApprovalProblem({ claim, tags, reviewer: person, reviewerRole });
      if (problem) throw new Error(`claim ${id} cannot be approved: ${problem}`);
    }
    await tx
      .update(ragEvidenceClaims)
      .set({ status: decision, reviewedBy: person.trim(), reviewerRole, reviewedOn: todayIso() })
      .where(and(eq(ragEvidenceClaims.id, id), eq(ragEvidenceClaims.status, "proposed")));
  });
  console.log(`claim ${id}: ${decision} by ${person.trim()} (${reviewerRole})`);
}

async function listProposedClaims() {
  const db = requireDatabase();
  const rows = await db
    .select({
      id: ragEvidenceClaims.id,
      evidenceId: ragChunks.evidenceId,
      relationship: ragEvidenceClaims.relationship,
      interventionId: ragEvidenceClaims.interventionId,
      patternId: ragEvidenceClaims.patternId,
      claimText: ragEvidenceClaims.claimText,
    })
    .from(ragEvidenceClaims)
    .innerJoin(ragChunks, eq(ragChunks.id, ragEvidenceClaims.chunkId))
    .where(eq(ragEvidenceClaims.status, "proposed"));
  for (const row of rows) {
    console.log(
      `${row.id}\t${row.evidenceId}\t${row.relationship}\t${row.interventionId}\t${row.patternId}\t${row.claimText}`,
    );
  }
  console.log(`${rows.length} proposed claim(s)`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const [command, ...args] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = {
    register: () => register(args[0]),
    ingest: () => ingest(args[0], args[1]),
    "approve-tag": () => decideTag(args[0], args[1], args[2], args.slice(3).join(" "), "approved"),
    "reject-tag": () => decideTag(args[0], args[1], args[2], args.slice(3).join(" "), "rejected"),
    proposed: () => listProposed(),
    "propose-claim": () => proposeClaim(args[0], args[1], args.slice(2).join(" ")),
    "approve-claim": () => decideClaim(args[0], args[1], args.slice(2).join(" "), "approved"),
    "reject-claim": () => decideClaim(args[0], args[1], args.slice(2).join(" "), "rejected"),
    "proposed-claims": () => listProposedClaims(),
  };
  const run = command ? commands[command] : undefined;
  if (!run) {
    console.error(
      "usage: ingest.ts register|ingest|approve-tag|reject-tag|proposed|propose-claim|approve-claim|reject-claim|proposed-claims ...",
    );
    process.exit(2);
  }
  run()
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      console.error(`rag ingest: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
