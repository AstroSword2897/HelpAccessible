/** @vitest-environment node */
/**
 * D1 (docs/backlog/D1-previous-plan-report-suggestions.md): replacing a plan keeps where each report came from, on
 * Postgres, through the routes. The `care_plan_item_id … ON DELETE SET NULL` key that F-24 restores is added here
 * (NOT VALID, and dropped again if this file added it). So the test proves the report is stamped **before** the items
 * are deleted: if the key fired first, the report would lose the item it was about.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { registerBehaviorRoutes } from "../../server/routes/registerBehaviorRoutes";
import { registerOutcomeReportRoutes } from "../../server/routes/registerOutcomeReportRoutes";
import { withRealSessionApp } from "../../server/routes/childModeTestHarness";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;
const KEY = "caregiver_outcome_reports_care_plan_item_id_fkey";
const DAY = 86_400_000;

describeSystem("a report from a replaced plan (Postgres, through the routes)", () => {
  let addedKey = false;
  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
    const { rowCount } = await pool!.query("SELECT 1 FROM pg_constraint WHERE conname = $1", [KEY]);
    if (!rowCount) {
      await pool!.query(
        `ALTER TABLE caregiver_outcome_reports ADD CONSTRAINT ${KEY}
           FOREIGN KEY (care_plan_item_id) REFERENCES care_plan_items(id) ON DELETE SET NULL NOT VALID`,
      );
      addedKey = true;
    }
  });
  afterAll(async () => {
    if (addedKey) await pool!.query(`ALTER TABLE caregiver_outcome_reports DROP CONSTRAINT ${KEY}`);
    resetStorageForTests();
  });

  const register = (app: Parameters<typeof registerBehaviorRoutes>[0]) => {
    registerBehaviorRoutes(app);
    registerOutcomeReportRoutes(app, storage);
  };

  it("stamps the report before the key clears it, keeps it apart from an itemless report, and names the replaced plan", async () => {
    const stamp = `d1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caregiver = await storage.createUser({ email: `d1-${stamp}@example.com`, passwordHash: "hash", name: "Caregiver", role: "caregiver" });
    const child = await storage.createChildProfile({
      userId: caregiver.id, name: `d1-child-${stamp}`, avatar: "child.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
    });
    const [old] = await storage.appendCarePlanItems(child.id, [
      {
        goalText: "Use a visual timer", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", sourcePatternId: null, sourceRuleId: null,
        reviewDate: new Date(Date.now() + 7 * DAY), status: "active", source: "rule_engine",
      } as Parameters<typeof storage.appendCarePlanItems>[1][number],
    ]);

    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cg = await loginAs(caregiver);
      const itemless = await request("POST", "/api/behavior/outcome-reports",
        { childId: child.id, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", report: "tried" }, cg);
      expect(itemless.status).toBe(201);
      const reported = await request("POST", "/api/behavior/outcome-reports",
        { childId: child.id, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: old.id, report: "helped" }, cg);
      expect(reported.status).toBe(201);

      const replaced = await request("POST", "/api/care-plan/items",
        { childId: child.id, items: [{ goalText: "Offer two choices", reviewDate: new Date(Date.now() + 7 * DAY).toISOString() }] }, cg);
      expect(replaced.status).toBe(201);

      const list = await request("GET", `/api/behavior/outcome-reports?childId=${child.id}`, undefined, cg);
      expect(list.status).toBe(200);
      const latest = (list.json as { latest: Array<{ report: string }> }).latest;
      expect(latest).toHaveLength(2);
      expect(latest.find((r) => r.report === "helped")).toMatchObject({
        carePlanItemId: null,
        previousPlan: { planItemId: old.id, itemGoal: "Use a visual timer", goals: ["Use a visual timer"], replacedAt: expect.any(String) },
      });
      expect(latest.find((r) => r.report === "tried")).toMatchObject({ carePlanItemId: null, previousPlan: null });
    });

    const { rows } = await pool!.query(
      `SELECT care_plan_item_id, previous_plan_item_id, previous_plan_replace_id FROM caregiver_outcome_reports
        WHERE child_id = $1 AND previous_plan_item_id IS NOT NULL`,
      [child.id],
    );
    expect(rows).toEqual([{ care_plan_item_id: null, previous_plan_item_id: old.id, previous_plan_replace_id: expect.any(Number) }]);

    // Another child never gets this child's replace record, even by its id.
    const other = await storage.createChildProfile({
      userId: caregiver.id, name: `d1-other-${stamp}`, avatar: "child.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
    });
    expect(await storage.listCarePlanReplaceAudits(child.id, [rows[0].previous_plan_replace_id])).toHaveLength(1);
    expect(await storage.listCarePlanReplaceAudits(other.id, [rows[0].previous_plan_replace_id])).toEqual([]);
  });
});
