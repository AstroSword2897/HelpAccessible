/** @vitest-environment node */
/**
 * C-1 conformance: GET /api/behavior/export and GET/PUT /api/behavior/learner-profile had no tests.
 * The export returns one child's own records only; the learner profile is the caregiver's to read and
 * write, and a complete profile (2+ reinforcer categories) is what switches on the phase-4b inference rules.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { isLearnerProfileComplete } from "@shared/behavior/learnerProfileSchema";
import { registerBehaviorRoutes } from "./registerBehaviorRoutes";

vi.mock("../adaptiveEngine", () => ({
  applyAdaptiveEvent: vi.fn(async () => undefined),
  getAdaptiveReadModel: vi.fn(),
  reconcileAdaptiveBaseline: vi.fn(async () => undefined),
}));
vi.mock("../registerPhase4Routes", () => ({ runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined) }));

type User = { id: number; email: string; name: string; role: string };
type Reply = { status: number; body: unknown };

async function call(user: User, method: string, path: string, body?: unknown): Promise<Reply> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: User }).sessionUser = user;
    next();
  });
  registerBehaviorRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const payload = body === undefined ? undefined : JSON.stringify(body);
  try {
    return await new Promise<Reply>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : undefined,
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : undefined }));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

async function family(label: string, role: "caregiver" | "therapist" = "caregiver") {
  const mem = storage as MemoryStorage;
  const u = await mem.createUser({ email: `${label}-${Math.random()}@example.com`, passwordHash: "x", name: label, role } as never);
  const child = await mem.createChildProfile({ userId: u.id, name: `${label}-kid`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  await mem.createBehaviorEvent({
    childId: child.id,
    antecedent: `${label} antecedent`,
    behavior: "hitting",
    consequence: "removed",
    severity: "high",
    contextTags: [],
    notes: `${label} private note`,
    occurredAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
  });
  return { user: { id: u.id, email: u.email, name: u.name, role } as User, childId: child.id };
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

describe("GET /api/behavior/export (C-1)", () => {
  it("returns the caregiver's own child's records and nothing of another family", async () => {
    const a = await family("famA");
    await family("famB");

    const res = await call(a.user, "GET", `/api/behavior/export?childId=${a.childId}`);

    expect(res.status).toBe(200);
    const body = res.body as { childId: number; windowDays: number; behaviorEvents: Array<{ childId: number }> };
    expect(body.childId).toBe(a.childId);
    expect(body.windowDays).toBe(28);
    expect(body.behaviorEvents.length).toBe(1);
    expect(body.behaviorEvents.every((e) => e.childId === a.childId)).toBe(true);
    expect(JSON.stringify(body)).not.toContain("famB");
  });

  it("refuses another family's child (403), a missing child (404) and an out-of-range window (400)", async () => {
    const a = await family("famA");
    const b = await family("famB");
    expect((await call(a.user, "GET", `/api/behavior/export?childId=${b.childId}`)).status).toBe(403);
    expect((await call(a.user, "GET", `/api/behavior/export?childId=999999`)).status).toBe(404);
    expect((await call(a.user, "GET", `/api/behavior/export?childId=${a.childId}&windowDays=365`)).status).toBe(400);
  });
});

describe("patterns, outcomes and journey refuse another family's child (C-1)", () => {
  it("answers the owner and refuses another caregiver (403) on each", async () => {
    const a = await family("famA");
    const b = await family("famB");
    for (const path of ["/api/behavior-events/patterns", "/api/behavior/outcomes", "/api/behavior/journey"]) {
      expect((await call(a.user, "GET", `${path}?childId=${a.childId}`)).status, `${path} owner`).toBe(200);
      expect((await call(a.user, "GET", `${path}?childId=${b.childId}`)).status, `${path} other family`).toBe(403);
    }
  });

  it("refuses a therapist with no link to the child (journey allows only linked therapists)", async () => {
    const a = await family("famA");
    const t = await family("ther", "therapist");
    expect((await call(t.user, "GET", `/api/behavior/journey?childId=${a.childId}`)).status).toBe(403);
  });
});

describe("GET/PUT /api/behavior/learner-profile (C-1)", () => {
  const complete = { reinforcerCategories: ["social:praise", "sensory:movement"], regulationStrategies: ["deep breaths"] };

  it("starts empty, saves the caregiver's profile, and reads it back", async () => {
    const a = await family("famA");
    expect((await call(a.user, "GET", `/api/behavior/learner-profile?childId=${a.childId}`)).body).toBeNull();

    const put = await call(a.user, "PUT", "/api/behavior/learner-profile", { childId: a.childId, ...complete });
    expect(put.status).toBe(200);

    const got = await call(a.user, "GET", `/api/behavior/learner-profile?childId=${a.childId}`);
    expect(got.body).toMatchObject({ childId: a.childId, ...complete });
    expect(isLearnerProfileComplete(got.body as { reinforcerCategories: string[] })).toBe(true);
  });

  it("refuses another family (403 read and write), a therapist writing (403), and an invalid body (400)", async () => {
    const a = await family("famA");
    const b = await family("famB");
    const t = await family("ther", "therapist");
    expect((await call(a.user, "GET", `/api/behavior/learner-profile?childId=${b.childId}`)).status).toBe(403);
    expect((await call(a.user, "PUT", "/api/behavior/learner-profile", { childId: b.childId, ...complete })).status).toBe(403);
    expect((await call(t.user, "PUT", "/api/behavior/learner-profile", { childId: a.childId, ...complete })).status).toBe(403);
    expect(
      (await call(a.user, "PUT", "/api/behavior/learner-profile", { childId: a.childId, reinforcerCategories: ["not a token"] })).status,
    ).toBe(400);
    expect(await storage.getLearnerProfile(b.childId)).toBeFalsy();
  });
});
