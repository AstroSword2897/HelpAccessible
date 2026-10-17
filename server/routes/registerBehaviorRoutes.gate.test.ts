/** @vitest-environment node */
/**
 * C-1 F2: applying recommendations to the care plan does not consult the safety gate's decision
 * (docs/backlog/C-1-blm-governance-conformance.md §3). Stated as the intended behaviour with `it.fails`:
 * it passes while apply ignores `eligible`, and fails the day apply honours it.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { registerBehaviorRoutes } from "./registerBehaviorRoutes";

vi.mock("../adaptiveEngine", () => ({ applyAdaptiveEvent: vi.fn(async () => undefined), getAdaptiveReadModel: vi.fn() }));
vi.mock("../registerPhase4Routes", () => ({ runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined) }));

/** The first recommendation is made ineligible, as the gate would mark an unapproved strategy. */
vi.mock("../behaviorPhase3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../behaviorPhase3")>();
  return {
    ...actual,
    loadBehaviorRecommendations: async (...args: Parameters<typeof actual.loadBehaviorRecommendations>) => {
      const recs = await actual.loadBehaviorRecommendations(...args);
      return {
        ...recs,
        recommendations: recs.recommendations.map((r, i) =>
          i === 0 ? { ...r, eligible: false, reviewState: "draft", reason: "unmapped_strategy" } : r,
        ),
      };
    },
  };
});

async function apply(sessionUser: { id: number; email: string; name: string; role: string }, childId: number) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerBehaviorRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const payload = JSON.stringify({ childId, idempotencyKey: `gate-apply-${childId}` });
  try {
    return await new Promise<{ status: number; body: { inserted?: Array<{ interventionId: string }> } }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: "/api/care-plan/apply-recommendations",
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : {} }));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
});

describe("care-plan apply and the safety gate (C-1 F2)", () => {
  it.fails("does not add a recommendation the gate marked ineligible", async () => {
    const mem = storage as MemoryStorage;
    const caregiver = await mem.createUser({ email: `gate-${Date.now()}@example.com`, passwordHash: "x", name: "C", role: "caregiver" } as never);
    const child = await mem.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    for (const daysAgo of [3, 4, 5, 12, 14]) {
      await mem.createBehaviorEvent({
        childId: child.id,
        antecedent: "transition",
        behavior: "hitting",
        consequence: "removed",
        severity: "high",
        contextTags: ["transition"],
        notes: null,
        occurredAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
      });
    }
    const { loadBehaviorRecommendations } = await import("../behaviorPhase3");
    const ineligible = (await loadBehaviorRecommendations(storage, child.id, 28)).recommendations[0];
    expect(ineligible?.eligible).toBe(false);

    const res = await apply({ id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" }, child.id);

    expect(res.status).toBe(200);
    expect(res.body.inserted?.length ?? 0).toBeGreaterThan(0);
    expect(res.body.inserted?.map((i) => i.interventionId)).not.toContain(ineligible!.interventionId);
  });
});
