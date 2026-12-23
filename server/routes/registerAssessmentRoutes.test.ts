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
import { FIXED_FORM_ITEMS } from "@shared/assessment/fixedForm";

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
            supportLevel: 1,
            recommendedComplexity: 3,
            itemResponses: FIXED_FORM_ITEMS.map((item) => ({
              itemCode: item.itemCode,
              response: 1,
            })),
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

  // Skill check v2 merged with #317 (docs/assessment/SKILL_CHECK_V2.md): missing items are allowed (age-skipped,
  // "Not sure"), but an unknown or repeated item code is refused before anything is stored.
  const twelveAnswers = () => FIXED_FORM_ITEMS.slice(0, 12).map((item) => ({ itemCode: item.itemCode, response: 2 }));
  it.each([
    ["an unknown item code", () => [...twelveAnswers(), { itemCode: "invented.01", response: 2 }]],
    ["a repeated item code", () => [...twelveAnswers(), { itemCode: FIXED_FORM_ITEMS[0].itemCode, response: 3 }]],
    ["no item answers", () => []],
  ])("rejects %s before storage", async (_label, itemResponses) => {
    const { caregiver, child } = await seedCaregiverChildTherapist();
    await withAssessmentApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
            supportLevel: 2,
            itemResponses: itemResponses(),
          },
        });
        expect(res.status).toBe(400);
      },
      { defaultChildId: child.id },
    );
    expect(await storage.getLatestSkillAssessment(child.id)).toBeUndefined();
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

// docs/assessment/SKILL_CHECK_V2.md: server-derived age, minimum answers, null for unscored areas, bounded notes.
describe("skill check v2 submit", () => {
  function itemsFor(domain: string, response: number, count = 12) {
    return Array.from({ length: count }, (_, i) => ({
      itemCode: `${domain}.${String(i + 1).padStart(2, "0")}`,
      response,
    }));
  }

  async function seedWithBirthDate(dateOfBirth: string | null) {
    const { caregiver, child } = await seedCaregiverChildTherapist();
    const mem = storage as MemoryStorage;
    await mem.updateChildProfile(child.id, { dateOfBirth } as Parameters<MemoryStorage["updateChildProfile"]>[1]);
    return { caregiver, child };
  }

  const asCaregiver = (c: { id: number; email: string; name: string }) => ({
    id: c.id,
    email: c.email,
    name: c.name,
    role: "caregiver",
  });

  it("saves the age the server works out from the birth date, never the client's", async () => {
    const { caregiver, child } = await seedWithBirthDate("2022-01-15");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    try {
      await withAssessmentApp(
        asCaregiver(caregiver),
        async (request) => {
          const res = await request({
            method: "POST",
            path: "/api/skill-assessment",
            body: {
              childId: child.id,
              domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
              supportLevel: 2,
              recommendedComplexity: 2,
              ageMonths: 3,
              itemResponses: itemsFor("communication", 2),
            },
          });
          expect(res.status).toBe(201);
          expect((res.json as Record<string, unknown>).ageMonths).toBe(58);
        },
        { defaultChildId: child.id },
      );
    } finally {
      vi.useRealTimers();
    }
    expect((await storage.getLatestSkillAssessment(child.id))?.ageMonths).toBe(58);
  });

  it("saves unscored areas as null and puts null in the completed event, which still validates", async () => {
    const { caregiver, child } = await seedWithBirthDate(null);
    await withAssessmentApp(
      asCaregiver(caregiver),
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
            supportLevel: 3,
            recommendedComplexity: 1,
            itemResponses: [...itemsFor("play", 3), ...itemsFor("social", 1, 4)],
          },
        });
        expect(res.status).toBe(201);
        const body = res.json as Record<string, unknown>;
        expect(body.domainScores).toEqual({ communication: null, social: null, adaptive: null, play: 3 });
        expect(body.supportLevel).toBe(1);
        expect(body.ageMonths).toBeNull();
      },
      { defaultChildId: child.id },
    );
    const mem = storage as MemoryStorage;
    const completed = mem.outboxEventsList.filter((e) => e.eventType === "assessment.completed.v1");
    expect(completed).toHaveLength(1);
    expect((completed[0]?.payload as { payload: { domainScores: unknown } }).payload.domainScores).toEqual({
      communication: null,
      social: null,
      adaptive: null,
      play: 3,
    });
  });

  it("refuses answers that cannot score any area (400) and saves nothing", async () => {
    const { caregiver, child } = await seedWithBirthDate(null);
    await withAssessmentApp(
      asCaregiver(caregiver),
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
            supportLevel: 2,
            recommendedComplexity: 2,
            itemResponses: itemsFor("communication", 2, 2),
          },
        });
        expect(res.status).toBe(400);
        expect((res.json as { message: string }).message).toMatch(/Not enough answers to score any area/);
      },
      { defaultChildId: child.id },
    );
    expect(await storage.getLatestSkillAssessment(child.id)).toBeUndefined();
  });

  it.each([
    ["a note over 500 characters", { "communication-performance": "x".repeat(501) }],
    ["a note under an unknown key", { "favourite-colour": "blue" }],
  ])("refuses %s (400) and saves nothing", async (_label, freeResponseData) => {
    const { caregiver, child } = await seedWithBirthDate(null);
    await withAssessmentApp(
      asCaregiver(caregiver),
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
            supportLevel: 2,
            recommendedComplexity: 2,
            itemResponses: itemsFor("communication", 2),
            freeResponseData,
          },
        });
        expect(res.status).toBe(400);
      },
      { defaultChildId: child.id },
    );
    expect(await storage.getLatestSkillAssessment(child.id)).toBeUndefined();
  });

  it("accepts a 500-character note under an area key", async () => {
    const { caregiver, child } = await seedWithBirthDate(null);
    await withAssessmentApp(
      asCaregiver(caregiver),
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/skill-assessment",
          body: {
            childId: child.id,
            domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
            supportLevel: 2,
            recommendedComplexity: 2,
            itemResponses: itemsFor("communication", 2),
            freeResponseData: { "advanced-performance": "y".repeat(500) },
          },
        });
        expect(res.status).toBe(201);
      },
      { defaultChildId: child.id },
    );
  });
});
