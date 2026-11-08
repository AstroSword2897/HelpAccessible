/** @vitest-environment node */
// SEC-09: 5xx responses never carry database text or the upstream model's error body.
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerAssessmentRoutes } from "./registerAssessmentRoutes";

vi.mock("../adaptiveEngine", () => ({
  reconcileAdaptiveBaseline: vi.fn().mockResolvedValue(undefined),
  applyAdaptiveEvent: vi.fn(),
  getAdaptiveReadModel: vi.fn(),
}));

const DB_TEXT = 'duplicate key value violates unique constraint "skill_assessments_pkey"';
const UPSTREAM_TEXT = "upstream-internal-detail org-12345 quota";

async function analyze(): Promise<{ status: number; json: { message?: string } }> {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({ email: `leak-${Math.random()}@ex.com`, passwordHash: "x", name: "C", role: "caregiver" });
  const child = await mem.createChildProfile({ userId: caregiver.id, name: "Ada", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as Parameters<MemoryStorage["createChildProfile"]>[0]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: unknown }).sessionUser = { id: caregiver.id, email: caregiver.email, name: "C", role: "caregiver" };
    next();
  });
  registerAssessmentRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (srv.address() as { port: number }).port;
  try {
    return await new Promise((resolve, reject) => {
      const payload = JSON.stringify({ childId: child.id, scaleAnswers: { comm1: 2 }, freeResponses: {} });
      const req = http.request(
        { hostname: "127.0.0.1", port, path: "/api/assessment/analyze", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} }));
        },
      );
      req.on("error", reject);
      req.write(payload);
      req.end();
    });
  } finally {
    srv.close();
  }
}

describe("assessment analyze error bodies (SEC-09)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("a storage failure returns the generic 500 message, not the database text", async () => {
    vi.spyOn(storage as MemoryStorage, "updateLatestSkillAssessmentAiSummary").mockRejectedValue(new Error(DB_TEXT));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await analyze();
    expect(res.status).toBe(500);
    expect(res.json.message).toBe("Internal Server Error");
  });

  it("an upstream model failure returns a fixed 502 message without the upstream body", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-placeholder-not-a-key");
    vi.stubEnv("ASSESSMENT_AI_ANALYSIS", "1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(UPSTREAM_TEXT, { status: 500 })));
    const res = await analyze();
    expect(res.status).toBe(502);
    expect(res.json.message).toBe("AI analysis is unavailable right now.");
    expect(JSON.stringify(res.json)).not.toContain("org-12345");
  });
});
