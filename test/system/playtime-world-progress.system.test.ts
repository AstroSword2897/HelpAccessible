/** @vitest-environment node */
/**
 * AU-PLAY-05: world progression, customization and reset on Postgres (DatabaseStorage). The memory
 * store had tests; the database code had none (review of PR #215).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

async function makeChild() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await storage.createUser({ email: `world-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: `world-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { user, child };
}

async function auditRows(childId: number) {
  const { rows } = await pool!.query<{ actor_user_id: number; prior_item_count: number; prior_customization_count: number }>(
    "SELECT actor_user_id, prior_item_count, prior_customization_count FROM playtime_world_reset_audit WHERE child_id = $1",
    [childId],
  );
  return rows;
}

describeSystem("playtime world progress (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("earning an item is idempotent, including concurrent duplicates", async () => {
    const { child } = await makeChild();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => storage.recordWorldProgressIfNew(child.id, "dino_dig.ammonite")),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await storage.recordWorldProgressIfNew(child.id, "dino_dig.ammonite")).toBe(false);
    expect(await storage.getEarnedWorldItemIds(child.id)).toEqual(["dino_dig.ammonite"]);
  });

  it("collections are isolated across children", async () => {
    const a = await makeChild();
    const b = await makeChild();
    await storage.recordWorldProgressIfNew(a.child.id, "dino_dig.ammonite");
    await storage.recordWorldProgressIfNew(b.child.id, "train_station.dining_car");
    expect(await storage.getEarnedWorldItemIds(a.child.id)).toEqual(["dino_dig.ammonite"]);
    expect(await storage.getEarnedWorldItemIds(b.child.id)).toEqual(["train_station.dining_car"]);
  });

  it("customization merges choices and overwrites one option at a time", async () => {
    const { child } = await makeChild();
    await storage.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "blue");
    await storage.setPlaytimeWorldCustomizationChoice(child.id, "train_station.banner", "teal");
    await storage.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "yellow");
    expect((await storage.getPlaytimeWorldCustomization(child.id))?.choicesJson).toEqual({
      "dino_dig.pennant": "yellow",
      "train_station.banner": "teal",
    });
  });

  it("reset clears progress, customization and the visit pointer, and audits the actor and counts", async () => {
    const { user, child } = await makeChild();
    await storage.recordWorldProgressIfNew(child.id, "dino_dig.ammonite");
    await storage.recordWorldProgressIfNew(child.id, "dino_dig.sea_shell");
    await storage.setPlaytimeWorldCustomizationChoice(child.id, "dino_dig.pennant", "blue");
    await storage.setPlaytimeWorldVisit(child.id, "dino_dig");

    expect(await storage.resetPlaytimeWorld(child.id, user.id)).toEqual({ priorItemCount: 2, priorCustomizationCount: 1 });

    expect(await storage.getEarnedWorldItemIds(child.id)).toEqual([]);
    expect(await storage.getPlaytimeWorldCustomization(child.id)).toBeNull();
    expect(await storage.getPlaytimeWorldVisit(child.id)).toBeNull();
    expect(await auditRows(child.id)).toEqual([
      { actor_user_id: user.id, prior_item_count: 2, prior_customization_count: 1 },
    ]);
  });

  it("reset never touches another child's world", async () => {
    const a = await makeChild();
    const b = await makeChild();
    await storage.recordWorldProgressIfNew(a.child.id, "dino_dig.ammonite");
    await storage.recordWorldProgressIfNew(b.child.id, "dino_dig.ammonite");
    await storage.setPlaytimeWorldCustomizationChoice(b.child.id, "dino_dig.pennant", "blue");

    await storage.resetPlaytimeWorld(a.child.id, a.user.id);

    expect(await storage.getEarnedWorldItemIds(b.child.id)).toEqual(["dino_dig.ammonite"]);
    expect((await storage.getPlaytimeWorldCustomization(b.child.id))?.choicesJson).toEqual({ "dino_dig.pennant": "blue" });
    expect(await auditRows(b.child.id)).toEqual([]);
  });

  it("refuses an anonymous reset and changes nothing", async () => {
    const { child } = await makeChild();
    await storage.recordWorldProgressIfNew(child.id, "dino_dig.ammonite");
    await expect(storage.resetPlaytimeWorld(child.id, 0)).rejects.toThrow("playtime_world_reset_actor_required");
    expect(await storage.getEarnedWorldItemIds(child.id)).toEqual(["dino_dig.ammonite"]);
    expect(await storage.countPlaytimeWorldResetAudit(child.id)).toBe(0);
  });
});
