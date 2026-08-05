/** @vitest-environment node */
/**
 * Learn & Play API route tests — in-process Express on private loopback (http://127.0.0.1).
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import {
  registerLearnAndPlayRoutes,
  __resetLearnAndPlayMemoryForTests,
} from "./registerLearnAndPlayRoutes";

type JsonRequest = {
  method: string;
  path: string;
  body?: unknown;
};

type JsonResponse = {
  status: number;
  json: Record<string, unknown> | unknown[];
};

type SessionUser = { id: number; email: string; name: string; role?: string };

async function withLapApp(
  sessionUser: SessionUser | null,
  run: (request: (req: JsonRequest) => Promise<JsonResponse>) => Promise<void>,
  opts?: { defaultChildId?: number },
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (sessionUser) {
      (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    }
    if (opts?.defaultChildId != null) {
      (req as express.Request & { defaultChildId?: number }).defaultChildId = opts.defaultChildId;
    }
    next();
  });
  registerLearnAndPlayRoutes(app);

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
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `lap-caregiver-${Date.now()}-${Math.random()}@example.com`,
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
  return { caregiver, child };
}

function sampleTrial(childId: number, trialId = `trial-${crypto.randomUUID()}`) {
  return {
    trialId,
    childId,
    domainId: "communication",
    subdomainId: "comm_request",
    plannedLevel: 2,
    selectedOptionId: "opt-a",
    correct: true,
    startedAtMs: Date.now() - 500,
    firstResponseLatencyMs: 200,
    endedAtMs: Date.now(),
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "default",
  };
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
  __resetLearnAndPlayMemoryForTests();
});

describe("GET /api/learn-and-play/config", () => {
  it("returns 401 when unauthenticated", async () => {
    await withLapApp(null, async (request) => {
      const res = await request({ method: "GET", path: "/api/learn-and-play/config" });
      expect(res.status).toBe(401);
    });
  });

  it("returns 200 with storageBackend for caregiver", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({ method: "GET", path: "/api/learn-and-play/config" });
        expect(res.status).toBe(200);
        const body = res.json as Record<string, unknown>;
        expect(body.storageBackend).toBe("memory");
        expect(body.economy).toBeTruthy();
        expect(body.scoring).toBeTruthy();
      },
      { defaultChildId: child.id },
    );
  });
});

describe("GET /api/learn-and-play/projection", () => {
  it("returns 401 when unauthenticated", async () => {
    await withLapApp(null, async (request) => {
      const res = await request({ method: "GET", path: "/api/learn-and-play/projection?childId=1" });
      expect(res.status).toBe(401);
    });
  });

  it("returns 200 for owned child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "GET",
          path: `/api/learn-and-play/projection?childId=${child.id}`,
        });
        expect(res.status).toBe(200);
        const body = res.json as Record<string, unknown>;
        expect(body.childId).toBe(child.id);
        expect(Array.isArray(body.projections)).toBe(true);
        expect(body.storageBackend).toBe("memory");
      },
    );
  });

  it("returns 403 for foreign child", async () => {
    const owned = await seedCaregiverChild();
    const foreign = await seedCaregiverChild();
    await withLapApp(
      {
        id: owned.caregiver.id,
        email: owned.caregiver.email,
        name: owned.caregiver.name,
        role: "caregiver",
      },
      async (request) => {
        const res = await request({
          method: "GET",
          path: `/api/learn-and-play/projection?childId=${foreign.child.id}`,
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("returns 400 for bad childId", async () => {
    const { caregiver } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "GET",
          path: "/api/learn-and-play/projection?childId=not-a-number",
        });
        expect(res.status).toBe(400);
      },
    );
  });
});

describe("POST /api/learn-and-play/trials", () => {
  it("returns 401 when unauthenticated", async () => {
    await withLapApp(null, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/learn-and-play/trials",
        body: sampleTrial(1),
      });
      expect(res.status).toBe(401);
    });
  });

  it("accepts owned trial and idempotent replay", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const trial = sampleTrial(child.id);
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const first = await request({
          method: "POST",
          path: "/api/learn-and-play/trials",
          body: trial,
        });
        expect(first.status).toBe(201);
        expect((first.json as Record<string, unknown>).accepted).toBe(1);
        expect((first.json as Record<string, unknown>).deduped).toBe(0);

        const replay = await request({
          method: "POST",
          path: "/api/learn-and-play/trials",
          body: trial,
        });
        expect(replay.status).toBe(200);
        expect((replay.json as Record<string, unknown>).accepted).toBe(0);
        expect((replay.json as Record<string, unknown>).deduped).toBe(1);
      },
    );
  });

  it("returns 403 for foreign child trial", async () => {
    const owned = await seedCaregiverChild();
    const foreign = await seedCaregiverChild();
    await withLapApp(
      {
        id: owned.caregiver.id,
        email: owned.caregiver.email,
        name: owned.caregiver.name,
        role: "caregiver",
      },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/learn-and-play/trials",
          body: sampleTrial(foreign.child.id),
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("returns 400 for invalid Zod body", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/learn-and-play/trials",
          body: { ...sampleTrial(child.id), domainId: "not-a-domain" },
        });
        expect(res.status).toBe(400);
      },
    );
  });
});

describe("GET /api/learn-and-play/telemetry", () => {
  it("returns 401 when unauthenticated", async () => {
    await withLapApp(null, async (request) => {
      const res = await request({ method: "GET", path: "/api/learn-and-play/telemetry?childId=1" });
      expect(res.status).toBe(401);
    });
  });

  it("returns 403 for learner-like role", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "learner" },
      async (request) => {
        const res = await request({
          method: "GET",
          path: `/api/learn-and-play/telemetry?childId=${child.id}`,
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("returns 200 for caregiver on owned child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "GET",
          path: `/api/learn-and-play/telemetry?childId=${child.id}`,
        });
        expect(res.status).toBe(200);
        const body = res.json as Record<string, unknown>;
        expect(body.childId).toBe(child.id);
        expect((body.indices as Record<string, unknown>)?.sdi).toBeTruthy();
      },
    );
  });

  it("returns 200 for therapist role on owned child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "therapist" },
      async (request) => {
        const res = await request({
          method: "GET",
          path: `/api/learn-and-play/telemetry?childId=${child.id}`,
        });
        expect(res.status).toBe(200);
      },
    );
  });
});

describe("POST /api/learn-and-play/mismatch-override", () => {
  it("returns 401 when unauthenticated", async () => {
    await withLapApp(null, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/learn-and-play/mismatch-override",
        body: {
          childId: 1,
          planned: 4,
          independent: 1,
          reason: "Clinician override for assessment mismatch",
        },
      });
      expect(res.status).toBe(401);
    });
  });

  it("returns 403 for foreign child", async () => {
    const owned = await seedCaregiverChild();
    const foreign = await seedCaregiverChild();
    await withLapApp(
      {
        id: owned.caregiver.id,
        email: owned.caregiver.email,
        name: owned.caregiver.name,
        role: "caregiver",
      },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/learn-and-play/mismatch-override",
          body: {
            childId: foreign.child.id,
            planned: 4,
            independent: 1,
            reason: "Clinician override for assessment mismatch",
          },
        });
        expect(res.status).toBe(403);
      },
    );
  });

  it("returns 201 with audit id for owned child", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/learn-and-play/mismatch-override",
          body: {
            childId: child.id,
            planned: 4,
            independent: 1,
            reason: "Clinician override for assessment mismatch",
            criterionIds: ["c1"],
          },
        });
        expect(res.status).toBe(201);
        const body = res.json as Record<string, unknown>;
        expect(body.ok).toBe(true);
        expect(typeof body.id).toBe("string");
        expect(body.storageBackend).toBe("memory");
      },
    );
  });

  it("rejects short reason", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withLapApp(
      { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/learn-and-play/mismatch-override",
          body: {
            childId: child.id,
            planned: 4,
            independent: 1,
            reason: "short",
          },
        });
        expect(res.status).toBe(400);
      },
    );
  });
});
