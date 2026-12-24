/** @vitest-environment node */
/**
 * F-7 on real Postgres (docs/backlog/F-7-crisis-trigger-race.md). Two evaluations for one child at once: the unique
 * index lets one insert per trigger win, the loser skips that trigger without throwing, and every trigger is recorded
 * exactly once. Needs DATABASE_URL pointing at a disposable database.
 */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";
import { persistNewCrisisTriggers, type CrisisEvaluationResult } from "../../server/crisisEngine";

const hasDatabase = Boolean(process.env.DATABASE_URL?.trim());
const describeDb = hasDatabase ? describe : describe.skip;

describeDb("crisis trigger insert race on Postgres (F-7)", () => {
  const storage = new DatabaseStorage();

  afterAll(async () => {
    await pool.end().catch(() => undefined);
  });

  it("records each trigger once and throws in neither evaluation", async () => {
    // Arrange
    const user = await storage.createUser({
      email: `crisis-race-${randomUUID()}@example.com`,
      passwordHash: "h",
      name: "Crisis Race",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: "Race Child",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const result: CrisisEvaluationResult = {
      triggered: [
        { triggerType: "pattern_threshold", severity: "warning", triggerPayload: { source: "a" } },
        { triggerType: "recommendation_neglect", severity: "warning", triggerPayload: { source: "b" } },
      ],
      suppressed: [],
      evaluated: [],
    };

    // Act
    const fired = await Promise.all([
      persistNewCrisisTriggers(child.id, result, storage),
      persistNewCrisisTriggers(child.id, result, storage),
    ]);

    // Assert
    expect(fired[0] + fired[1]).toBe(2);
    const { rows } = await pool.query(
      "SELECT trigger_type FROM crisis_events WHERE child_id = $1 AND status = 'open' ORDER BY trigger_type",
      [child.id],
    );
    expect(rows.map((r: { trigger_type: string }) => r.trigger_type)).toEqual(["pattern_threshold", "recommendation_neglect"]);
  });
});
