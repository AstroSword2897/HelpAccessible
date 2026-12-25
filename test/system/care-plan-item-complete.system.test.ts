/** @vitest-environment node */
/**
 * GUIDE-1 on Postgres: Done takes one plan item out of the plan. `completeCarePlanItem` changes only the named active
 * item of that child, and bumps the child's behaviour data revision like other plan writes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { GOAL_TEXT_VERSION } from "../../shared/behavior/carePlanPatch";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

async function family(label: string) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const caregiver = await storage.createUser({ email: `${label}-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: caregiver.id, name: `${label}-${stamp}`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as never);
  const items = await storage.appendCarePlanItems(
    child.id,
    ["REVIEW_SENSORY_ENVIRONMENT", "PRE_TRANSITION_VISUAL_SCHEDULE"].map((interventionId) => ({
      goalText: `${interventionId} goal`,
      interventionId,
      sourcePatternId: "HIGH_CONTEXT_TAG_LOAD",
      sourceRuleId: `HIGH_CONTEXT_TAG_LOAD→${interventionId}`,
      reviewDate: new Date(Date.now() + 7 * 86_400_000),
      status: "active",
      source: "rule_engine",
      goalTextVersion: GOAL_TEXT_VERSION,
    })),
  );
  return { childId: child.id, items };
}

describeSystem("completeCarePlanItem (Postgres)", () => {
  beforeAll(() => setStorageForTests(new DatabaseStorage()));
  afterAll(() => resetStorageForTests());

  it("completes only the named item and bumps the revision", async () => {
    const { childId, items } = await family("plan-done");
    const before = (await storage.getChildProfile(childId))?.behaviorDataRevision ?? 0;
    const done = await storage.completeCarePlanItem(childId, items[0].id);
    expect(done?.id).toBe(items[0].id);
    expect(done?.status).toBe("completed");
    const after = await storage.listCarePlanItems(childId);
    expect(after.find((i) => i.id === items[0].id)?.status).toBe("completed");
    expect(after.find((i) => i.id === items[1].id)?.status).toBe("active");
    expect((await storage.getChildProfile(childId))?.behaviorDataRevision).toBe(before + 1);
  });

  it("returns nothing for another child's item and leaves it active", async () => {
    const mine = await family("plan-mine");
    const theirs = await family("plan-theirs");
    expect(await storage.completeCarePlanItem(mine.childId, theirs.items[0].id)).toBeUndefined();
    expect((await storage.listCarePlanItems(theirs.childId)).every((i) => i.status === "active")).toBe(true);
  });

  it("an item already completed is not written again", async () => {
    const { childId, items } = await family("plan-twice");
    await storage.completeCarePlanItem(childId, items[0].id);
    const revision = (await storage.getChildProfile(childId))?.behaviorDataRevision;
    expect(await storage.completeCarePlanItem(childId, items[0].id)).toBeUndefined();
    expect((await storage.getChildProfile(childId))?.behaviorDataRevision).toBe(revision);
  });
});
