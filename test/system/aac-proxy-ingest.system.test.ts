/** @vitest-environment node */
/**
 * Gate V: /api/aac proxy against Postgres (DatabaseStorage) + the real session store
 * (Redis when REDIS_URL is set) + a real in-process aac-service holding a service token.
 * Proves proxied taps land in the authoritative public.tablet_events and reach crisis
 * evaluation, and that session/child AuthZ holds on the durable path.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { createApp as createAacApp } from "../../aac-service/src/app";
import { createMemoryStore } from "../../aac-service/src/store";
import { registerAacProxyRoutes } from "../../server/routes/registerAacProxyRoutes";
import { withRealSessionApp } from "../../server/routes/childModeTestHarness";
import { createAacIngestRateLimit } from "../../server/security/rateLimit";
import { runCrisisEvaluationForChildWithDelivery } from "../../server/registerPhase4Routes";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

vi.mock("../../server/registerPhase4Routes", () => ({
  runCrisisEvaluationForChildWithDelivery: vi.fn().mockResolvedValue(undefined),
}));

const TOKEN = "system-test-aac-service-token-0123456789";

describeSystem("/api/aac proxy ingest (Postgres + real session store)", () => {
  let aacServer: Server;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
    aacServer = await new Promise<Server>((resolve) => {
      const s = createAacApp({ store: createMemoryStore(), serviceToken: TOKEN }).listen(0, "127.0.0.1", () => resolve(s));
    });
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = `http://127.0.0.1:${(aacServer.address() as { port: number }).port}`;
    process.env.AAC_SERVICE_TOKEN = TOKEN;
  });

  afterAll(async () => {
    delete process.env.AAC_VIA_SERVICE;
    delete process.env.AAC_SERVICE_URL;
    delete process.env.AAC_SERVICE_TOKEN;
    await new Promise<void>((resolve) => aacServer.close(() => resolve()));
    resetStorageForTests();
  });

  async function caregiverWithChild(label: string) {
    const stamp = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user = await storage.createUser({
      email: `aac-sys-${stamp}@example.com`,
      passwordHash: "hash",
      name: "AAC System Caregiver",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: `aac-sys-child-${stamp}`,
      avatar: "child.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    return { user, child, stamp };
  }

  const register = (app: express.Express) =>
    registerAacProxyRoutes(app, { ingestLimiter: createAacIngestRateLimit(10_000) });

  it("persists proxied taps in public.tablet_events, runs crisis evaluation, and dedupes replays", async () => {
    const { user, child, stamp } = await caregiverWithChild("ingest");
    const batch = {
      childId: child.id,
      events: [
        {
          clientEventId: `sys-distress-${stamp}`,
          eventType: "communication_tap",
          payload: { intent: "distress", text: "help" },
          occurredAt: new Date().toISOString(),
        },
      ],
    };
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      expect((await request("POST", "/api/aac/v1/tablet-events", batch, cookie)).status).toBe(200);
      expect((await request("POST", "/api/aac/v1/tablet-events", batch, cookie)).status).toBe(200);
    });
    const stored = (await storage.listTabletEvents(child.id)).filter((e) => e.clientEventId === `sys-distress-${stamp}`);
    expect(stored).toHaveLength(1);
    expect(runCrisisEvaluationForChildWithDelivery).toHaveBeenCalledWith(storage, child.id, "tablet_ingest");
  });

  it("denies unauthenticated and cross-family access on the durable path", async () => {
    const a = await caregiverWithChild("a");
    const b = await caregiverWithChild("b");
    const batch = (id: string) => ({
      childId: b.child.id,
      events: [{ clientEventId: id, eventType: "mode_switch", payload: { mode: "calm" }, occurredAt: new Date().toISOString() }],
    });
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      expect((await request("POST", "/api/aac/v1/tablet-events", batch(`anon-${b.stamp}`))).status).toBe(401);
      const cookie = await loginAs(a.user);
      expect((await request("POST", "/api/aac/v1/tablet-events", batch(`xfam-${b.stamp}`), cookie)).status).toBe(403);
      expect((await request("GET", `/api/aac/v1/tablet-events?childId=${b.child.id}`, undefined, cookie)).status).toBe(403);
    });
    expect(await storage.listTabletEvents(b.child.id)).toHaveLength(0);
  });
});
