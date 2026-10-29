/** @vitest-environment node */
/**
 * READY-1 §4.1: the tablet sends a burst of Talk successes as one COMMUNICATION_SUCCEEDED with a count. The route
 * accepts it, writes one transition, and the state equals the same number of single successes.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerAdaptiveRoutes } from "./registerAdaptiveRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

async function withApp(userId: number, run: (post: (body: unknown) => Promise<{ status: number; json: any }>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { sessionUser: { id: userId, email: "g@example.test", name: "G", role: "caregiver" } });
    next();
  });
  registerAdaptiveRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const post = (body: unknown) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(
        { hostname: "127.0.0.1", port, path: "/api/adaptive/event", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} }));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  try {
    await run(post);
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

async function family() {
  const user = await storage.createUser({ email: `g-${Math.random()}@example.test`, passwordHash: "h", name: "G", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: "Kid", avatar: "a.png", complexityLevel: 1, interfaceType: "hybrid" } as never);
  return { userId: user.id, childId: child.id };
}

const success = (childId: number, count?: number) => ({
  eventId: crypto.randomUUID(),
  childId,
  schemaVersion: 1,
  origin: "ui",
  eventType: "COMMUNICATION_SUCCEEDED",
  payload: { modality: "aac", ...(count ? { count } : {}) },
});

describe("POST /api/adaptive/event with a grouped success (READY-1 §4.1)", () => {
  it("one event of 5 gives the state of 5 single events, in one transition", async () => {
    const grouped = await family();
    const singles = await family();
    let groupedState: unknown;
    let singlesState: unknown;
    await withApp(grouped.userId, async (post) => {
      const res = await post(success(grouped.childId, 5));
      expect(res.status).toBe(201);
      groupedState = res.json.snapshot.state;
    });
    await withApp(singles.userId, async (post) => {
      for (let i = 0; i < 5; i++) singlesState = (await post(success(singles.childId))).json.snapshot.state;
    });
    expect(groupedState).toEqual(singlesState);
    expect(await storage.listAdaptiveAuditEvents(grouped.childId)).toHaveLength(1);
    expect(await storage.listAdaptiveAuditEvents(singles.childId)).toHaveLength(5);
  });

  it("refuses a count above 50", async () => {
    const { userId, childId } = await family();
    await withApp(userId, async (post) => {
      expect((await post(success(childId, 51))).status).toBe(400);
    });
  });
});
