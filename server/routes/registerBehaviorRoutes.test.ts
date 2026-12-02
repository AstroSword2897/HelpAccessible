/** @vitest-environment node */
/**
 * Behavior API route tests — in-process Express on private loopback (http://127.0.0.1).
 * Public URLs remain HTTPS-first (PUBLIC_APP_URL); TLS terminates at the edge in production.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { registerBehaviorRoutes } from "./registerBehaviorRoutes";

const applyAdaptiveEvent = vi.fn().mockResolvedValue(undefined);
const runCrisisEvaluationForChildWithDelivery = vi.fn().mockResolvedValue(undefined);

vi.mock("../adaptiveEngine", () => ({
  applyAdaptiveEvent: (...args: unknown[]) => applyAdaptiveEvent(...args),
  getAdaptiveReadModel: vi.fn(),
}));

vi.mock("../registerPhase4Routes", () => ({
  runCrisisEvaluationForChildWithDelivery: (...args: unknown[]) =>
    runCrisisEvaluationForChildWithDelivery(...args),
}));

type JsonRequest = {
  method: string;
  path: string;
  body?: unknown;
};

type JsonResponse = {
  status: number;
  json: Record<string, unknown> | unknown[];
};

async function withBehaviorApp(
  sessionUser: { id: number; email: string; name: string; role?: string },
  run: (request: (req: JsonRequest) => Promise<JsonResponse>) => Promise<void>,
  opts?: { defaultChildId?: number },
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser; defaultChildId?: number }).sessionUser =
      sessionUser;
    if (opts?.defaultChildId != null) {
      (req as express.Request & { defaultChildId?: number }).defaultChildId = opts.defaultChildId;
    }
    next();
  });
  registerBehaviorRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = async ({ method, path, body }: JsonRequest): Promise<JsonResponse> => {
    return new Promise((resolve, reject) => {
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
  };

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `caregiver-${Date.now()}@example.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}

async function seedHighAbc(childId: number, days: number[]) {
  for (const day of days) {
    await (storage as MemoryStorage).createBehaviorEvent({
      childId,
      antecedent: "transition",
      behavior: "hitting",
      consequence: "removed",
      severity: "high",
      contextTags: ["transition"],
      notes: null,
      occurredAt: new Date(daysAgo(day)),
    });
  }
}

beforeAll(() => {
  process.env.PUBLIC_APP_URL = "https://localhost";
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
  applyAdaptiveEvent.mockClear();
  runCrisisEvaluationForChildWithDelivery.mockClear();
  applyAdaptiveEvent.mockResolvedValue(undefined);
  runCrisisEvaluationForChildWithDelivery.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/behavior-events", () => {
  it("creates event 201, fires adaptive sensory path and crisis eval", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: child.id,
          antecedent: "noise",
          behavior: "cover ears",
          consequence: "leave room",
          severity: "high",
          contextTags: ["noise"],
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(201);
      const body = res.json as Record<string, unknown>;
      expect(body.childId).toBe(child.id);
      expect(body.severity).toBe("high");
      expect(applyAdaptiveEvent).toHaveBeenCalled();
      const adaptiveArg = applyAdaptiveEvent.mock.calls[0]?.[1] as {
        eventType: string;
        payload: { channel: string };
      };
      expect(adaptiveArg.eventType).toBe("SENSORY_OVERLOAD_DETECTED");
      expect(adaptiveArg.payload.channel).toBe("sound");
      await vi.waitFor(() => {
        expect(runCrisisEvaluationForChildWithDelivery).toHaveBeenCalled();
      });
    });
  });

  it("maps sensory tag to visual channel for intensity-scoped ABC rows", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: child.id,
          antecedent: "lights",
          behavior: "squint",
          consequence: "dimmed",
          severity: "medium",
          contextTags: ["meltdown", "sensory"],
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(201);
      const adaptiveArg = applyAdaptiveEvent.mock.calls[0]?.[1] as {
        payload: { channel: string };
      };
      expect(adaptiveArg.payload.channel).toBe("visual");
    });
  });

  it("does not push adaptive events for routine low-severity ABC rows", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    applyAdaptiveEvent.mockClear();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: child.id,
          antecedent: "transition",
          behavior: "pause",
          consequence: "wait",
          severity: "low",
          contextTags: [],
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(201);
      expect(applyAdaptiveEvent).not.toHaveBeenCalled();
    });
  });

  it("returns 400 on invalid body", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: { childId: child.id, severity: "high" },
      });
      expect(res.status).toBe(400);
    });
  });

  it("returns 403 for non-caregiver", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "therapist" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: child.id,
          antecedent: "a",
          behavior: "b",
          consequence: "c",
          severity: "low",
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(403);
    });
  });

  it("returns 403 when caregiver does not own child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: "other@example.com",
      passwordHash: "x",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    await withBehaviorApp({ ...other, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: child.id,
          antecedent: "a",
          behavior: "b",
          consequence: "c",
          severity: "low",
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(403);
      expect(caregiver.id).not.toBe(other.id);
    });
  });

  it("returns 404 for missing child", async () => {
    const { caregiver } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior-events",
        body: {
          childId: 999999,
          antecedent: "a",
          behavior: "b",
          consequence: "c",
          severity: "low",
          occurredAt: new Date().toISOString(),
        },
      });
      expect(res.status).toBe(404);
    });
  });
});

describe("GET /api/behavior-events", () => {
  it("lists events with severity filter", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await (storage as MemoryStorage).createBehaviorEvent({
      childId: child.id,
      antecedent: "a",
      behavior: "b",
      consequence: "c",
      severity: "high",
      contextTags: [],
      notes: null,
      occurredAt: new Date(),
    });
    await (storage as MemoryStorage).createBehaviorEvent({
      childId: child.id,
      antecedent: "a2",
      behavior: "b2",
      consequence: "c2",
      severity: "low",
      contextTags: [],
      notes: null,
      occurredAt: new Date(),
    });

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior-events?childId=${child.id}&severity=high`,
      });
      expect(res.status).toBe(200);
      const list = res.json as Array<{ severity: string }>;
      expect(list.length).toBe(1);
      expect(list[0].severity).toBe("high");
    });
  });

  it("returns 403 when listing another caregiver's child", async () => {
    const { child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: "list-idor@example.com",
      passwordHash: "x",
      name: "Other",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    await withBehaviorApp({ ...other, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior-events?childId=${child.id}`,
      });
      expect(res.status).toBe(403);
    });
  });

  it("returns 404 for missing child", async () => {
    const { caregiver } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: "/api/behavior-events?childId=999999",
      });
      expect(res.status).toBe(404);
    });
  });
});

describe("GET /api/behavior/recommendations", () => {
  it("returns recommendations and honors windowDays + trace=1", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior/recommendations?childId=${child.id}&windowDays=28&trace=1`,
      });
      expect(res.status).toBe(200);
      const body = res.json as {
        childId: number;
        patterns: unknown[];
        recommendations: unknown[];
        engineTrace?: unknown;
      };
      expect(body.childId).toBe(child.id);
      expect(Array.isArray(body.patterns)).toBe(true);
      expect(body.engineTrace).toBeDefined();
    });
  });

  it("returns 403 for non-owner", async () => {
    const { child } = await seedCaregiverChild();
    const other = await (storage as MemoryStorage).createUser({
      email: "o2@example.com",
      passwordHash: "x",
      name: "O",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    await withBehaviorApp({ ...other, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior/recommendations?childId=${child.id}`,
      });
      expect(res.status).toBe(403);
    });
  });
});

describe("POST /api/care-plan/apply-recommendations", () => {
  it("applies recommendations and returns inserted items", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, idempotencyKey: `apply-${child.id}-1` },
      });
      expect(res.status).toBe(200);
      const body = res.json as {
        childId: number;
        inserted: Array<{ id: number; interventionId: string }>;
        carePlanItemCount: number;
      };
      expect(body.childId).toBe(child.id);
      // The response reports what was really stored: the same items, by id, not just the same count.
      const stored = await storage.listCarePlanItems(child.id);
      expect(body.inserted.length).toBeGreaterThan(0);
      expect(body.carePlanItemCount).toBe(body.inserted.length);
      const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;
      expect(body.inserted.map(({ id, interventionId }) => ({ id, interventionId })).sort(byId)).toEqual(
        stored.map(({ id, interventionId }) => ({ id, interventionId })).sort(byId),
      );
    });
  });

  it("returns 409 on duplicate idempotency key when items were inserted", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);
    const key = `duplicate-key-${child.id}-v1`;

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const first = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, idempotencyKey: key },
      });
      expect(first.status).toBe(200);
      const firstBody = first.json as { inserted: unknown[] };
      if (firstBody.inserted.length === 0) {
        return;
      }
      // Clear plan so patch would append again — idempotency memory still has the key.
      await (storage as MemoryStorage).replaceCarePlanItems(child.id, []);
      const second = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, idempotencyKey: key },
      });
      expect(second.status).toBe(409);
    });
  });

  // BLM-D-01 / UX-03 / ARC-02: only the ideas the parent saw are adopted; a stale screen is refused.
  it("adds only the interventionIds the caller sent, not every eligible recommendation", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const recs = await request({ method: "GET", path: `/api/behavior/recommendations?childId=${child.id}` });
      const ids = (recs.json as { recommendations: Array<{ interventionId: string }> }).recommendations.map(
        (r) => r.interventionId,
      );
      expect(ids.length).toBeGreaterThan(1);

      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, interventionIds: [ids[1]], idempotencyKey: `apply-ids-${child.id}` },
      });
      expect(res.status).toBe(200);
      const stored = await storage.listCarePlanItems(child.id);
      expect(stored.map((s) => s.interventionId)).toEqual([ids[1]]);
    });
  });

  it("treats a repeated interventionId as one selection (adds it once, no 400)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const recs = await request({ method: "GET", path: `/api/behavior/recommendations?childId=${child.id}` });
      const first = (recs.json as { recommendations: Array<{ interventionId: string }> }).recommendations[0].interventionId;
      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, interventionIds: [first, first], idempotencyKey: `apply-dup-${child.id}` },
      });
      expect(res.status).toBe(200);
      expect((await storage.listCarePlanItems(child.id)).map((s) => s.interventionId)).toEqual([first]);
    });
  });

  // ADR-019 / Package 2: the snapshot records each lineage state separately; the generated list is unchanged.
  it("records displayed, selected, allowed, applied and in-plan ideas separately in the outcome snapshot", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const recs = await request({ method: "GET", path: `/api/behavior/recommendations?childId=${child.id}` });
      const ids = (recs.json as { recommendations: Array<{ interventionId: string }> }).recommendations.map((r) => r.interventionId);
      expect(ids.length).toBeGreaterThan(1);
      const shown = ids.slice(0, 3);

      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, interventionIds: [shown[0]], idempotencyKey: `apply-lineage-${child.id}` },
      });
      expect(res.status).toBe(200);
      const [snap] = await storage.listOutcomeSnapshots(child.id);
      expect(snap.recommendationIds).toEqual(ids);
      expect(snap.recommendationLineage).toEqual({
        displayed: [shown[0]],
        selected: [shown[0]],
        gateAllowed: [shown[0]],
        gateRefused: [],
        applied: [shown[0]],
        inPlan: [shown[0]],
      });
    });
  });

  it("returns 409 RECOMMENDATIONS_CHANGED and adds nothing when a sent id is no longer recommended", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [3, 4, 5, 12, 14]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const recs = await request({ method: "GET", path: `/api/behavior/recommendations?childId=${child.id}` });
      const ids = (recs.json as { recommendations: Array<{ interventionId: string }> }).recommendations.map(
        (r) => r.interventionId,
      );
      const { INTERVENTION_CATALOG } = await import("@shared/behavior/interventionCatalog");
      const notRecommended = Object.keys(INTERVENTION_CATALOG).find((id) => !ids.includes(id));
      expect(notRecommended).toBeDefined();

      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, interventionIds: [ids[0], notRecommended], idempotencyKey: `apply-stale-${child.id}` },
      });
      expect(res.status).toBe(409);
      expect((res.json as { message: string }).message).toBe("RECOMMENDATIONS_CHANGED");
      expect(await storage.listCarePlanItems(child.id)).toEqual([]);
    });
  });

  it("a care-plan items save failure returns the generic 500 message, not the database text (SEC-09)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    vi.spyOn(storage as MemoryStorage, "replaceCarePlanItems").mockRejectedValueOnce(
      new Error('insert or update on table "care_plan_items" violates foreign key constraint'),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: "/api/care-plan/items", body: { childId: child.id, items: [] } });
      expect(res.status).toBe(500);
      expect((res.json as { message: string }).message).toBe("Internal Server Error");
    });
  });

  it("rejects a body that sends both interventionIds and recommendationRanks", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, interventionIds: ["PRE_TRANSITION_VISUAL_SCHEDULE"], recommendationRanks: [1] },
      });
      expect(res.status).toBe(400);
    });
  });
});

describe("POST /api/behavior/interventions/complete", () => {
  it("records completion with cooldown", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
          source: "manual",
        },
      });
      expect(res.status).toBe(200);
      const body = res.json as {
        interventionId: string;
        isDuplicate: boolean;
        cooldownExpiresAt?: string;
      };
      expect(body.interventionId).toBe("PRE_TRANSITION_VISUAL_SCHEDULE");
      expect(body.isDuplicate).toBe(false);
    });
  });

  it("returns 400 for unknown interventionId (Zod rejects before handler 422)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "NOT_A_REAL_INTERVENTION",
          source: "manual",
        },
      });
      expect(res.status).toBe(400);
    });
  });

  it("returns 400 for completedAt too far in the future", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
          source: "manual",
          completedAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        },
      });
      expect(res.status).toBe(400);
    });
  });

  it("returns 403 when carePlanItemId belongs to another child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const otherChild = await (storage as MemoryStorage).createChildProfile({
      userId: caregiver.id,
      name: "OtherKid",
      avatar: "b.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const items = await (storage as MemoryStorage).replaceCarePlanItems(otherChild.id, [
      {
        childId: otherChild.id,
        goalText: "Goal",
        interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
        sourceRuleId: "test",
        reviewDate: new Date(),
      } as Parameters<MemoryStorage["replaceCarePlanItems"]>[1][0],
    ]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
          source: "manual",
          carePlanItemId: items[0].id,
        },
      });
      expect(res.status).toBe(403);
    });
  });

  it("flags isDuplicate on same completedAt", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const completedAt = new Date().toISOString();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const first = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
          source: "manual",
          completedAt,
        },
      });
      expect(first.status).toBe(200);
      const second = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
          source: "manual",
          completedAt,
        },
      });
      expect(second.status).toBe(200);
      expect((second.json as { isDuplicate: boolean }).isDuplicate).toBe(true);
    });
  });
});

describe("GET /api/behavior/outcomes and journey", () => {
  it("returns outcomes shape including trends", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await seedHighAbc(child.id, [1, 2, 8, 9]);

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior/outcomes?childId=${child.id}&windowDays=28`,
      });
      expect(res.status).toBe(200);
      const body = res.json as {
        adherence7d: unknown;
        frequencyTrend: { direction: string };
        regulationTrend: { direction: string };
      };
      expect(body.adherence7d).toBeDefined();
      expect(body.frequencyTrend.direction).toBeTruthy();
      expect(body.regulationTrend.direction).toBeTruthy();
    });
  });

  it("returns journey result", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/behavior/journey?childId=${child.id}`,
      });
      expect(res.status).toBe(200);
      const body = res.json as {
        analysis?: unknown;
        gates?: unknown;
        feedback?: unknown;
        skillStateMap?: unknown;
      };
      expect(body.analysis).toBeDefined();
      expect(body.gates).toBeDefined();
      expect(body.feedback).toBeDefined();
    });
  });

  it("outcomes 404 for missing child", async () => {
    const { caregiver } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: "/api/behavior/outcomes?childId=999999&windowDays=28",
      });
      expect(res.status).toBe(404);
    });
  });
});

describe("care-plan items", () => {
  it("replace persists and list returns items", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const replace = await request({
        method: "POST",
        path: "/api/care-plan/items",
        body: {
          childId: child.id,
          items: [
            {
              goalText: "Use visual schedule before transitions",
              interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
              sourceRuleId: "manual",
              reviewDate: daysAgo(0).slice(0, 10),
            },
          ],
        },
      });
      expect(replace.status).toBe(201);

      const list = await request({
        method: "GET",
        path: `/api/care-plan/items?childId=${child.id}`,
      });
      expect(list.status).toBe(200);
      expect((list.json as unknown[]).length).toBe(1);
    });
  });

  it("replace returns 403 for therapist role", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "therapist" }, async (request) => {
      const replace = await request({
        method: "POST",
        path: "/api/care-plan/items",
        body: {
          childId: child.id,
          items: [
            {
              goalText: "Should not persist",
              reviewDate: daysAgo(0).slice(0, 10),
            },
          ],
        },
      });
      expect(replace.status).toBe(403);
    });
  });
});

describe("closed-loop smoke", () => {
  it("ABC → recommendations → apply → complete → outcomes", async () => {
    const { caregiver, child } = await seedCaregiverChild();

    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      for (const day of [3, 4, 5, 12, 14]) {
        const create = await request({
          method: "POST",
          path: "/api/behavior-events",
          body: {
            childId: child.id,
            antecedent: "transition",
            behavior: "hitting",
            consequence: "removed",
            severity: "high",
            contextTags: ["transition"],
            occurredAt: daysAgo(day),
          },
        });
        expect(create.status).toBe(201);
      }

      const recs = await request({
        method: "GET",
        path: `/api/behavior/recommendations?childId=${child.id}`,
      });
      expect(recs.status).toBe(200);
      const recBody = recs.json as { recommendations: Array<{ interventionId: string }> };

      const apply = await request({
        method: "POST",
        path: "/api/care-plan/apply-recommendations",
        body: { childId: child.id, idempotencyKey: `smoke-closed-loop-${child.id}` },
      });
      expect(apply.status).toBe(200);

      const interventionId =
        recBody.recommendations[0]?.interventionId ?? "PRE_TRANSITION_VISUAL_SCHEDULE";
      const complete = await request({
        method: "POST",
        path: "/api/behavior/interventions/complete",
        body: {
          childId: child.id,
          interventionId,
          source: "manual",
        },
      });
      expect(complete.status).toBe(200);

      const outcomes = await request({
        method: "GET",
        path: `/api/behavior/outcomes?childId=${child.id}&windowDays=28`,
      });
      expect(outcomes.status).toBe(200);
      expect((outcomes.json as { childId: number }).childId).toBe(child.id);

      const listed = await request({
        method: "GET",
        path: `/api/behavior-events?childId=${child.id}`,
      });
      expect((listed.json as unknown[]).length).toBeGreaterThanOrEqual(5);
    });
  });
});

// D-14: an ABC entry keeps the time it happened, inside the range a pattern can use; anything else is refused and
// nothing is stored.
describe("POST /api/behavior-events occurredAt range (D-14)", () => {
  const HOUR = 3600_000;
  const DAY = 24 * HOUR;
  const post = (request: Parameters<Parameters<typeof withBehaviorApp>[1]>[0], childId: number, occurredAt: string) =>
    request({
      method: "POST",
      path: "/api/behavior-events",
      body: { childId, antecedent: "transition", behavior: "cried", consequence: "comforted", severity: "low", occurredAt },
    });

  it("stores a moment logged later with the time it happened", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const twoHoursAgo = new Date(Date.now() - 2 * HOUR).toISOString();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await post(request, child.id, twoHoursAgo);
      expect(res.status).toBe(201);
    });
    const [row] = await storage.listBehaviorEvents(child.id);
    expect(new Date(row.occurredAt).toISOString()).toBe(twoHoursAgo);
  });

  it("refuses a time in the future and stores nothing", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await post(request, child.id, new Date(Date.now() + HOUR).toISOString());
      expect(res.status).toBe(400);
      expect(res.json).toEqual({ message: "That time is in the future. Choose when it happened.", field: "occurredAt" });
    });
    expect(await storage.listBehaviorEvents(child.id)).toEqual([]);
  });

  it("refuses a time older than 90 days and stores nothing", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await post(request, child.id, new Date(Date.now() - 91 * DAY).toISOString());
      expect(res.status).toBe(400);
      expect(res.json).toEqual({ message: "That time is more than 90 days ago.", field: "occurredAt" });
    });
    expect(await storage.listBehaviorEvents(child.id)).toEqual([]);
  });

  it("accepts the edges: 2 minutes ahead (clock drift) and 89 days ago", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      expect((await post(request, child.id, new Date(Date.now() + 2 * 60_000).toISOString())).status).toBe(201);
      expect((await post(request, child.id, new Date(Date.now() - 89 * DAY).toISOString())).status).toBe(201);
    });
    expect(await storage.listBehaviorEvents(child.id)).toHaveLength(2);
  });
});

// 2026-10-28 (docs/ADAPTIVE_UI_NOTES.md): only a recent moment drives the live tablet. A high-intensity entry logged
// hours later still counts for patterns, but it must not put the child's current session into sensory overload.
describe("ABC entries and the live adaptive tablet", () => {
  const sensoryEntry = (childId: number, occurredAt: string) => ({
    method: "POST" as const,
    path: "/api/behavior-events",
    body: { childId, antecedent: "noise", behavior: "cover ears", consequence: "leave room", severity: "high", contextTags: ["noise"], occurredAt },
  });

  it("a moment from the last hour sends the sensory signal", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request(sensoryEntry(child.id, new Date(Date.now() - 10 * 60_000).toISOString()));
      expect(res.status).toBe(201);
    });
    expect(applyAdaptiveEvent).toHaveBeenCalledTimes(1);
  });

  it("a moment logged three hours later is stored but sends no signal to the tablet", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withBehaviorApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request(sensoryEntry(child.id, new Date(Date.now() - 3 * 3600_000).toISOString()));
      expect(res.status).toBe(201);
    });
    expect(applyAdaptiveEvent).not.toHaveBeenCalled();
    expect(await storage.listBehaviorEvents(child.id)).toHaveLength(1);
  });
});
