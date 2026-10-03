/** @vitest-environment node */
/**
 * End-to-end security boundary for /api/aac/*:
 *   client → monolith proxy → session → child AuthZ → child-mode pin → service token → aac-service.
 * Uses the real sessionMiddleware + childModeGate and a real in-process aac-service app.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { createApp as createAacApp } from "../../aac-service/src/app";
import { createMemoryStore, type TabletEventStore } from "../../aac-service/src/store";
import { storage, resetStorageForTests } from "../storage";
import type { MemoryStorage } from "../storage";
import { hashToken } from "../security/token";
import { createAacIngestRateLimit, resetRateLimitStateForTests } from "../security/rateLimit";
import { registerAacProxyRoutes } from "./registerAacProxyRoutes";
import { withRealSessionApp } from "./childModeTestHarness";
import { runCrisisEvaluationForChildWithDelivery } from "../registerPhase4Routes";

vi.mock("../registerPhase4Routes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../registerPhase4Routes")>()),
  runCrisisEvaluationForChildWithDelivery: vi.fn(async () => undefined),
}));

const TOKEN = "test-aac-service-token-0123456789abcdef";

let aacServer: Server;
let aacBase: string;
let aacStore: TabletEventStore;
let upstreamHits: { method: string; path: string; token?: string; userId?: string }[];

async function makeCaregiverWithChild(label: string) {
  const user = await storage.createUser({
    email: `aac-${label}-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: `Caregiver ${label}`,
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: `Kid ${label}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { user, child };
}

async function makeTherapistFor(caregiverId: number, childId: number) {
  const therapist = await storage.createUser({
    email: `aac-t-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Therapist",
    role: "therapist",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  await storage.createTherapistChildLink({ therapistId: therapist.id, childId, caregiverId, inviteId: 1 });
  return therapist;
}

function ingestBody(childId: number, n = 1, prefix = "evt") {
  return {
    childId,
    events: Array.from({ length: n }, (_, i) => ({
      clientEventId: `${prefix}-${i}`,
      eventType: "mode_switch",
      payload: { mode: "calm" },
      occurredAt: new Date().toISOString(),
    })),
  };
}

beforeAll(async () => {
  mswServer.close();
  const outer = express();
  outer.use((req, _res, next) => {
    upstreamHits.push({
      method: req.method,
      path: req.url,
      token: req.header("x-auxel-service-token"),
      userId: req.header("x-auxel-user-id"),
    });
    next();
  });
  outer.use((req, res, next) => createAacApp({ store: aacStore, serviceToken: TOKEN })(req, res, next));
  aacServer = await new Promise<Server>((resolve) => {
    const s = outer.listen(0, "127.0.0.1", () => resolve(s));
  });
  aacBase = `http://127.0.0.1:${(aacServer.address() as { port: number }).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => aacServer.close(() => resolve()));
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
  aacStore = createMemoryStore();
  upstreamHits = [];
  vi.stubEnv("AAC_VIA_SERVICE", "1");
  vi.stubEnv("AAC_SERVICE_URL", aacBase);
  vi.stubEnv("AAC_SERVICE_TOKEN", TOKEN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.mocked(runCrisisEvaluationForChildWithDelivery).mockClear();
});

const withProxy = (run: Parameters<typeof withRealSessionApp>[1], ingestMax = 10_000) =>
  withRealSessionApp((app) => registerAacProxyRoutes(app, { ingestLimiter: createAacIngestRateLimit(ingestMax) }), run);

describe("/api/aac proxy boundary", () => {
  it("rejects unauthenticated callers with 401 and never forwards", async () => {
    const { child } = await makeCaregiverWithChild("anon");
    await withProxy(async ({ request }) => {
      expect((await request("GET", `/api/aac/v1/boards?childId=${child.id}`)).status).toBe(401);
      expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id))).status).toBe(401);
    });
    expect(upstreamHits).toHaveLength(0);
  });

  it("forbids a caregiver from reading or writing another caregiver's child", async () => {
    const a = await makeCaregiverWithChild("a");
    const b = await makeCaregiverWithChild("b");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(a.user);
      expect((await request("GET", `/api/aac/v1/tablet-events?childId=${b.child.id}`, undefined, cookie)).status).toBe(403);
      expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(b.child.id), cookie)).status).toBe(403);
    });
    expect(upstreamHits).toHaveLength(0);
  });

  it("forwards an owner's request with the service token and user identity", async () => {
    const { user, child } = await makeCaregiverWithChild("owner");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const post = await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id, 2), cookie);
      expect(post.status).toBe(200);
      const list = await request("GET", `/api/aac/v1/tablet-events?childId=${child.id}`, undefined, cookie);
      expect(list.status).toBe(200);
    });
    expect(upstreamHits).toHaveLength(2);
    for (const hit of upstreamHits) {
      expect(hit.token).toBe(TOKEN);
      expect(hit.userId).toBe(String(user.id));
    }
    expect(await aacStore.list(child.id)).toHaveLength(2);
  });

  it("pins childId server-side: defaults to the session child and rejects smuggled query params", async () => {
    const { user, child } = await makeCaregiverWithChild("pin");
    const other = await makeCaregiverWithChild("pin-other");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      const { childId: _omit, ...noChild } = ingestBody(child.id);
      expect((await request("POST", "/api/aac/v1/tablet-events", noChild, cookie)).status).toBe(200);
      const smuggled = await request(
        "GET",
        `/api/aac/v1/tablet-events?childId=${child.id}&childId=${other.child.id}`,
        undefined,
        cookie,
      );
      expect(smuggled.status).toBe(400);
    });
    expect(await aacStore.list(child.id)).toHaveLength(1);
    expect(upstreamHits).toHaveLength(1);
  });

  it("lets a linked therapist read (audited) but not write", async () => {
    const { user, child } = await makeCaregiverWithChild("th");
    const therapist = await makeTherapistFor(user.id, child.id);
    const logSpy = vi.spyOn(storage, "logTherapistAccess");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(therapist);
      expect((await request("GET", `/api/aac/v1/boards?childId=${child.id}`, undefined, cookie)).status).toBe(200);
      expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id), cookie)).status).toBe(403);
    });
    expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ therapistId: therapist.id, childId: child.id }));
    expect(upstreamHits.map((h) => h.method)).toEqual(["GET"]);
  });

  it("pins a child-mode device to its locked child", async () => {
    const { user, child } = await makeCaregiverWithChild("cm");
    const sibling = await storage.createChildProfile({
      userId: user.id,
      name: "Sibling",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await storage.setChildModeLock(hashToken(cookie.split("=")[1]), { userId: user.id, childId: child.id });
      const own = await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id), cookie);
      expect(own.status).toBe(200);
      const other = await request("POST", "/api/aac/v1/tablet-events", ingestBody(sibling.id, 1, "sib"), cookie);
      expect(other.status).toBe(403);
      expect(other.json).toMatchObject({ error: { code: "CHILD_MODE_LOCKED" } });
    });
    expect(await aacStore.list(sibling.id)).toHaveLength(0);
  });

  it("rejects methods and paths outside the allowlist with 405", async () => {
    const { user } = await makeCaregiverWithChild("verb");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("DELETE", "/api/aac/v1/tablet-events", undefined, cookie)).status).toBe(405);
      expect((await request("POST", "/api/aac/v1/boards", {}, cookie)).status).toBe(405);
      expect((await request("GET", "/api/aac/v1/admin", undefined, cookie)).status).toBe(405);
    });
    expect(upstreamHits).toHaveLength(0);
  });

  it("rejects oversized batches and bad childIds before forwarding", async () => {
    const { user, child } = await makeCaregiverWithChild("big");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id, 26), cookie)).status).toBe(400);
      expect((await request("GET", "/api/aac/v1/boards?childId=abc", undefined, cookie)).status).toBe(400);
      const huge = ingestBody(child.id);
      (huge.events[0].payload as Record<string, unknown>).blob = "x".repeat(150 * 1024);
      expect((await request("POST", "/api/aac/v1/tablet-events", huge, cookie)).status).toBe(413);
    });
    expect(upstreamHits).toHaveLength(0);
  });

  it("rate-limits ingest per user with 429", async () => {
    const { user, child } = await makeCaregiverWithChild("rl");
    await withProxy(
      async ({ request, loginAs }) => {
        const cookie = await loginAs(user);
        expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id, 1, "a"), cookie)).status).toBe(200);
        expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id, 1, "b"), cookie)).status).toBe(200);
        expect((await request("POST", "/api/aac/v1/tablet-events", ingestBody(child.id, 1, "c"), cookie)).status).toBe(429);
      },
      2,
    );
  });
});

describe("/api/aac ingest keeps the monolith authoritative (crisis + behavior pipeline)", () => {
  const distressTap = (childId: number, id: string) => ({
    childId,
    events: [
      {
        clientEventId: id,
        eventType: "communication_tap",
        payload: { intent: "distress", text: "help" },
        occurredAt: new Date().toISOString(),
      },
    ],
  });

  it("writes proxied taps to the authoritative store and runs crisis evaluation", async () => {
    const { user, child } = await makeCaregiverWithChild("crisis");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/aac/v1/tablet-events", distressTap(child.id, "d-1"), cookie)).status).toBe(200);
    });
    const stored = await storage.listTabletEvents(child.id);
    expect(stored.map((e) => e.clientEventId)).toContain("d-1");
    expect(runCrisisEvaluationForChildWithDelivery).toHaveBeenCalledWith(storage, child.id, "tablet_ingest");
    expect(await aacStore.list(child.id)).toHaveLength(1);
  });

  it("treats a replayed batch as a no-op on both sides", async () => {
    const { user, child } = await makeCaregiverWithChild("replay");
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("POST", "/api/aac/v1/tablet-events", distressTap(child.id, "r-1"), cookie);
      expect((await request("POST", "/api/aac/v1/tablet-events", distressTap(child.id, "r-1"), cookie)).status).toBe(200);
    });
    expect((await storage.listTabletEvents(child.id)).filter((e) => e.clientEventId === "r-1")).toHaveLength(1);
    expect(await aacStore.list(child.id)).toHaveLength(1);
  });

  it("fails the request and does not forward when the authoritative write fails", async () => {
    const { user, child } = await makeCaregiverWithChild("fail");
    vi.spyOn(storage, "ingestTabletEvents").mockRejectedValueOnce(new Error("db down"));
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/aac/v1/tablet-events", distressTap(child.id, "f-1"), cookie)).status).toBe(500);
    });
    expect(upstreamHits).toHaveLength(0);
    expect(runCrisisEvaluationForChildWithDelivery).not.toHaveBeenCalled();
  });

  it("rejects payloads the monolith would reject, before anything is written", async () => {
    const { user, child } = await makeCaregiverWithChild("badtap");
    const bad = {
      childId: child.id,
      events: [{ clientEventId: "b-1", eventType: "communication_tap", payload: { boardId: "nope", tileId: "x" }, occurredAt: new Date().toISOString() }],
    };
    await withProxy(async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/aac/v1/tablet-events", bad, cookie)).status).toBe(400);
    });
    expect(await storage.listTabletEvents(child.id)).toHaveLength(0);
    expect(upstreamHits).toHaveLength(0);
  });
});

describe("aac-service direct access", () => {
  it("rejects /v1 calls without a valid service token but keeps health probes open", async () => {
    const noToken = await fetch(`${aacBase}/v1/boards?childId=1`);
    expect(noToken.status).toBe(401);
    const wrong = await fetch(`${aacBase}/v1/boards?childId=1`, { headers: { "X-Auxel-Service-Token": "nope" } });
    expect(wrong.status).toBe(401);
    expect((await fetch(`${aacBase}/health`)).status).toBe(200);
  });
});
