/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerInstructionalSafetyRoutes } from "./registerInstructionalSafetyRoutes";
import { applyAdaptiveEvent } from "../adaptiveEngine";
import { ADAPTIVE_EVENT_SCHEMA_VERSION } from "@shared/adaptive/constants";

type JsonRequest = {
  method: string;
  path: string;
  body?: unknown;
};

type JsonResponse = {
  status: number;
  json: Record<string, unknown> | unknown[];
};

async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: string },
  run: (request: (req: JsonRequest) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerInstructionalSafetyRoutes(app);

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
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function seed() {
  const user = await storage.createUser({
    email: "owner@example.com",
    passwordHash: "hash",
    name: "Owner",
    role: "caregiver",
  } as Parameters<typeof storage.createUser>[0]);
  const other = await storage.createUser({
    email: "other@example.com",
    passwordHash: "hash",
    name: "Other",
    role: "caregiver",
  } as Parameters<typeof storage.createUser>[0]);
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Ari",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { user, other, child };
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
});

afterEach(() => {
  resetStorageForTests();
});

describe("instructional safety routes", () => {
  it("returns 200 for the owner, 403 for another caregiver, and 404 for a missing child", async () => {
    const { user, other, child } = await seed();
    await withApp({ id: user.id, email: user.email, name: user.name, role: "caregiver" }, async (request) => {
      const ok = await request({ method: "GET", path: `/api/instructional/decisions?childId=${child.id}` });
      expect(ok.status).toBe(200);
      const missing = await request({ method: "GET", path: "/api/instructional/decisions?childId=99999" });
      expect(missing.status).toBe(404);
    });
    await withApp({ id: other.id, email: other.email, name: other.name, role: "caregiver" }, async (request) => {
      const forbidden = await request({ method: "GET", path: `/api/instructional/decisions?childId=${child.id}` });
      expect(forbidden.status).toBe(403);
    });
  });

  it("logs a declined ladder skip without applying it", async () => {
    const { user, child } = await seed();
    await withApp({ id: user.id, email: user.email, name: user.name, role: "caregiver" }, async (request) => {
      const created = await request({
        method: "POST",
        path: "/api/instructional/candidates",
        body: {
          childId: child.id,
          outcome: "declined",
          candidate: {
            source: "instructional_ladder",
            actionId: "ladder-offer-hint",
            strategyId: "visual_prompt",
            payload: { step: "offer_hint" },
          },
        },
      });
      expect(created.status).toBe(201);
      const body = created.json as { applied: boolean; eligible: boolean };
      expect(body.applied).toBe(false);

      const listed = await request({ method: "GET", path: `/api/instructional/decisions?childId=${child.id}` });
      expect(listed.status).toBe(200);
      expect(Array.isArray(listed.json)).toBe(true);
      expect((listed.json as unknown[]).length).toBeGreaterThan(0);
    });
  });
});

describe("adaptive engine commit log", () => {
  it("persists instructional_decisions including rejects and keeps Talk in overload", async () => {
    const { child } = await seed();
    const { getAdaptiveReadModel } = await import("../adaptiveEngine");

    await applyAdaptiveEvent(storage, {
      eventId: "adaptive-overload-evt-99",
      childId: child.id,
      schemaVersion: ADAPTIVE_EVENT_SCHEMA_VERSION,
      origin: "ui",
      eventType: "SENSORY_OVERLOAD_DETECTED",
      payload: { channel: "sound", intensity: 0.95 },
    });

    const model = await getAdaptiveReadModel(storage, child.id);
    expect(model.uiContract.landscape).toBe("MINIMAL_OVERLOAD");
    expect(model.uiContract.communicationAlwaysAvailable).toBe(true);
    expect(model.uiContract.visibleModes).toContain("communicate");

    const decisions = await storage.listInstructionalDecisions(child.id);
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.some((row) => row.decision.applied === true)).toBe(true);
    expect(decisions.every((row) => typeof row.decision.reason === "string")).toBe(true);
  });
});

describe("play-comm review queue decide", () => {
  function fourResponses() {
    return ["break", "help", "quiet", "space"].map((id, i) => ({
      id,
      label: id,
      enabledModalities: ["typed" as const],
      partnerResponse: `Acknowledge ${id}`,
      priority: i === 0 ? ("primary" as const) : ("secondary" as const),
    }));
  }

  it("does not establish a plan when approving play_comm_pattern", async () => {
    const { user, child } = await seed();
    await storage.upsertFunctionalSupportPlan({
      id: "plan-pattern",
      childId: child.id,
      context: "transition",
      label: "Transition",
      selectedBy: "caregiver",
      reviewedBy: [],
      reviewedAt: new Date(),
      nextReviewAt: new Date(),
      approvedResponses: fourResponses(),
      preventionSupports: [],
      established: false,
    });
    const queued = await storage.insertInstructionalReviewQueueItem({
      childId: child.id,
      kind: "play_comm_pattern",
      payload: { source: "play_comm_triage", fingerprint: "transition::quiet" },
    });
    await withApp({ id: user.id, email: user.email, name: user.name, role: "caregiver" }, async (request) => {
      const decided = await request({
        method: "POST",
        path: `/api/instructional/review-queue/${queued.id}/decide`,
        body: { status: "approved" },
      });
      expect(decided.status).toBe(200);
    });
    const plan = await storage.getFunctionalSupportPlan("plan-pattern");
    expect(plan?.established).toBe(false);
  });

  it("establishes a plan when approving functional_support_plan with planId", async () => {
    const { user, child } = await seed();
    await storage.upsertFunctionalSupportPlan({
      id: "plan-approve",
      childId: child.id,
      context: "transition",
      label: "Transition",
      selectedBy: "caregiver",
      reviewedBy: [],
      reviewedAt: new Date(),
      nextReviewAt: new Date(),
      approvedResponses: fourResponses(),
      preventionSupports: [],
      established: false,
    });
    const queued = await storage.insertInstructionalReviewQueueItem({
      childId: child.id,
      kind: "functional_support_plan",
      payload: { planId: "plan-approve" },
    });
    await withApp({ id: user.id, email: user.email, name: user.name, role: "caregiver" }, async (request) => {
      const decided = await request({
        method: "POST",
        path: `/api/instructional/review-queue/${queued.id}/decide`,
        body: { status: "approved" },
      });
      expect(decided.status).toBe(200);
    });
    const plan = await storage.getFunctionalSupportPlan("plan-approve");
    expect(plan?.established).toBe(true);
  });
});
