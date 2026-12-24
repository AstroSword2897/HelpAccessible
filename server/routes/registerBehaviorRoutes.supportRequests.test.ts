/** @vitest-environment node */
/**
 * V1-18 (docs/backlog/V1-18-support-requests-pattern.md), through the real route and gate: support requests on the
 * tablet reach the caregiver as an idea, and the sign-off gate decides on that idea's own pair.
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

type Rec = { interventionId: string; triggeredByPatterns: string[]; eligible?: boolean; reason?: string };
const HOUR = 60 * 60 * 1000;

async function familyWithSupportRequests(count: number) {
  const fam = await seedFamily("support");
  await storage.replaceCarePlanItems(fam.childId, []);
  await (storage as MemoryStorage).ingestTabletEvents(
    fam.childId,
    Array.from({ length: count }, (_, i) => ({
      clientEventId: `support-${fam.childId}-${i}`,
      eventType: i % 2 === 0 ? "help_requested" : "break_requested",
      payload: { source: "talk" },
      occurredAt: new Date(Date.now() - (5 + i * 30) * HOUR),
    })) as Parameters<MemoryStorage["ingestTabletEvents"]>[1],
  );
  return fam;
}

async function practiseIdea(fam: Awaited<ReturnType<typeof seedFamily>>): Promise<Rec | undefined> {
  let found: Rec | undefined;
  await withBehaviorApp(fam.caregiver, async (request) => {
    const res = await request("GET", `/api/behavior/recommendations?childId=${fam.childId}`);
    expect(res.status).toBe(200);
    found = (res.json as { recommendations: Rec[] }).recommendations.find(
      (r) => r.interventionId === "PRACTICE_COMMUNICATION_PHRASES" && r.triggeredByPatterns.includes("SUPPORT_REQUESTS_FREQUENT"),
    );
  });
  return found;
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});
afterEach(() => vi.unstubAllEnvs());

describe("V1-18 support requests through the recommendations route", () => {
  it("development: 3 Help and Break taps give the practise-phrases idea, shown and labelled unsigned", async () => {
    vi.stubEnv("AUXEL_ENV", "development");
    const rec = await practiseIdea(await familyWithSupportRequests(3));
    expect(rec).toMatchObject({ eligible: true, reason: "unsigned_rule" });
  });

  it("production: the same idea is refused as unsigned_rule, because its pair is not signed", async () => {
    vi.stubEnv("AUXEL_ENV", "production");
    const rec = await practiseIdea(await familyWithSupportRequests(3));
    expect(rec).toMatchObject({ eligible: false, reason: "unsigned_rule" });
  });

  it("2 taps are below the minimum: no idea from support requests", async () => {
    vi.stubEnv("AUXEL_ENV", "development");
    expect(await practiseIdea(await familyWithSupportRequests(2))).toBeUndefined();
  });
});
