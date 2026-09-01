/** @vitest-environment node */
/**
 * Behavioral Learning closed-loop system test against Postgres.
 * Private Node bind uses http://127.0.0.1; PUBLIC_APP_URL remains https:// (HTTPS-first).
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseStorage,
  setStorageForTests,
  resetStorageForTests,
  storage,
} from "../../server/storage";
import { clearIdempotencyMemory } from "../../server/behaviorAuditService";
import { DuplicateApplyIdempotencyError } from "../../server/storage/duplicateApply";
import { registerBehaviorRoutes } from "../../server/routes/registerBehaviorRoutes";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

vi.mock("../../server/adaptiveEngine", () => ({
  applyAdaptiveEvent: vi.fn().mockResolvedValue(undefined),
  getAdaptiveReadModel: vi.fn(),
}));

vi.mock("../../server/registerPhase4Routes", () => ({
  runCrisisEvaluationForChildWithDelivery: vi.fn().mockResolvedValue(undefined),
}));

type JsonResponse = { status: number; json: Record<string, unknown> | unknown[] };

async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: string },
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerBehaviorRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : undefined,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({
              status: res.statusCode ?? 0,
              json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
            });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}

describeSystem("behavior closed-loop system (Postgres)", () => {
  beforeAll(() => {
    process.env.PUBLIC_APP_URL = "https://localhost";
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });

  afterAll(() => {
    resetStorageForTests();
  });

  beforeEach(() => {
    clearIdempotencyMemory();
  });

  it("persists ABC → recommendations → apply → complete → outcomes across requests", async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caregiver = await storage.createUser({
      email: `sys-${stamp}@example.com`,
      passwordHash: "hash",
      name: "System Caregiver",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: `sys-child-${stamp}`,
      avatar: "child.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      for (const day of [3, 4, 5, 12, 14]) {
        const create = await request("POST", "/api/behavior-events", {
          childId: child.id,
          antecedent: "transition",
          behavior: "hitting",
          consequence: "removed",
          severity: "high",
          contextTags: ["transition"],
          occurredAt: daysAgo(day),
        });
        expect(create.status).toBe(201);
      }

      const listed = await request("GET", `/api/behavior-events?childId=${child.id}`);
      expect(listed.status).toBe(200);
      expect((listed.json as unknown[]).length).toBeGreaterThanOrEqual(5);

      const recs = await request("GET", `/api/behavior/recommendations?childId=${child.id}`);
      expect(recs.status).toBe(200);
      const recBody = recs.json as { recommendations: Array<{ interventionId: string }> };

      const apply = await request("POST", "/api/care-plan/apply-recommendations", {
        childId: child.id,
        idempotencyKey: `system-apply-${stamp}`,
      });
      expect(apply.status).toBe(200);

      const interventionId =
        recBody.recommendations[0]?.interventionId ?? "PRE_TRANSITION_VISUAL_SCHEDULE";
      const complete = await request("POST", "/api/behavior/interventions/complete", {
        childId: child.id,
        interventionId,
        source: "manual",
      });
      expect(complete.status).toBe(200);

      const outcomes = await request(
        "GET",
        `/api/behavior/outcomes?childId=${child.id}&windowDays=28`,
      );
      expect(outcomes.status).toBe(200);
      expect((outcomes.json as { childId: number }).childId).toBe(child.id);

      const journey = await request("GET", `/api/behavior/journey?childId=${child.id}`);
      expect(journey.status).toBe(200);
      expect((journey.json as { analysis?: unknown }).analysis).toBeDefined();
    });

    // Durability: fresh request path still sees ABC rows in DB
    const durable = await storage.listBehaviorEvents(child.id, { limit: 50 });
    expect(durable.length).toBeGreaterThanOrEqual(5);

    const snapshot = {
      windowDays: 28,
      patternIds: [] as string[],
      severityCounts: { low: 0, medium: 0, high: 0 },
      abcEventCount: durable.length,
      recommendationIds: [] as string[],
      adherence7d: null,
    };
    const key = `system-idempotency-${stamp}`;
    await expect(
      storage.applyCarePlanWithOutcomeSnapshot(child.id, [], snapshot, { idempotencyKey: key }),
    ).resolves.toEqual([]);
    await expect(
      storage.applyCarePlanWithOutcomeSnapshot(child.id, [], snapshot, { idempotencyKey: key }),
    ).rejects.toBeInstanceOf(DuplicateApplyIdempotencyError);
  });
});

if (!hasDb) {
  describe("behavior closed-loop system (skipped without DATABASE_URL)", () => {
    it("skips when DATABASE_URL is unset", () => {
      expect(hasDb).toBe(false);
    });
  });
}
