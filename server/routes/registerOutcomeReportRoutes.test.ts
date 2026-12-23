/** @vitest-environment node */
/**
 * Consolidation package 4 (docs/behavior/CAREGIVER_GUIDANCE.md §1, ADR-019 §4): a caregiver's report about a plan item
 * is stored on its own. It is not a completion, starts no cooldown, has no adaptive effect, and leaves the BLM cache.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { seedFamily, seedTherapist, type JsonResponse, type SessionUser } from "./behaviorTestHarness";

const cache = vi.hoisted(() => ({ invalidate: vi.fn(async () => undefined) }));
vi.mock("../behaviorPipelineCache", async (orig) => ({
  ...(await orig<typeof import("../behaviorPipelineCache")>()),
  invalidatePipelineCache: cache.invalidate,
}));

import { registerOutcomeReportRoutes } from "./registerOutcomeReportRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  cache.invalidate.mockClear();
});

const mem = () => storage as MemoryStorage;
const PATH = "/api/behavior/outcome-reports";

async function withApp(user: SessionUser | undefined, run: (req: (m: string, p: string, b?: unknown) => Promise<JsonResponse>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser?: SessionUser }).sessionUser = user;
    next();
  });
  registerOutcomeReportRoutes(app, storage);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const request = (method: string, path: string, body?: unknown) =>
    new Promise<JsonResponse>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const r = http.request(
        { hostname: "127.0.0.1", port, path, method, headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : undefined },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : undefined });
          });
        },
      );
      r.on("error", reject);
      r.end(payload);
    });
  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

/** seedFamily's plan item is ENABLE_REGULATION_MODE. */
async function family(label: string) {
  const f = await seedFamily(label);
  const [planItem] = await mem().listCarePlanItems(f.childId);
  return { ...f, planItem };
}

const reportsOf = (childId: number) => mem().listCaregiverOutcomeReports(childId, new Date(0));

describe("POST /api/behavior/outcome-reports", () => {
  it("stores the caregiver's report against their plan item and returns it", async () => {
    const { caregiver, childId, planItem } = await family("report-ok");
    await withApp(caregiver, async (req) => {
      const res = await req("POST", PATH, { childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id, report: "helped" });
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id, report: "helped" });
    });
    expect((await reportsOf(childId)).map((r) => r.report)).toEqual(["helped"]);
  });

  it("is not a completion: no completion, no adaptive effect, no snapshot, and the BLM cache is left alone", async () => {
    const { caregiver, childId, planItem } = await family("report-isolated");
    const completionsBefore = await mem().getCompletionsSince(childId, new Date(0));
    const auditBefore = (await mem().listAdaptiveAuditEvents(childId)).length;
    const snapshotsBefore = (await mem().listOutcomeSnapshots(childId)).length;
    await withApp(caregiver, async (req) => {
      for (const report of ["tried", "helped", "did_not_help", "not_a_fit", "needs_support"]) {
        expect((await req("POST", PATH, { childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id, report })).status).toBe(201);
      }
    });
    expect(await mem().getCompletionsSince(childId, new Date(0))).toEqual(completionsBefore);
    expect((await mem().listAdaptiveAuditEvents(childId)).length).toBe(auditBefore);
    expect((await mem().listOutcomeSnapshots(childId)).length).toBe(snapshotsBefore);
    expect(cache.invalidate).not.toHaveBeenCalled();
    expect(await reportsOf(childId)).toHaveLength(5);
  });

  it("accepts a report without a plan item", async () => {
    const { caregiver, childId } = await family("report-no-item");
    await withApp(caregiver, async (req) => {
      const res = await req("POST", PATH, { childId, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", report: "tried" });
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ carePlanItemId: null });
    });
  });

  it("refuses a plan item for a different idea (422) and stores nothing", async () => {
    const { caregiver, childId, planItem } = await family("report-wrong-idea");
    await withApp(caregiver, async (req) => {
      const res = await req("POST", PATH, { childId, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: planItem.id, report: "helped" });
      expect(res.status).toBe(422);
      expect(res.json).toMatchObject({ message: expect.stringMatching(/different idea/) });
    });
    expect(await reportsOf(childId)).toEqual([]);
  });

  it("refuses another child's plan item (403) and stores nothing", async () => {
    const a = await family("report-item-a");
    const otherChild = await mem().createChildProfile({ userId: a.caregiver.id, name: "b", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await withApp(a.caregiver, async (req) => {
      const res = await req("POST", PATH, { childId: otherChild.id, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: a.planItem.id, report: "helped" });
      expect(res.status).toBe(403);
      expect(res.json).toMatchObject({ message: expect.stringMatching(/does not belong to this child/) });
    });
    expect(await reportsOf(otherChild.id)).toEqual([]);
  });

  it("refuses a child the caregiver does not own (403)", async () => {
    const a = await family("report-owner-a");
    const b = await family("report-owner-b");
    await withApp(b.caregiver, async (req) => {
      const res = await req("POST", PATH, { childId: a.childId, interventionId: "ENABLE_REGULATION_MODE", report: "helped" });
      expect(res.status).toBe(403);
      expect(res.json).toMatchObject({ message: expect.stringMatching(/do not own/) });
    });
    expect(await reportsOf(a.childId)).toEqual([]);
  });

  it("refuses a therapist (403) and a signed-out request (401)", async () => {
    const { childId } = await family("report-roles");
    const therapist = await seedTherapist("report-therapist");
    const body = { childId, interventionId: "ENABLE_REGULATION_MODE", report: "helped" };
    await withApp(therapist, async (req) => expect((await req("POST", PATH, body)).status).toBe(403));
    await withApp(undefined, async (req) => expect((await req("POST", PATH, body)).status).toBe(401));
    expect(await reportsOf(childId)).toEqual([]);
  });

  it.each([
    ["an unapproved report", { report: "going_well" }],
    ["an unknown idea", { interventionId: "NOT_AN_IDEA" }],
    ["free text", { note: "he hit me" }],
  ])("refuses %s (400)", async (_label, patch) => {
    const { caregiver, childId } = await family("report-invalid");
    await withApp(caregiver, async (req) => {
      const res = await req("POST", PATH, { childId, interventionId: "ENABLE_REGULATION_MODE", report: "helped", ...patch });
      expect(res.status).toBe(400);
    });
    expect(await reportsOf(childId)).toEqual([]);
  });
});

describe("GET /api/behavior/outcome-reports", () => {
  it("lists the child's reports in the window, newest first", async () => {
    const { caregiver, childId } = await family("report-list");
    const DAY = 86_400_000;
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: null, report: "tried", reportedAt: new Date(Date.now() - 40 * DAY) });
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: null, report: "helped", reportedAt: new Date(Date.now() - 2 * DAY) });
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: null, report: "not_a_fit", reportedAt: new Date(Date.now() - DAY) });
    await withApp(caregiver, async (req) => {
      const res = await req("GET", `${PATH}?childId=${childId}`);
      expect(res.status).toBe(200);
      const body = res.json as { windowDays: number; reports: { report: string }[] };
      expect(body.windowDays).toBe(28);
      expect(body.reports.map((r) => r.report)).toEqual(["not_a_fit", "helped"]);
    });
  });

  it("returns the newest report per idea and plan item at any age, so a review report never quietly expires", async () => {
    const { caregiver, childId, planItem } = await family("report-latest");
    const DAY = 86_400_000;
    const at = (days: number) => new Date(Date.now() - days * DAY);
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id, report: "helped", reportedAt: at(200) });
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: planItem.id, report: "not_a_fit", reportedAt: at(120) });
    await mem().recordCaregiverOutcomeReport({ childId, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: null, report: "tried", reportedAt: at(1) });
    await withApp(caregiver, async (req) => {
      const body = (await req("GET", `${PATH}?childId=${childId}`)).json as { reports: { report: string }[]; latest: { interventionId: string; report: string }[] };
      expect(body.reports.map((r) => r.report)).toEqual(["tried"]);
      expect(body.latest.map((r) => [r.interventionId, r.report]).sort()).toEqual([
        ["ENABLE_REGULATION_MODE", "not_a_fit"],
        ["PRE_TRANSITION_VISUAL_SCHEDULE", "tried"],
      ]);
    });
  });

  it("refuses a therapist (403): therapists have their own read paths", async () => {
    const { childId } = await family("report-get-therapist");
    const therapist = await seedTherapist("report-get-t");
    await withApp(therapist, async (req) => expect((await req("GET", `${PATH}?childId=${childId}`)).status).toBe(403));
  });

  it("refuses another family's child (403)", async () => {
    const a = await family("report-get-a");
    const b = await family("report-get-b");
    await withApp(b.caregiver, async (req) => expect((await req("GET", `${PATH}?childId=${a.childId}`)).status).toBe(403));
  });
});

// D1 (docs/backlog/D1-previous-plan-report-suggestions.md): after a plan replace, a report about a removed item keeps
// where it came from. It no longer names an item, it is kept apart from reports that never named one, and the list
// says which plan it came from, by that plan's goals.
describe("GET after a plan replace (D1)", () => {
  type Wire = { interventionId: string; carePlanItemId: number | null; report: string; previousPlan: unknown };
  const DAY = 86_400_000;

  async function replacedFamily(label: string) {
    const f = await family(label);
    await mem().recordCaregiverOutcomeReport({ childId: f.childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: null, report: "tried", reportedAt: new Date(Date.now() - 3 * DAY) });
    await mem().recordCaregiverOutcomeReport({ childId: f.childId, interventionId: "ENABLE_REGULATION_MODE", carePlanItemId: f.planItem.id, report: "helped", reportedAt: new Date(Date.now() - 2 * DAY) });
    await mem().replaceCarePlanItems(f.childId, [{ childId: f.childId, goalText: `${label} new goal`, reviewDate: new Date(Date.now() + 7 * DAY) }], { actorUserId: f.caregiver.id });
    // The same idea comes back later through "Add to care plan".
    const [again] = await mem().appendCarePlanItems(f.childId, [
      { goalText: `${label} again`, interventionId: "ENABLE_REGULATION_MODE", sourcePatternId: null, sourceRuleId: null, reviewDate: new Date(Date.now() + 7 * DAY), status: "active", source: "rule_engine" } as Parameters<MemoryStorage["appendCarePlanItems"]>[1][number],
    ]);
    return { ...f, again };
  }

  it("marks the report as from the previous plan, names that plan, and keeps it apart from a report that never named an item", async () => {
    const { caregiver, childId, planItem } = await replacedFamily("d1-replace");
    await withApp(caregiver, async (req) => {
      const body = (await req("GET", `${PATH}?childId=${childId}`)).json as { schemaVersion: string; latest: Wire[]; reports: Wire[] };
      expect(body.schemaVersion).toBe("1.1.0");
      const latest = body.latest.filter((r) => r.interventionId === "ENABLE_REGULATION_MODE");
      expect(latest).toHaveLength(2);
      const old = latest.find((r) => r.report === "helped");
      expect(old).toMatchObject({
        carePlanItemId: null,
        previousPlan: { planItemId: planItem.id, itemGoal: "d1-replace goal", goals: ["d1-replace goal"], replacedAt: expect.any(String) },
      });
      expect(latest.find((r) => r.report === "tried")).toMatchObject({ carePlanItemId: null, previousPlan: null });
      expect(body.reports.find((r) => r.report === "helped")?.previousPlan).toEqual(old?.previousPlan);
    });
    const stored = (await reportsOf(childId)).find((r) => r.report === "helped");
    expect(stored).toMatchObject({ carePlanItemId: null, previousPlanItemId: planItem.id, previousPlanReplaceId: expect.any(Number) });
  });

  it("never shows another family's replaced plan, even if a report points at it", async () => {
    const a = await replacedFamily("d1-family-a");
    const b = await family("d1-family-b");
    const aAudit = (await reportsOf(a.childId)).find((r) => r.report === "helped")!.previousPlanReplaceId;
    mem().caregiverOutcomeReportsList.push({
      id: mem().nextCaregiverOutcomeReportId++, childId: b.childId, interventionId: "ENABLE_REGULATION_MODE",
      carePlanItemId: null, previousPlanItemId: 999_999, previousPlanReplaceId: aAudit, report: "helped", reportedAt: new Date(),
    });
    await withApp(b.caregiver, async (req) => {
      const body = (await req("GET", `${PATH}?childId=${b.childId}`)).json as { latest: Wire[] };
      expect(body.latest.find((r) => r.report === "helped")?.previousPlan).toEqual({ planItemId: 999_999, itemGoal: null, replacedAt: null, goals: [] });
      expect(JSON.stringify(body)).not.toContain("d1-family-a");
    });
  });
});
