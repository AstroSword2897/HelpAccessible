/** @vitest-environment node */
/**
 * F-04 regression: reserved blm-verify tags exclude an ABC event from crisis/adaptive delivery and
 * the ordinary feed. A caregiver must not be able to opt a real event out of crisis evaluation by
 * typing the tag; only the in-process verifier harness (req.blmVerificationContext) may keep it.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { clearIdempotencyMemory } from "../behaviorAuditService";
import { registerBehaviorRoutes } from "./registerBehaviorRoutes";

const runCrisisEvaluationForChildWithDelivery = vi.fn().mockResolvedValue(undefined);

vi.mock("../adaptiveEngine", () => ({
  applyAdaptiveEvent: vi.fn().mockResolvedValue(undefined),
  getAdaptiveReadModel: vi.fn(),
}));

vi.mock("../registerPhase4Routes", () => ({
  runCrisisEvaluationForChildWithDelivery: (...args: unknown[]) => runCrisisEvaluationForChildWithDelivery(...args),
}));

type SessionUser = { id: number; email: string; name: string; role?: "caregiver" | "therapist" };

async function withApp(
  sessionUser: SessionUser,
  opts: { verifierHarness: boolean },
  run: (post: (body: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>, base: string) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.sessionUser = sessionUser;
    if (opts.verifierHarness) req.blmVerificationContext = true;
    next();
  });
  registerBehaviorRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const post = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/api/behavior-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  try {
    await run(post, base);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function caregiverWithChild() {
  const user = await storage.createUser({
    email: `blmtag-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { user: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const }, child };
}

const abc = (childId: number, contextTags: string[]) => ({
  childId,
  antecedent: "Loud room",
  behavior: "Hit sibling",
  consequence: "Removed to quiet space",
  severity: "high",
  contextTags,
  occurredAt: new Date().toISOString(),
});

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  clearIdempotencyMemory();
  runCrisisEvaluationForChildWithDelivery.mockClear();
});

describe("POST /api/behavior-events — reserved blm-verify tags (F-04)", () => {
  it("strips reserved tags from real requests so the event still runs crisis evaluation and stays visible", async () => {
    const { user, child } = await caregiverWithChild();
    await withApp(user, { verifierHarness: false }, async (post, base) => {
      const res = await post(abc(child.id, ["  BLM-Verify ", "blm-verify:run-123", "transition"]));
      expect(res.status).toBe(201);
      expect(res.json.contextTags).toEqual(["transition"]);
      const list = await (await fetch(`${base}/api/behavior-events?childId=${child.id}`)).json();
      expect(list.map((e: { id: number }) => e.id)).toContain(res.json.id);
    });
    expect(runCrisisEvaluationForChildWithDelivery).toHaveBeenCalledWith(storage, child.id, "abc_ingest");
  });

  it("ignores attempts to claim verifier context via headers or body", async () => {
    const { user, child } = await caregiverWithChild();
    await withApp(user, { verifierHarness: false }, async (post) => {
      const viaHeader = await post(abc(child.id, ["blm-verify"]), { "x-blm-verification-context": "true" });
      expect(viaHeader.status).toBe(201);
      expect(viaHeader.json.contextTags).toEqual([]);
      const viaBody = await post({ ...abc(child.id, ["blm-verify"]), blmVerificationContext: true });
      if (viaBody.status === 201) expect(viaBody.json.contextTags).toEqual([]);
      else expect(viaBody.status).toBe(400);
    });
    expect(runCrisisEvaluationForChildWithDelivery).toHaveBeenCalled();
  });

  it("keeps reserved tags for the in-process verifier harness, which stays excluded from crisis delivery", async () => {
    const { user, child } = await caregiverWithChild();
    await withApp(user, { verifierHarness: true }, async (post) => {
      const res = await post(abc(child.id, ["blm-verify", "blm-verify:run-123"]));
      expect(res.status).toBe(201);
      expect(res.json.contextTags).toEqual(["blm-verify", "blm-verify:run-123"]);
    });
    expect(runCrisisEvaluationForChildWithDelivery).not.toHaveBeenCalled();
  });
});
