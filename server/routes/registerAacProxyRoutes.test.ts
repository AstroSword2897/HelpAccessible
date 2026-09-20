/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerAacProxyRoutes } from "./registerAacProxyRoutes";

type SessionUser = { id: number; email: string; name: string; role?: "caregiver" | "therapist" };

type JsonResponse = { status: number; json: Record<string, unknown> };

async function listen(app: express.Express): Promise<{ server: Server; port: number }> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  return { server, port };
}

function request(port: number, opts: { method: string; path: string; body?: unknown; headers?: Record<string, string> }): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const payload = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: opts.path,
        method: opts.method,
        headers: {
          ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: Record<string, unknown> = {};
          try {
            json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
          } catch {
            json = { raw: text };
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function withProxyApp(
  sessionUser: SessionUser | null,
  run: (requestFn: (opts: { method: string; path: string; body?: unknown; headers?: Record<string, string> }) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (sessionUser) {
      (req as express.Request & { sessionUser: SessionUser; defaultChildId?: number | null }).sessionUser = sessionUser;
    }
    next();
  });
  registerAacProxyRoutes(app);
  const { server, port } = await listen(app);
  try {
    await run((opts) => request(port, opts));
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `c-${Date.now()}@example.com`,
    passwordHash: "x",
    name: "C",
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
  return { caregiver, child };
}

async function seedLinkedTherapist(caregiverId: number, childId: number) {
  const mem = storage as MemoryStorage;
  const therapist = await mem.createUser({
    email: `t-${Date.now()}@example.com`,
    passwordHash: "x",
    name: "T",
    role: "therapist",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  await mem.createTherapistChildLink({
    therapistId: therapist.id,
    childId,
    caregiverId,
    inviteId: 1,
  });
  return therapist;
}

const prevAacFlag = process.env.AAC_VIA_SERVICE;
const prevAacUrl = process.env.AAC_SERVICE_URL;

beforeAll(() => {
  mswServer.close();
});
afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
  if (prevAacFlag === undefined) delete process.env.AAC_VIA_SERVICE;
  else process.env.AAC_VIA_SERVICE = prevAacFlag;
  if (prevAacUrl === undefined) delete process.env.AAC_SERVICE_URL;
  else process.env.AAC_SERVICE_URL = prevAacUrl;
});
beforeEach(() => {
  resetStorageForTests();
});
afterEach(() => {
  delete process.env.AAC_VIA_SERVICE;
  delete process.env.AAC_SERVICE_URL;
});

describe("registerAacProxyRoutes AuthZ", () => {
  it("returns 401 when unauthenticated even if the sidecar flag is off", async () => {
    await withProxyApp(null, async (requestFn) => {
      const res = await requestFn({
        method: "POST",
        path: "/api/aac/v1/tablet-events",
        body: { childId: 99, events: [{ clientEventId: "e1", eventType: "tap", payload: {}, occurredAt: new Date().toISOString() }] },
      });
      expect(res.status).toBe(401);
      expect(res.json.message).toBe("Not signed in");
    });
  });

  it("returns 401 on boards GET without a session when the sidecar is enabled", async () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:9";
    await withProxyApp(null, async (requestFn) => {
      const res = await requestFn({ method: "GET", path: "/api/aac/v1/boards?childId=99" });
      expect(res.status).toBe(401);
    });
  });

  it("returns 403 when a linked therapist POSTs tablet events (write)", async () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:9";
    const { caregiver, child } = await seedCaregiverChild();
    const therapist = await seedLinkedTherapist(caregiver.id, child.id);

    await withProxyApp(
      { id: therapist.id, email: therapist.email, name: therapist.name, role: "therapist" },
      async (requestFn) => {
        const res = await requestFn({
          method: "POST",
          path: "/api/aac/v1/tablet-events",
          body: {
            childId: child.id,
            events: [{ clientEventId: "e1", eventType: "tap", payload: {}, occurredAt: new Date().toISOString() }],
          },
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("returns 403 when a caregiver posts a childId they do not own", async () => {
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = "http://127.0.0.1:9";
    const { caregiver } = await seedCaregiverChild();
    const other = await seedCaregiverChild();

    await withProxyApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (requestFn) => {
        const res = await requestFn({
          method: "POST",
          path: "/api/aac/v1/tablet-events",
          body: {
            childId: other.child.id,
            events: [{ clientEventId: "e1", eventType: "tap", payload: {}, occurredAt: new Date().toISOString() }],
          },
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("forwards GET boards for the authorized child and binds query childId", async () => {
    const upstreamApp = express();
    upstreamApp.get("/v1/boards", (req, res) => {
      res.json({ childId: Number(req.query.childId), ok: true });
    });
    const { server: upstream, port: upstreamPort } = await listen(upstreamApp);
    process.env.AAC_VIA_SERVICE = "1";
    process.env.AAC_SERVICE_URL = `http://127.0.0.1:${upstreamPort}`;

    try {
      const { caregiver, child } = await seedCaregiverChild();
      await withProxyApp(
        { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
        async (requestFn) => {
          const res = await requestFn({ method: "GET", path: `/api/aac/v1/boards?childId=${child.id}` });
          expect(res.status).toBe(200);
          expect(res.json.childId).toBe(child.id);
          expect(res.json.ok).toBe(true);
        },
      );
    } finally {
      await new Promise<void>((resolve, reject) => upstream.close((e) => (e ? reject(e) : resolve())));
    }
  });
});
