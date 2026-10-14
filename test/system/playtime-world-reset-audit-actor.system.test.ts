/** @vitest-environment node */
/**
 * AU-PLAY-05: a world-reset audit row must not block deleting the account that made the reset.
 * The actor is often not the child's owner (a linked therapist), so the row survives the actor's
 * account, as care_plan_replace_audit does: actor_user_id is NOT NULL with no foreign key
 * (review of PR #214).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

async function makeUser(role: "caregiver" | "therapist") {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return storage.createUser({ email: `reset-${role}-${stamp}@example.com`, passwordHash: "h", name: "U", role });
}

describeSystem("playtime_world_reset_audit actor (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("deleting the actor's account keeps the audit row and its actor id", async () => {
    const caregiver = await makeUser("caregiver");
    const therapist = await makeUser("therapist");
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "reset-child",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await pool!.query(
      `INSERT INTO playtime_world_reset_audit (child_id, actor_user_id, prior_item_count, prior_customization_count)
       VALUES ($1, $2, 3, 1)`,
      [child.id, therapist.id],
    );

    await pool!.query("DELETE FROM users WHERE id = $1", [therapist.id]);

    const { rows } = await pool!.query<{ actor_user_id: number }>(
      "SELECT actor_user_id FROM playtime_world_reset_audit WHERE child_id = $1",
      [child.id],
    );
    expect(rows).toEqual([{ actor_user_id: therapist.id }]);
  });

  it("the actor id is still required", async () => {
    const caregiver = await makeUser("caregiver");
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "reset-child-2",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await expect(
      pool!.query(
        `INSERT INTO playtime_world_reset_audit (child_id, actor_user_id, prior_item_count, prior_customization_count)
         VALUES ($1, NULL, 0, 0)`,
        [child.id],
      ),
    ).rejects.toThrow(/null value/);
  });
});
