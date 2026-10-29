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

async function passage(sourceId: string, evidenceId: string, text: string, tags: [kind: string, status: string][]) {
  const rows = await db!.execute(sql`
    INSERT INTO rag_chunks (evidence_id, source_id, section, passage, limitations)
    VALUES (${evidenceId}, ${sourceId}, 'Transitions', ${text}, 'Synthetic limitation') RETURNING id`);
  const id = ((Array.isArray(rows) ? rows : (rows as unknown as { rows: { id: number }[] }).rows)[0] as { id: number }).id;
  for (const [kind, status] of tags) {
    await db!.execute(sql`
      INSERT INTO rag_chunk_tags (chunk_id, kind, value, status, approved_by, approved_on)
      VALUES (${id}, ${kind}, ${IV}, ${status}, ${status === "approved" ? "system test" : null}, ${status === "approved" ? "2026-10-28" : null})`);
  }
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
