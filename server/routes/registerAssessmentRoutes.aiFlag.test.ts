/** @vitest-environment node */
/**
 * VERIFY-4: caregiver free text about a child reaches an external model only when
 * ASSESSMENT_AI_ANALYSIS is explicitly on (and a key exists). A key alone is not consent.
 * See docs/backlog/VERIFY-4-assessment-ai-off-by-default.md. The network is faked; nothing is sent.
 */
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

const FREE_TEXT = "Ada Example, age 6, seizures since March, attends Oakfield School";
const outbound: string[] = [];

function post(port: number, body: unknown): Promise<{ status: number; json: { summary?: string } }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/api/assessment/analyze",
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
      },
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
}

async function analyze() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({ email: `ai-${Date.now()}-${Math.random()}@ex.com`, passwordHash: "x", name: "C", role: "caregiver" });
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Ada",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: unknown }).sessionUser = { id: caregiver.id, email: caregiver.email, name: "C", role: "caregiver" };
    next();
  });
  registerAssessmentRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    return await post((server.address() as { port: number }).port, {
      childId: child.id,
      scaleAnswers: { comm1: 2, social1: 3 },
      freeResponses: { notes: FREE_TEXT },
    });
  } finally {
    server.close();
  }
}

describe("assessment analyze: external AI only when explicitly enabled (VERIFY-4)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    resetStorageForTests();
    outbound.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        outbound.push(String(url));
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"summary":"s","suggestedSupportLevel":2}' } }] }), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("a key alone sends nothing out and returns the deterministic summary", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-placeholder-not-a-key");
    vi.stubEnv("ASSESSMENT_AI_ANALYSIS", "");
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(outbound.filter((u) => u.includes("api.openai.com"))).toEqual([]);
    expect(res.json.summary).toMatch(/^Based on the scale answers/);
    expect(res.json.summary).not.toContain("OPENAI_API_KEY");
  });

  it("the flag on with a key makes exactly one outbound request (explicit opt-in still works)", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-placeholder-not-a-key");
    vi.stubEnv("ASSESSMENT_AI_ANALYSIS", "1");
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(outbound.filter((u) => u.includes("api.openai.com"))).toHaveLength(1);
  });

  it("the flag on without a key sends nothing out", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("ASSESSMENT_AI_ANALYSIS", "1");
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(outbound).toEqual([]);
    expect(res.json.summary).toMatch(/^Based on the scale answers/);
  });
});
