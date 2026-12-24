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
const outboundBodies: string[] = [];
let modelReply = '{"summary":"s","suggestedSupportLevel":2}';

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

async function analyze(opts: { freeText?: string; caregiverName?: string; childName?: string } = {}) {
  const mem = storage as MemoryStorage;
  const caregiverName = opts.caregiverName ?? "C";
  const caregiver = await mem.createUser({ email: `ai-${Date.now()}-${Math.random()}@ex.com`, passwordHash: "x", name: caregiverName, role: "caregiver" });
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: opts.childName ?? "Ada",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: unknown }).sessionUser = { id: caregiver.id, email: caregiver.email, name: caregiverName, role: "caregiver" };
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
      freeResponses: { notes: opts.freeText ?? FREE_TEXT },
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
    outboundBodies.length = 0;
    modelReply = '{"summary":"s","suggestedSupportLevel":2}';
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        outbound.push(String(url));
        outboundBodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ choices: [{ message: { content: modelReply } }] }), { status: 200 });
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

describe("assessment analyze: the outbound flow is protected (V1-REQ-1, A-17)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => {
    resetStorageForTests();
    outbound.length = 0;
    outboundBodies.length = 0;
    modelReply = '{"summary":"s","suggestedSupportLevel":2}';
    vi.stubEnv("OPENAI_API_KEY", "test-placeholder-not-a-key");
    vi.stubEnv("ASSESSMENT_AI_ANALYSIS", "1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        outbound.push(String(url));
        outboundBodies.push(String(init?.body ?? ""));
        return new Response(JSON.stringify({ choices: [{ message: { content: modelReply } }] }), { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends no names, emails, phone numbers, dates or ids; the child appears only as [child]", async () => {
    const res = await analyze({
      childName: "Ada Lovelace",
      caregiverName: "Grace Hopper",
      freeText: "Ada Lovelace, born 2019-03-04. Call Grace on 07700 900123 or grace@example.org.",
    });
    expect(res.status).toBe(200);
    expect(outboundBodies).toHaveLength(1);
    const body = outboundBodies[0];
    for (const leaked of ["Ada", "Lovelace", "Grace", "Hopper", "2019-03-04", "07700 900123", "grace@example.org", "childId"]) {
      expect(body).not.toContain(leaked);
    }
    expect(body).toContain("[child]");
    expect(body).toContain("[caregiver]");
    expect(body).toContain("[phone]");
  });

  it.each([
    ["a reply that is not JSON", "I cannot assess this child."],
    ["support level 7", '{"summary":"s","suggestedSupportLevel":7}'],
    ["a domain score of 0", '{"summary":"s","suggestedDomainScores":{"social":0}}'],
    ["an unknown domain", '{"summary":"s","suggestedDomainScores":{"diagnosis":2}}'],
    ["an empty summary", '{"summary":""}'],
  ])("%s gives the fixed 502 and never the model's text", async (_label, reply) => {
    modelReply = reply;
    const res = await analyze();
    expect(res.status).toBe(502);
    expect(res.json).toEqual({ message: "AI analysis is unavailable right now." });
  });

  it("a well-formed reply comes back with its checked values", async () => {
    modelReply = '{"summary":"Needs support with requests.","suggestedDomainScores":{"communication":2},"suggestedSupportLevel":2}';
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.json.summary).toBe("Needs support with requests.");
  });
});
