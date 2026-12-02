/** @vitest-environment node */
/**
 * Assessment API route tests — in-process Express on private loopback.
 * Proves F-ASSESS-001 (therapist analyze 403), F-ASSESS-003 (server recompute),
 * F-ASSESS-002 (item-bank strips IRT), F-ASSESS-004 (Invariant A on HTTP).
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerAssessmentRoutes } from "./registerAssessmentRoutes";
import { assertNoShadowLeakage } from "@shared/assessment/invariants";
import { computeSupportLevel } from "@shared/assessment/deterministicScoring";

vi.mock("../adaptiveEngine", () => ({
  reconcileAdaptiveBaseline: vi.fn().mockResolvedValue(undefined),
  applyAdaptiveEvent: vi.fn(),
  getAdaptiveReadModel: vi.fn(),
}));

type SessionUser = { id: number; email: string; name: string; role?: string };

type JsonRequest = {
  method: string;
  path: string;
  body?: unknown;
};

type JsonResponse = {
  status: number;
  json: Record<string, unknown> | unknown[];
};

async function withAssessmentApp(
  sessionUser: SessionUser | null,
  run: (request: (req: JsonRequest) => Promise<JsonResponse>) => Promise<void>,
  opts?: { defaultChildId?: number },
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (sessionUser) {
      (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    }
    if (opts?.defaultChildId != null) {
      (req as express.Request & { defaultChildId?: number }).defaultChildId = opts.defaultChildId;
    }
    next();
  });
  registerAssessmentRoutes(app);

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
            let json: Record<string, unknown> | unknown[] = {};
            if (text) {
              try {
                json = JSON.parse(text) as Record<string, unknown>;
              } catch {
                json = { raw: text };
              }
            }
            resolve({ status: res.statusCode ?? 0, json });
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

async function seedCaregiverChildTherapist() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `caregiver-${Date.now()}@example.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const therapist = await mem.createUser({
    email: `therapist-${Date.now()}@example.com`,
    passwordHash: "x",
    name: "Therapist",
    role: "therapist",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  await mem.createTherapistChildLink({
    therapistId: therapist.id,
    childId: child.id,
    caregiverId: caregiver.id,
    inviteId: 1,
  });
  return { caregiver, therapist, child };
}

beforeAll(() => {
  process.env.PUBLIC_APP_URL = "https://localhost";
  delete process.env.OPENAI_API_KEY;
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
});


/** Every fixed-form item answered with `response`. */
function allItems(response: number) {
  return ["communication", "social", "adaptive", "play", "physical", "advanced"].flatMap((domain) =>
    Array.from({ length: 12 }, (_, i) => ({ itemCode: `${domain}.${String(i + 1).padStart(2, "0")}`, response })),
  );
}

describe("registerAssessmentRoutes AuthZ + integrity", () => {
  it("returns 401 for unauthenticated analyze", async () => {
    await withAssessmentApp(null, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/assessment/analyze",
        body: { scaleAnswers: { a: 2 }, freeResponses: {} },
      });
      expect(res.status).toBe(401);
    });
  });

  it("denies linked therapist analyze persist (403) and leaves aiSummary unchanged", async () => {
    const { caregiver, therapist, child } = await seedCaregiverChildTherapist();
    const prior = await (storage as MemoryStorage).createSkillAssessment({
      childId: child.id,
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
      aiSummary: "PRIOR_SUMMARY",
    });

    await withAssessmentApp(
      { id: therapist.id, email: therapist.email, name: therapist.name, role: "therapist" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/assessment/analyze",
          body: {
            childId: child.id,
            scaleAnswers: { communication: 1, social: 1 },
            freeResponses: {},
          },
        });
        expect(res.status).toBe(403);
      },
      { defaultChildId: child.id },
    );

    const latest = await storage.getLatestSkillAssessment(child.id);
    expect(latest?.id).toBe(prior.id);
    expect(latest?.aiSummary).toBe("PRIOR_SUMMARY");
    // Caregiver still exists for ownership sanity
    expect(caregiver.id).toBeTruthy();
  });

  it("allows caregiver analyze to persist aiSummary (200)", async () => {
    const { caregiver, child } = await seedCaregiverChildTherapist();
    await (storage as MemoryStorage).createSkillAssessment({
      childId: child.id,
      domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
      supportLevel: 2,
      recommendedComplexity: 2,
    });

    await withAssessmentApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/assessment/analyze",
          body: {
            childId: child.id,
            scaleAnswers: { communication: 1, social: 1, adaptive: 1, play: 1 },
            freeResponses: {},
          },
        });
        expect(res.status).toBe(200);
        const body = res.json as Record<string, unknown>;
        expect(typeof body.summary).toBe("string");
        expect((body.summary as string).length).toBeGreaterThan(0);
      },
      { defaultChildId: child.id },
    );

    const latest = await storage.getLatestSkillAssessment(child.id);
    expect(latest?.aiSummary).toBeTruthy();
    expect(latest?.aiSummary).not.toBe("PRIOR_SUMMARY");
  });

  it("refuses a submission without item responses (400) and stores nothing (client scores are not authoritative)", async () => {
    const { caregiver, child } = await seedCaregiverChildTherapist();
    await withAssessmentApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: { childId: child.id, domainScores: { communication: 3, social: 3, adaptive: 3, play: 3 }, supportLevel: 1, recommendedComplexity: 3 },
        });
        expect(res.status).toBe(400);
      },
      { defaultChildId: child.id },
    );
    expect(await storage.getLatestSkillAssessment(child.id)).toBeFalsy();
  });

  it("recomputes supportLevel on submit despite forged client tier (Invariant A clean)", async () => {
    const { caregiver, child } = await seedCaregiverChildTherapist();
    const domainScores = {
      communication: 1,
      social: 1,
      adaptive: 1,
      play: 1,
      physical: 1,
      advanced: 1,
    };
    const expectedSupport = computeSupportLevel(domainScores);
    expect(expectedSupport).toBe(3);

    await withAssessmentApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores,
            itemResponses: allItems(1),
            supportLevel: 1,
            recommendedComplexity: 3,
          },
        });
        expect(res.status).toBe(201);
        const body = res.json as Record<string, unknown>;
        expect(body.supportLevel).toBe(3);
        expect(body.recommendedComplexity).toBe(1);
        assertNoShadowLeakage(body);
      },
      { defaultChildId: child.id },
    );

    const latest = await storage.getLatestSkillAssessment(child.id);
    expect(latest?.supportLevel).toBe(3);
    expect(latest?.recommendedComplexity).toBe(1);
    assertNoShadowLeakage(latest);

    const mem = storage as MemoryStorage;
    const completed = mem.outboxEventsList.filter((e) => e.eventType === "assessment.completed.v1");
    expect(completed).toHaveLength(1);
    expect(completed[0]?.aggregateType).toBe("skill_assessment");
    expect(completed[0]?.payload).toMatchObject({
      type: "assessment.completed.v1",
      childId: child.id,
    });
    assertNoShadowLeakage(completed[0]?.payload);
  });

  it("strips IRT params from GET /api/assessment/item-bank", async () => {
    const { caregiver } = await seedCaregiverChildTherapist();
    await withAssessmentApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({ method: "GET", path: "/api/assessment/item-bank" });
        expect(res.status).toBe(200);
        const rows = res.json as Array<Record<string, unknown>>;
        expect(Array.isArray(rows)).toBe(true);
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(row).not.toHaveProperty("difficultyB");
          expect(row).not.toHaveProperty("stepThresholds");
          expect(row).not.toHaveProperty("discriminationA");
          expect(row).not.toHaveProperty("guessingC");
          expect(row).toHaveProperty("itemCode");
          expect(row).toHaveProperty("domain");
          expect(row).toHaveProperty("itemText");
        }
      },
    );
  });
});
