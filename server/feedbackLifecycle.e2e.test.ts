/** @vitest-environment node */
/**
 * Feedback consolidation package 6 (docs/FUNCTIONAL_CONFORMANCE.md §2): the caregiver feedback lifecycle end to end,
 * observation → interpretation → recommendation → gate → application → feedback, through the real routes, pipeline,
 * safety gate and storage (in memory). Each `it` names the review case(s) it proves.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "./storage";
import { clearIdempotencyMemory } from "./behaviorAuditService";
import { invalidatePipelineCache } from "./behaviorPipelineCache";
import { evaluateCrisisTriggers } from "./crisisEngine";
import { registerBehaviorRoutes } from "./routes/registerBehaviorRoutes";
import { registerOutcomeReportRoutes } from "./routes/registerOutcomeReportRoutes";
import { registerTherapistReviewRoutes } from "./routes/registerTherapistReviewRoutes";
import { linkTherapist, seedFamily, seedTherapist, type JsonResponse, type SessionUser } from "./routes/behaviorTestHarness";
import { CAREGIVER_CARD_STATE_LABELS, cardStateForStatus } from "@shared/behavior/feedbackContract";

vi.mock("./registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

type Rec = { interventionId: string; rank: number; eligible?: boolean; reason?: string; feedback?: { status: "new" | "in_plan" | "practising" | "stalled" } };
type Recs = { recommendations: Rec[]; patterns: Array<{ patternId: string }>; suppressed: unknown[] };

const DAY = 24 * 60 * 60 * 1000;
const mem = () => storage as MemoryStorage;

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});
afterEach(() => vi.unstubAllEnvs());

async function withApp(user: SessionUser, run: (req: (m: string, p: string, b?: unknown) => Promise<JsonResponse>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: SessionUser }).sessionUser = user;
    next();
  });
  registerBehaviorRoutes(app);
  registerOutcomeReportRoutes(app, storage);
  registerTherapistReviewRoutes(app, storage);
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

/** Observation: a family whose ABC log (high-severity transitions) produces several recommendations; empty plan. */
async function observedFamily(label: string) {
  const fam = await seedFamily(label);
  for (const daysAgo of [3, 4, 5, 12, 14]) {
    await mem().createBehaviorEvent({
      childId: fam.childId,
      antecedent: "transition",
      behavior: "hitting",
      consequence: "removed",
      severity: "high",
      contextTags: ["transition"],
      notes: null,
      occurredAt: new Date(Date.now() - daysAgo * DAY),
    });
  }
  await mem().replaceCarePlanItems(fam.childId, []);
  return fam;
}

const getRecs = async (req: (m: string, p: string) => Promise<JsonResponse>, childId: number) => {
  const res = await req("GET", `/api/behavior/recommendations?childId=${childId}`);
  expect(res.status).toBe(200);
  return res.json as Recs;
};

const latestSnapshot = async (childId: number) =>
  [...(await mem().listOutcomeSnapshots(childId))].sort((a, b) => +new Date(b.snapshotAt as Date) - +new Date(a.snapshotAt as Date))[0];

/** Moves every snapshot of the child back in time, oldest first, so crisis sees two analysis windows. */
function backdateSnapshots(childId: number, daysAgo: number[]) {
  const rows = (mem() as unknown as { outcomeSnapshotsList: Array<{ childId: number; snapshotAt: Date; createdAt: Date }> }).outcomeSnapshotsList
    .filter((s) => s.childId === childId)
    .slice(-daysAgo.length);
  rows.forEach((row, i) => {
    row.snapshotAt = new Date(Date.now() - daysAgo[i] * DAY);
    row.createdAt = row.snapshotAt;
  });
}

const neglectedIds = async (childId: number) => {
  const result = await evaluateCrisisTriggers({ childId, now: new Date() }, storage);
  return result.triggered
    .filter((t) => t.triggerType === "recommendation_neglect")
    .flatMap((t) => ((t as { triggerPayload?: { interventionIds?: string[] } }).triggerPayload?.interventionIds ?? []));
};

describe("feedback lifecycle, end to end (package 6)", () => {
  it("cases 1, 2, 4, 5, 7 + review: one idea shown, applied, done, reported on and reviewed; each state stays apart", async () => {
    const fam = await observedFamily("lc-chain");
    const therapist = await seedTherapist("lc-chain-t");
    await linkTherapist(therapist, fam);

    await withApp(fam.caregiver, async (req) => {
      // Interpretation + recommendation: several eligible ideas.
      const before = await getRecs(req, fam.childId);
      const eligible = before.recommendations.filter((r) => r.eligible !== false);
      expect(eligible.length).toBeGreaterThan(1);
      const [chosen, ...notShown] = eligible.map((r) => r.interventionId);

      // Gate + application: the caregiver adopts only the idea they were shown.
      const applied = await req("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, interventionIds: [chosen], idempotencyKey: `lifecycle-chain-${fam.childId}` });
      expect(applied.status).toBe(200);
      expect((applied.json as { inserted: Array<{ interventionId: string }> }).inserted.map((i) => i.interventionId)).toEqual([chosen]);

      // Case 4: the right item, and a snapshot whose lineage keeps every state apart.
      const item = (await mem().listCarePlanItems(fam.childId)).find((i) => i.interventionId === chosen)!;
      expect(item).toMatchObject({ status: "active", source: "rule_engine" });
      const snap = await latestSnapshot(fam.childId);
      expect(snap.recommendationLineage).toMatchObject({ displayed: [chosen], selected: [chosen], gateAllowed: [chosen], gateRefused: [], applied: [chosen] });
      expect(snap.recommendationLineage.inPlan).toContain(chosen);
      // Cases 1-2: generated but never shown or chosen: not exposure, not adoption.
      for (const id of notShown) {
        expect(snap.recommendationIds).toContain(id);
        expect(snap.recommendationLineage.displayed).not.toContain(id);
        expect(snap.recommendationLineage.inPlan).not.toContain(id);
      }
      const effectiveness = (await mem().listRuleEffectivenessInputs(new Date(0))).find((c) => c.childId === fam.childId)!;
      const newest = [...effectiveness.snapshots].sort((a, b) => +b.snapshotAt - +a.snapshotAt)[0];
      expect(newest.displayedRecommendationIds).toEqual([chosen]);

      // Case 5: Done against the item is activity, not effectiveness ("Tried recently", never "Going well").
      const done = await req("POST", "/api/behavior/interventions/complete", {
        childId: fam.childId,
        interventionId: chosen,
        carePlanItemId: item.id,
        completedAt: new Date(Date.now() - 6 * DAY).toISOString(),
      });
      expect(done.status).toBe(200);
      const completions = await mem().getCompletionsSince(fam.childId, new Date(0));
      expect(completions.find((c) => c.interventionId === chosen)?.carePlanItemId).toBe(item.id);
      await invalidatePipelineCache(fam.childId);
      const afterDone = await getRecs(req, fam.childId);
      // GUIDE-1 (owner, 2026-12-24): Done takes the item out of the plan. An idea not in the plan is new whatever its
      // completions (ADR-019), so its card says "Suggested", never "Going well", and the completion is still reported.
      expect((await mem().listCarePlanItems(fam.childId)).find((i) => i.id === item.id)?.status).toBe("completed");
      const chosenFeedback = afterDone.recommendations.find((r) => r.interventionId === chosen)?.feedback;
      expect(chosenFeedback?.status).toBe("new");
      expect(CAREGIVER_CARD_STATE_LABELS[cardStateForStatus(chosenFeedback!.status)]).toBe("Suggested");
      expect(chosenFeedback?.lastCompletedAt).toBeTruthy();

      // Case 7: "Didn't help" is stored apart: no completion, and the recommendations don't move.
      const report = await req("POST", "/api/behavior/outcome-reports", { childId: fam.childId, interventionId: chosen, carePlanItemId: item.id, report: "did_not_help" });
      expect(report.status).toBe(201);
      expect(await mem().getCompletionsSince(fam.childId, new Date(0))).toEqual(completions);
      await invalidatePipelineCache(fam.childId);
      const afterReport = await getRecs(req, fam.childId);
      expect(afterReport.recommendations.map((r) => [r.interventionId, r.rank, r.eligible, r.feedback?.status])).toEqual(
        afterDone.recommendations.map((r) => [r.interventionId, r.rank, r.eligible, r.feedback?.status]),
      );
    });

    // Therapist review and the caregiver's decision leave the plan and the profile exactly as they were.
    const planBefore = await mem().listCarePlanItems(fam.childId);
    const profileBefore = await mem().getChildProfile(fam.childId);
    let reviewId = 0;
    await withApp(therapist, async (req) => {
      const res = await req("POST", `/api/therapist/children/${fam.childId}/reviews`, { finding: "suggested_change", note: "Drop this goal." });
      expect(res.status).toBe(201);
      reviewId = (res.json as { id: number }).id;
    });
    await withApp(fam.caregiver, async (req) => {
      expect((await req("POST", `/api/behavior/reviews/${reviewId}/decision`, { decision: "agree" })).status).toBe(200);
    });
    expect(await mem().listCarePlanItems(fam.childId)).toEqual(planBefore);
    expect(await mem().getChildProfile(fam.childId)).toEqual(profileBefore);
  });

  it("cases 2 and 14: across two applies, only the idea in the live plan can be neglected; a removed idea never is", async () => {
    const fam = await observedFamily("lc-neglect");
    let chosen = "";
    let notShown: string[] = [];
    await withApp(fam.caregiver, async (req) => {
      const eligible = (await getRecs(req, fam.childId)).recommendations.filter((r) => r.eligible !== false).map((r) => r.interventionId);
      [chosen, ...notShown] = eligible;
      expect((await req("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, interventionIds: [chosen], idempotencyKey: `lifecycle-neglect-1-${fam.childId}` })).status).toBe(200);
      // A second apply (another idea) writes the second snapshot; the first idea is still in the plan.
      expect((await req("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, interventionIds: [notShown[0]], idempotencyKey: `lifecycle-neglect-2-${fam.childId}` })).status).toBe(200);
    });
    // seedFamily wrote a snapshot first (no lineage); it goes back behind the two applies.
    backdateSnapshots(fam.childId, [15, 10, 9]);
    const flagged = await neglectedIds(fam.childId);
    // Adopted at both snapshots, still in the plan, never tried: the one idea neglect may name.
    expect(flagged).toEqual([chosen]);

    // Case 14: the caregiver declines (removes) every idea: nothing can be neglected.
    await mem().replaceCarePlanItems(fam.childId, []);
    expect(await neglectedIds(fam.childId)).toEqual([]);
  });

  it("case 3: with the gate refusing (pilot halt), nothing is applied and nothing can be neglected", async () => {
    vi.stubEnv("INSTRUCTIONAL_PILOT_HALT", "1");
    const fam = await observedFamily("lc-gate");
    await withApp(fam.caregiver, async (req) => {
      const recs = (await getRecs(req, fam.childId)).recommendations;
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.every((r) => r.eligible === false)).toBe(true);
      const res = await req("POST", "/api/care-plan/apply-recommendations", { childId: fam.childId, interventionIds: [recs[0].interventionId], idempotencyKey: `lifecycle-gate-${fam.childId}` });
      expect(res.status).toBe(200);
      expect((res.json as { inserted: unknown[] }).inserted).toEqual([]);
    });
    expect(await mem().listCarePlanItems(fam.childId)).toEqual([]);
    expect(await neglectedIds(fam.childId)).toEqual([]);
  });

  it("case 6: Done on an idea that is not in the plan leaves it 'Suggested' (no 'Your goal', no 'Going well')", async () => {
    const fam = await observedFamily("lc-noplan");
    await withApp(fam.caregiver, async (req) => {
      const idea = (await getRecs(req, fam.childId)).recommendations.find((r) => r.eligible !== false)!.interventionId;
      const done = await req("POST", "/api/behavior/interventions/complete", { childId: fam.childId, interventionId: idea, completedAt: new Date(Date.now() - 6 * DAY).toISOString() });
      expect(done.status).toBe(200);
      await invalidatePipelineCache(fam.childId);
      const status = (await getRecs(req, fam.childId)).recommendations.find((r) => r.interventionId === idea)?.feedback?.status;
      expect(status).toBe("new");
      expect(CAREGIVER_CARD_STATE_LABELS[cardStateForStatus(status!)]).toBe("Suggested");
    });
  });

  it("case 9: with no tablet data at all, no Talk-recovery conclusion is drawn and ideas are still shown", async () => {
    const fam = await observedFamily("lc-notablet");
    expect(await mem().listTabletEvents(fam.childId, { limit: 10 })).toEqual([]);
    await withApp(fam.caregiver, async (req) => {
      const recs = await getRecs(req, fam.childId);
      expect(recs.patterns.map((p) => p.patternId)).not.toContain("LOW_RECOVERY_RATE");
      expect(recs.recommendations.length).toBeGreaterThan(0);
    });
  });

  it("case 10: one calm break (enter, then exit) counts as one episode", async () => {
    const fam = await observedFamily("lc-calm");
    const at = Date.now() - 2 * DAY;
    await mem().ingestTabletEvents(fam.childId, [
      { childId: fam.childId, clientEventId: `calm-in-${fam.childId}`, eventType: "regulation_enter_requested", payload: {}, occurredAt: new Date(at) },
      { childId: fam.childId, clientEventId: `calm-out-${fam.childId}`, eventType: "regulation_exit", payload: {}, occurredAt: new Date(at + 5 * 60_000) },
    ] as never);
    await withApp(fam.caregiver, async (req) => {
      const res = await req("GET", `/api/behavior/outcomes?childId=${fam.childId}`);
      expect(res.status).toBe(200);
      const weeks = (res.json as { regulationTrend: { weeks: Array<{ enterCount: number }> } }).regulationTrend.weeks;
      expect(weeks.reduce((sum, w) => sum + w.enterCount, 0)).toBe(1);
    });
  });

  it("cases 12-13: RAG evidence (off, on, on with weights) and an adaptive change leave ids, order and eligibility alone", async () => {
    const fam = await observedFamily("lc-invariance");
    const shape = (recs: Recs) => recs.recommendations.map((r) => [r.interventionId, r.rank, r.eligible, r.reason ?? null]);
    await withApp(fam.caregiver, async (req) => {
      vi.stubEnv("RAG_EVIDENCE", "0");
      const baseline = shape(await getRecs(req, fam.childId));
      expect(baseline.length).toBeGreaterThan(0);

      vi.stubEnv("RAG_EVIDENCE", "1");
      expect(shape(await getRecs(req, fam.childId))).toEqual(baseline);
      await mem().insertEvidenceWeights(1, [
        { interventionId: String(baseline[baseline.length - 1][0]), evidenceId: "syn:a:1", score: 1, households: 9, swingReview: false },
      ] as never);
      await invalidatePipelineCache(fam.childId);
      expect(shape(await getRecs(req, fam.childId))).toEqual(baseline);

      // Adaptive UI state: the child's tablet complexity and interface change; the BLM's output does not.
      await mem().updateChildProfile(fam.childId, { complexityLevel: 3, interfaceType: "grid" } as never);
      await invalidatePipelineCache(fam.childId);
      expect(shape(await getRecs(req, fam.childId))).toEqual(baseline);
    });
  });
});
