/** @vitest-environment node */
/**
 * SIGN-2 (owner, 2026-12-22): "Every triggering rule must be signed. If even one rule remains unsigned, reject the idea."
 *
 * Real pipeline and real gate, with a test sign-off file. Two ideas are each triggered by two rules. The file signs only
 * the first rule of PRE_TRANSITION_VISUAL_SCHEDULE, and both rules of PAIR_ESCAPE_LOOP_WITH_REQUESTING
 * (docs/backlog/SIGN-2-every-triggering-rule.md).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

vi.mock("../../release/blm-signoffs.json", async () => {
  const { RULESET_VERSION } = await import("@shared/behavior/rulesetVersion");
  const sign = (patternId: string, interventionId: string) => ({
    patternId,
    interventionId,
    strength: "Strong",
    signedBy: "Test reviewer",
    signedOn: "2026-12-22",
    rulesetVersion: RULESET_VERSION,
  });
  return {
    default: {
      version: 1,
      signoffs: [
        sign("A_B_HIGH_CORRELATION", "PRE_TRANSITION_VISUAL_SCHEDULE"),
        sign("A_B_HIGH_CORRELATION", "PAIR_ESCAPE_LOOP_WITH_REQUESTING"),
        sign("A_B_HIGH_CORRELATION_ESCALATING", "PAIR_ESCAPE_LOOP_WITH_REQUESTING"),
      ],
    },
  };
});
vi.mock("../adaptiveEngine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adaptiveEngine")>()),
  applyAdaptiveEvent: vi.fn(async () => undefined),
  reconcileAdaptiveBaseline: vi.fn(async () => undefined),
}));
vi.mock("../registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

const HALF_SIGNED = "PRE_TRANSITION_VISUAL_SCHEDULE";
const FULLY_SIGNED = "PAIR_ESCAPE_LOOP_WITH_REQUESTING";

type Rec = { interventionId: string; eligible?: boolean; reason?: string; trace: Array<{ ruleId: string }> };
type ApplyBody = { inserted: Array<{ interventionId: string }>; skipped: Array<{ interventionId: string; reason: string; message?: string }> };

/** Two antecedent→behaviour loops, one escalating (high) and one not (medium), so two patterns trigger each idea. */
async function familyWithMergedIdeas() {
  const fam = await seedFamily("sign2");
  const add = (daysAgo: number, antecedent: string, behavior: string, severity: "medium" | "high") =>
    (storage as MemoryStorage).createBehaviorEvent({
      childId: fam.childId,
      antecedent,
      behavior,
      consequence: "removed",
      severity,
      contextTags: severity === "high" ? ["transition"] : [],
      notes: null,
      occurredAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
    });
  for (const daysAgo of [3, 4, 5, 12, 14]) await add(daysAgo, "transition", "hitting", "high");
  for (const daysAgo of [2, 6, 9, 13, 16, 20]) await add(daysAgo, "demand", "screaming", "medium");
  await storage.replaceCarePlanItems(fam.childId, []);
  return fam;
}

const byId = (recs: Rec[], id: string) => {
  const rec = recs.find((r) => r.interventionId === id);
  if (!rec) throw new Error(`fixture: ${id} was not recommended`);
  return rec;
};

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});
afterEach(() => vi.unstubAllEnvs());

describe("SIGN-2: an idea needs a sign-off for every rule that triggered it", () => {
  it("fixture: each idea is triggered by two different rules, and the first one is signed", async () => {
    vi.stubEnv("AUXEL_ENV", "development");
    const fam = await familyWithMergedIdeas();
    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = (await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] };
      for (const id of [HALF_SIGNED, FULLY_SIGNED]) {
        const rules = byId(recs.recommendations, id).trace.map((t) => t.ruleId);
        expect(new Set(rules)).toEqual(new Set([`A_B_HIGH_CORRELATION→${id}`, `A_B_HIGH_CORRELATION_ESCALATING→${id}`]));
        expect(rules[0]).toBe(`A_B_HIGH_CORRELATION→${id}`);
      }
    });
  });

  it("production cards: refuses the idea with one unsigned rule as unsigned_rule, and allows the fully signed one", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    const fam = await familyWithMergedIdeas();
    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] }).recommendations;
      expect(byId(recs, HALF_SIGNED)).toMatchObject({ eligible: false, reason: "unsigned_rule" });
      const signed = byId(recs, FULLY_SIGNED);
      expect(signed.eligible).toBe(true);
      expect(signed.reason).not.toBe("unsigned_rule");
    });
  });

  it("production apply: a direct request for the half-signed idea is refused, logged as refused, and kept out of the plan", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    const fam = await familyWithMergedIdeas();
    await withBehaviorApp(fam.caregiver, async (request) => {
      const res = await request("POST", "/api/care-plan/apply-recommendations", {
        childId: fam.childId,
        interventionIds: [HALF_SIGNED, FULLY_SIGNED],
        idempotencyKey: `sign2-apply-${fam.childId}`,
      });
      expect(res.status).toBe(200);
      const body = res.json as ApplyBody;
      expect(body.inserted.map((i) => i.interventionId)).toEqual([FULLY_SIGNED]);
      const skipped = body.skipped.find((s) => s.interventionId === HALF_SIGNED);
      expect(skipped).toMatchObject({ reason: "gate_refused" });
      expect(skipped?.message).toContain("unsigned_rule");

      const decisions = await storage.listInstructionalDecisions(fam.childId, { limit: 50 });
      const logged = (id: string) => decisions.filter((d) => d.decision.actionId === id).map((d) => d.decision);
      expect(logged(HALF_SIGNED)).toEqual([expect.objectContaining({ applied: false, eligible: false, reason: "unsigned_rule" })]);
      expect(logged(FULLY_SIGNED)).toEqual([expect.objectContaining({ applied: true })]);
    });
    expect((await storage.listCarePlanItems(fam.childId)).map((i) => i.interventionId)).toEqual([FULLY_SIGNED]);
  });

  it("staging (owner answer 2026-12-23): refuses the half-signed idea as production does, and allows the fully signed one", async () => {
    vi.stubEnv("AUXEL_ENV", "staging");
    const fam = await familyWithMergedIdeas();
    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] }).recommendations;
      expect(byId(recs, HALF_SIGNED)).toMatchObject({ eligible: false, reason: "unsigned_rule" });
      expect(byId(recs, FULLY_SIGNED).eligible).toBe(true);
    });
  });

  it("development: the half-signed idea stays usable and is labelled unsigned_rule", async () => {
    vi.stubEnv("AUXEL_ENV", "development");
    const fam = await familyWithMergedIdeas();
    await withBehaviorApp(fam.caregiver, async (request) => {
      const recs = ((await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`)).json as { recommendations: Rec[] }).recommendations;
      expect(byId(recs, HALF_SIGNED)).toMatchObject({ eligible: true, reason: "unsigned_rule" });
      expect(byId(recs, FULLY_SIGNED).reason).not.toBe("unsigned_rule");
    });
  });
});
