/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import {
  registerLearnAndPlayRoutes,
  __resetLearnAndPlayMemoryForTests,
} from "./registerLearnAndPlayRoutes";
import { objectHasBannedPlayCommField } from "@shared/learn-and-play/play-comm";

type JsonResponse = { status: number; json: Record<string, unknown> };

async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: string } | null,
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
) {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;
  process.env.ENABLE_LEARN_AND_PLAY = "1";
  process.env.NODE_ENV = "test";

  const app = express();
  app.use(express.json());
  if (sessionUser) {
    app.use((req, _res, next) => {
      (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
      next();
    });
  }
  registerLearnAndPlayRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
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
          res.on("data", (c) => chunks.push(c));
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

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    process.env.NODE_ENV = prevNode;
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  }
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
  __resetLearnAndPlayMemoryForTests();
});

afterEach(() => {
  __resetLearnAndPlayMemoryForTests();
});

describe("POST /api/learn-and-play/functional-support-events", () => {
  it("returns 401 without auth", async () => {
    await withApp(null, async (request) => {
      const res = await request("POST", "/api/learn-and-play/functional-support-events", {
        eventType: "functional_support_requested",
        childId: "1",
        sessionId: "s",
        responseId: "quiet",
        modality: "direct_touch",
        initiatedBy: "child",
        timestamp: new Date().toISOString(),
      });
      expect(res.status).toBe(401);
    });
  });

  it("rejects banned scoring fields", async () => {
    const mem = storage as MemoryStorage;
    const caregiver = await mem.createUser({
      email: `c-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "Caregiver",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const child = await mem.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", "/api/learn-and-play/functional-support-events", {
        eventType: "functional_support_requested",
        childId: String(child.id),
        sessionId: "s",
        responseId: "quiet",
        modality: "direct_touch",
        initiatedBy: "child",
        timestamp: new Date().toISOString(),
        engagementScore: 9,
      });
      expect(res.status).toBe(400);
    });
  });

  it("accepts a valid event without writing behavior scoring fields", async () => {
    const mem = storage as MemoryStorage;
    const caregiver = await mem.createUser({
      email: `c-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "Caregiver",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const child = await mem.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    const body = {
      eventType: "functional_support_requested",
      childId: String(child.id),
      sessionId: "s",
      responseId: "quiet",
      modality: "direct_touch",
      initiatedBy: "child",
      timestamp: new Date().toISOString(),
    };
    expect(objectHasBannedPlayCommField(body)).toBeNull();

    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", "/api/learn-and-play/functional-support-events", body);
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ accepted: 1, eventType: "functional_support_requested" });
    });
  });
});
