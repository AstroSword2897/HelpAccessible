/** @vitest-environment node */
/**
 * C-2 F2: the care plan and the safety gate work together. The gate receives the real child and the live
 * flags; the care plan receives only what the gate allowed. Every choice is logged to
 * instructional_decisions through commit() (ADR-004).
 *
 * Uses the real gate: with the operator's pilot halt on (INSTRUCTIONAL_PILOT_HALT), the gate refuses
 * behaviour interventions (`halt_active`).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

vi.mock("../adaptiveEngine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adaptiveEngine")>()),
  applyAdaptiveEvent: vi.fn(async () => undefined),
  reconcileAdaptiveBaseline: vi.fn(async () => undefined),
}));
vi.mock("../registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

type Rec = { interventionId: string; eligible?: boolean; reason?: string };
type ApplyBody = { inserted: Array<{ interventionId: string }>; skipped: Array<{ interventionId: string; reason: string; message?: string }> };

/** A family whose ABC log produces recommendations (high-severity transitions, as the closed-loop test). */
async function familyWithRecommendations() {
  const fam = await seedFamily("gate");
  for (const daysAgo of [3, 4, 5, 12, 14]) {
    await (storage as MemoryStorage).createBehaviorEvent({
      childId: fam.childId,
      antecedent: "transition",
      behavior: "hitting",
      consequence: "removed",
      severity: "high",
      contextTags: ["transition"],
      notes: null,
      occurredAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
    });
  }
  // The seeded care-plan item would make its intervention "already active"; start from an empty plan.
  await storage.replaceCarePlanItems(fam.childId, []);
  return fam;
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});
afterEach(() => vi.unstubAllEnvs());

describe("care plan and safety gate (C-2 F2)", () => {
  it("shows what the gate decides for this child: with the pilot halt on, every recommendation is refused", async () => {
    vi.stubEnv("INSTRUCTIONAL_PILOT_HALT", "1");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const res = await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`);
      expect(res.status).toBe(200);
      const recs = (res.json as { recommendations: Rec[] }).recommendations;
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.map((r) => [r.eligible, r.reason])).toEqual(recs.map(() => [false, "halt_active"]));
    });
  });

  it("adds nothing the gate refuses, says why, and logs each refused choice", async () => {
    vi.stubEnv("INSTRUCTIONAL_PILOT_HALT", "1");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-halt-${fam.childId}` });
      expect(res.status).toBe(200);
      const body = res.json as ApplyBody;
      expect(body.inserted).toEqual([]);
      expect(body.skipped.length).toBeGreaterThan(0);
      expect(body.skipped.every((s) => s.reason === "gate_refused")).toBe(true);
    });
    expect(await storage.listCarePlanItems(fam.childId)).toEqual([]);
    const decisions = await storage.listInstructionalDecisions(fam.childId, { limit: 50 });
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d.decision.source === "behavior_intervention" && d.decision.applied === false)).toBe(true);
  });

  it("plan 2.1, production: nothing is signed, so every suggestion is refused as unsigned_rule and none is applied", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const recsRes = await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`);
      const recs = (recsRes.json as { recommendations: Rec[] }).recommendations;
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.every((r) => r.eligible === false && (r.reason === "unsigned_rule" || r.reason === "feature_off"))).toBe(true);
      expect(recs.some((r) => r.reason === "unsigned_rule")).toBe(true);

      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-unsigned-${fam.childId}` });
      expect(res.status).toBe(200);
      const body = res.json as ApplyBody;
      expect(body.inserted).toEqual([]);
      expect(body.skipped.filter((s) => s.reason === "gate_refused").length).toBeGreaterThan(0);
      expect(body.skipped.some((s) => s.message?.includes("unsigned_rule"))).toBe(true);
    });
    expect(await storage.listCarePlanItems(fam.childId)).toEqual([]);
    const decisions = await storage.listInstructionalDecisions(fam.childId, { limit: 50 });
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d.decision.applied === false)).toBe(true);
  });

  it("SIGN-2 owner answer 2026-12-23: staging refuses unsigned suggestions as production does", async () => {
    vi.stubEnv("AUXEL_ENV", "staging");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] })
        .recommendations;
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.every((r) => r.eligible === false)).toBe(true);
      expect(recs.some((r) => r.reason === "unsigned_rule")).toBe(true);
      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-staging-${fam.childId}` });
      expect((res.json as ApplyBody).inserted).toEqual([]);
    });
    expect(await storage.listCarePlanItems(fam.childId)).toEqual([]);
  });

  it("plan 2.1, development: unsigned suggestions stay usable and are labelled unsigned_rule (draft)", async () => {
    vi.stubEnv("AUXEL_ENV", "development");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] })
        .recommendations;
      expect(recs.some((r) => r.eligible === true && r.reason === "unsigned_rule")).toBe(true);
      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-staging-${fam.childId}` });
      expect((res.json as ApplyBody).inserted.length).toBeGreaterThan(0);
    });
  });

  it("owner switch (2026-12-08): production with BLM_SHOW_UNSIGNED_IN_PRODUCTION=1 shows unsigned suggestions labelled, and adds them", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    vi.stubEnv("BLM_SHOW_UNSIGNED_IN_PRODUCTION", "1");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] })
        .recommendations;
      const unsigned = recs.filter((r) => r.reason === "unsigned_rule");
      expect(unsigned.length).toBeGreaterThan(0);
      expect(unsigned.every((r) => r.eligible === true)).toBe(true);
      // feature_off is a different refusal and stays refused.
      expect(recs.filter((r) => r.reason === "feature_off").every((r) => r.eligible === false)).toBe(true);

      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-switch-${fam.childId}` });
      expect(res.status).toBe(200);
      const inserted = (res.json as ApplyBody).inserted.map((i) => i.interventionId).sort();
      expect(inserted).toEqual(unsigned.map((r) => r.interventionId).sort());
    });
    const items = await storage.listCarePlanItems(fam.childId);
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => typeof (i as { sourceRuleId?: string }).sourceRuleId === "string")).toBe(true);
  });

  it("owner switch set to anything but 1 (here \"true\") leaves production refusing unsigned suggestions", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    vi.stubEnv("BLM_SHOW_UNSIGNED_IN_PRODUCTION", "true");
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] })
        .recommendations;
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.every((r) => r.eligible === false)).toBe(true);
      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-switch-typo-${fam.childId}` });
      expect((res.json as ApplyBody).inserted).toEqual([]);
    });
    expect(await storage.listCarePlanItems(fam.childId)).toEqual([]);
  });

  it("with no halt, adds what the caregiver chose, logged as applied by the gate", async () => {
    const fam = await familyWithRecommendations();

    await withBehaviorApp(fam.caregiver, async (request) => {
      const res = await request("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, idempotencyKey: `gate-open-${fam.childId}` });
      expect(res.status).toBe(200);
      const body = res.json as ApplyBody;
      expect(body.inserted.length).toBeGreaterThan(0);
      const decisions = await storage.listInstructionalDecisions(fam.childId, { limit: 50 });
      const applied = decisions.filter((d) => d.decision.applied).map((d) => d.decision.actionId).sort();
      expect(applied).toEqual(body.inserted.map((i) => i.interventionId).sort());
    });
  });
});
