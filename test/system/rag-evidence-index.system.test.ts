/** @vitest-environment node */
/**
 * RAG-2 on real Postgres (2026-10-28): the live check found every search failing with a SQL syntax error, which the
 * in-memory index never showed. This runs the Postgres index itself on a synthetic source: only approved tags from a
 * granted, current source match; a caution tag is reported; nothing else leaks in. Its rows are removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../../server/db";
import { PostgresEvidenceIndex } from "../../server/rag/evidenceIndex";
import { retrieveEvidence } from "../../server/rag/retrieve";
import { annotate } from "../../shared/rag/annotate";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const STAMP = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const GRANTED = `sys-rag-ok-${STAMP}`;
const PENDING = `sys-rag-pending-${STAMP}`;
const IV = "PRE_TRANSITION_VISUAL_SCHEDULE";
const NOW = new Date("2026-10-28T12:00:00Z");

async function source(sourceId: string, permission: "granted" | "pending") {
  await db!.execute(sql`
    INSERT INTO rag_sources (source_id, title, publisher, url, licence, permission_status, permission_ref, perspective, review_due)
    VALUES (${sourceId}, 'Synthetic system source', 'Test', 'https://example.invalid/s', 'test', ${permission},
            ${permission === "granted" ? "TEST" : null}, 'professional', '2099-12-31')`);
}

async function passage(sourceId: string, evidenceId: string, text: string, tags: [kind: string, status: string, value?: string][]) {
  const rows = await db!.execute(sql`
    INSERT INTO rag_chunks (evidence_id, source_id, section, passage, limitations)
    VALUES (${evidenceId}, ${sourceId}, 'Transitions', ${text}, 'Synthetic limitation') RETURNING id`);
  const id = ((Array.isArray(rows) ? rows : (rows as unknown as { rows: { id: number }[] }).rows)[0] as { id: number }).id;
  for (const [kind, status, value = IV] of tags) {
    await db!.execute(sql`
      INSERT INTO rag_chunk_tags (chunk_id, kind, value, status, approved_by, approved_on)
      VALUES (${id}, ${kind}, ${value}, ${status}, ${status === "approved" ? "system test" : null}, ${status === "approved" ? "2026-10-28" : null})`);
  }
  return id;
}

/** An approved claim with every reviewer field, proposed and reviewed by different people (as the table requires). */
async function approvedClaim(chunkId: number, interventionId: string, claimText: string) {
  await db!.execute(sql`
    INSERT INTO rag_evidence_claims (chunk_id, relationship, intervention_id, claim_text, limitations, proposed_by, status,
                                     reviewed_by, reviewer_role, reviewed_on)
    VALUES (${chunkId}, 'limits', ${interventionId}, ${claimText}, 'Synthetic claim limitation', 'system proposer',
            'approved', 'system reviewer', 'multidisciplinary', '2026-12-07')`);
}

describeSystem("RAG evidence index on Postgres (RAG-2)", () => {
  beforeAll(async () => {
    await source(GRANTED, "granted");
    await source(PENDING, "pending");
    await passage(GRANTED, `${GRANTED}:a:1`, "Use a transition visual before changes.", [["intervention", "approved"]]);
    await passage(GRANTED, `${GRANTED}:b:1`, "A visual before a transition, with care.", [["intervention", "approved"], ["caution", "approved"]]);
    await passage(GRANTED, `${GRANTED}:c:1`, "Transition visual, only proposed.", [["intervention", "proposed"]]);
    await passage(PENDING, `${PENDING}:a:1`, "Transition visual from a source without permission.", [["intervention", "approved"]]);
  });

  afterAll(async () => {
    // Only this run's two sources; their passages and tags go with them (ON DELETE CASCADE).
    await db!.execute(sql`DELETE FROM rag_sources WHERE source_id IN (${GRANTED}, ${PENDING})`);
  });

  it("finds only approved passages from the granted source, and reports the caution (E2)", async () => {
    const retrieved = await retrieveEvidence(new PostgresEvidenceIndex(), [{ interventionId: IV, patternIds: [] }], { now: NOW, budgetMs: 5000 });
    expect(retrieved).not.toBeNull();
    const ours = retrieved!.get(IV)!.filter((p) => p.record.evidenceId.includes(STAMP));
    expect(ours.map((p) => p.record.evidenceId).sort()).toEqual([`${GRANTED}:a:1`, `${GRANTED}:b:1`]);
    const evidence = annotate([IV], new Map([[IV, ours]])).byIntervention[IV];
    expect(evidence.rule).toBe("E2");
    expect(evidence.cautions).toContain("Synthetic limitation");
    expect(evidence.records[0]).toMatchObject({ sourceTitle: "Synthetic system source", sourceSection: "Transitions", topic: IV });
  });
});

// 2026-12-07: a real ingestion run showed an approved claim still reaching caregivers through a pattern tag after its
// passage's intervention tag was rejected. A claim is shown only while that tag stays approved.
const CLAIMS_SOURCE = `sys-rag-claims-${STAMP}`;
const CLAIM_IV = "PREPARE_QUIET_SPACE";
const PATTERN = "A_B_HIGH_CORRELATION";

describeSystem("RAG evidence claims on Postgres follow their passage's intervention tag", () => {
  beforeAll(async () => {
    await source(CLAIMS_SOURCE, "granted");
    const rejected = await passage(CLAIMS_SOURCE, `${CLAIMS_SOURCE}:rejected:1`, "A quiet space passage whose tag was rejected.", [
      ["intervention", "rejected", CLAIM_IV],
      ["pattern", "approved", PATTERN],
    ]);
    await approvedClaim(rejected, CLAIM_IV, "Withdrawn with its tag.");
    const kept = await passage(CLAIMS_SOURCE, `${CLAIMS_SOURCE}:approved:1`, "A quiet space passage with an approved tag.", [
      ["intervention", "approved", CLAIM_IV],
      ["pattern", "approved", PATTERN],
    ]);
    await approvedClaim(kept, CLAIM_IV, "Shown with its tag.");
  });

  afterAll(async () => {
    // Only this block's source; its passages, tags and claims go with it (ON DELETE CASCADE).
    await db!.execute(sql`DELETE FROM rag_sources WHERE source_id = ${CLAIMS_SOURCE}`);
  });

  it("returns the passage through the pattern tag without the withdrawn claim, and keeps the claim whose tag is approved", async () => {
    const retrieved = await retrieveEvidence(new PostgresEvidenceIndex(), [{ interventionId: CLAIM_IV, patternIds: [PATTERN] }], {
      now: NOW,
      budgetMs: 5000,
    });
    expect(retrieved).not.toBeNull();
    const byId = new Map(retrieved!.get(CLAIM_IV)!.map((p) => [p.record.evidenceId, p]));

    const withdrawn = byId.get(`${CLAIMS_SOURCE}:rejected:1`);
    expect(withdrawn?.record.topic).toBe(PATTERN);
    expect(withdrawn?.record.claims).toEqual([]);
    expect(withdrawn?.caution).toBe(false);

    expect(byId.get(`${CLAIMS_SOURCE}:approved:1`)?.record.claims.map((c) => c.claimText)).toEqual(["Shown with its tag."]);
  });
});

// F-13 (docs/backlog/F-13-rag-query-tag-filter.md): the query narrows to chunks with a matching tag before grouping.
// These pin what that filter must not change: a chunk's other tags still count, and nothing unmatched comes back.
const F13_SOURCE = `sys-rag-f13-${STAMP}`;
const F13_IV = "REVIEW_SENSORY_ENVIRONMENT";
const F13_OTHER_IV = "REDUCE_TABLET_COMPLEXITY";
const F13_PATTERN = "A_B_HIGH_CORRELATION";

describeSystem("RAG evidence index on Postgres: only matching chunks, with all their tags (F-13)", () => {
  beforeAll(async () => {
    await source(F13_SOURCE, "granted");
    await passage(F13_SOURCE, `${F13_SOURCE}:pattern-caution:1`, "Offer a choice when the pattern shows.", [
      ["pattern", "approved", F13_PATTERN],
      ["caution", "approved", F13_IV],
    ]);
    await passage(F13_SOURCE, `${F13_SOURCE}:caution-only:1`, "A caution about choice boards.", [["caution", "approved", F13_IV]]);
    await passage(F13_SOURCE, `${F13_SOURCE}:other-iv:1`, "A quiet space passage.", [["intervention", "approved", F13_OTHER_IV]]);
    await passage(F13_SOURCE, `${F13_SOURCE}:tips:1`, "A caregiver tip for choice boards.", [["caregiver_tips", "approved", F13_IV]]);
  });

  afterAll(async () => {
    // Only this block's source; its passages and tags go with it (ON DELETE CASCADE).
    await db!.execute(sql`DELETE FROM rag_sources WHERE source_id = ${F13_SOURCE}`);
  });

  async function ours(focus: "recommendation" | "barriers") {
    const retrieved = await retrieveEvidence(
      new PostgresEvidenceIndex(),
      [{ interventionId: F13_IV, patternIds: [F13_PATTERN], focus }],
      { now: NOW, budgetMs: 5000 },
    );
    expect(retrieved).not.toBeNull();
    return new Map(retrieved!.get(F13_IV)!.filter((p) => p.record.evidenceId.includes(STAMP)).map((p) => [p.record.evidenceId, p]));
  }

  it("returns a pattern-only match with its caution, and nothing without a matching tag", async () => {
    // Act
    const byId = await ours("recommendation");

    // Assert
    expect([...byId.keys()]).toEqual([`${F13_SOURCE}:pattern-caution:1`]);
    const hit = byId.get(`${F13_SOURCE}:pattern-caution:1`)!;
    expect(hit.record.topic).toBe(F13_PATTERN);
    expect(hit.caution).toBe(true);
  });

  it("barriers focus matches caregiver tips directly and ignores pattern tags", async () => {
    // Act
    const byId = await ours("barriers");

    // Assert
    expect([...byId.keys()]).toEqual([`${F13_SOURCE}:tips:1`]);
    expect(byId.get(`${F13_SOURCE}:tips:1`)!.record.topic).toBe(F13_IV);
  });
});
