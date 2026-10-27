/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildProfileRoutes } from "./registerChildProfileRoutes";

type JsonResponse = { status: number; json: Record<string, unknown> };

async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: "caregiver" | "therapist" },
  childMode: { active: boolean; childId: number | null },
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser; childMode: typeof childMode }).sessionUser =
      sessionUser;
    (req as express.Request & { childMode: typeof childMode }).childMode = childMode;
    next();
  });
  registerChildProfileRoutes(app);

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
            let json: Record<string, unknown> = {};
            if (text) {
              try {
                json = JSON.parse(text) as Record<string, unknown>;
              } catch {
                json = { raw: text.slice(0, 80) };
              }
            }
            resolve({ status: res.statusCode ?? 0, json });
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
  }
}

async function makeCaregiverWithChild() {
  const user = await storage.createUser({
    email: `cp-childmode-${Date.now()}-${Math.random()}@ex.com`,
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
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
  return { user, child };
}

describe("PUT /api/child-profile field restriction while childMode.active", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("only {childId, avatar} succeeds while in child mode", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, { active: true, childId: child.id }, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, avatar: "b.png" });
      expect(res.status).toBe(200);
      expect(res.json.avatar).toBe("b.png");
    });
  });

  it("any extra field is rejected (400) while in child mode, even alongside a valid avatar", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, { active: true, childId: child.id }, async (request) => {
      const res = await request("PUT", "/api/child-profile", {
        childId: child.id,
        avatar: "b.png",
        theme: "playful",
      });
      expect(res.status).toBe(400);

      const profile = await storage.getChildProfile(child.id);
      expect(profile?.theme).toBe("calm");
      expect(profile?.avatar).toBe("a.png");
    });
  });

  it("a field-only (no avatar) change, like theme, is rejected while in child mode", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, { active: true, childId: child.id }, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, theme: "playful" });
      expect(res.status).toBe(400);
    });
  });

  it("the full update schema still works normally outside of child mode", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, { active: false, childId: null }, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, theme: "playful" });
      expect(res.status).toBe(200);
      expect(res.json.theme).toBe("playful");
    });
  });
});

describe("PUT /api/child-profile can't set a voice enrollment id (VERIFY-2)", () => {
  beforeAll(() => {
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    resetStorageForTests();
  });

  it("drops a client-sent enrollmentId from the board and leaves the server-only store untouched", async () => {
    const { user, child } = await makeCaregiverWithChild();
    const planted = "../../../../tmp/evil";
    await withApp(user, { active: false, childId: null }, async (request) => {
      const res = await request("PUT", "/api/child-profile", {
        childId: child.id,
        communicationBoard: { icons: {}, voice: { enrollmentId: planted, enrollmentStatus: "uploaded" } },
      });
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.json)).not.toContain(planted);
    });

    const board = (await storage.getChildProfile(child.id))?.communicationBoard;
    expect(board?.voice).toEqual(expect.objectContaining({ enrollmentStatus: "uploaded" }));
    expect(board?.voice).not.toHaveProperty("enrollmentId");
    expect(await storage.getVoiceEnrollmentId(child.id)).toBeNull();
  });
});

// D-1: setup is a server record. Only the child's owner sets it, only by confirming; a client value is never accepted.
describe("PUT /api/child-profile setup record (D-1)", () => {
  const OFF = { active: false, childId: null };
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  it("a new child is not set up; the owner's acknowledgeSetup stamps it, and the response carries it", async () => {
    const { user, child } = await makeCaregiverWithChild();
    expect((await storage.getChildProfile(child.id))?.setupAcknowledgedAt ?? null).toBeNull();
    const before = Date.now();
    await withApp(user, OFF, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, acknowledgeSetup: true });
      expect(res.status).toBe(200);
      expect(typeof res.json.setupAcknowledgedAt).toBe("string");
    });
    const stamped = (await storage.getChildProfile(child.id))?.setupAcknowledgedAt;
    expect(stamped).toBeInstanceOf(Date);
    expect((stamped as Date).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("a client-sent setupAcknowledgedAt is ignored (the field is not accepted)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, OFF, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, name: "Renamed", setupAcknowledgedAt: "2020-01-01T00:00:00.000Z" });
      expect(res.status).toBe(200);
    });
    const after = await storage.getChildProfile(child.id);
    expect(after?.name).toBe("Renamed");
    expect(after?.setupAcknowledgedAt ?? null).toBeNull();
  });

  it("another family cannot set it on my child (403) and nothing is stamped", async () => {
    const { child } = await makeCaregiverWithChild();
    const other = await storage.createUser({ email: `cp-other-${Date.now()}@ex.com`, passwordHash: "h", name: "Other", role: "caregiver" });
    await withApp(other, OFF, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, acknowledgeSetup: true });
      expect(res.status).toBe(403);
    });
    expect((await storage.getChildProfile(child.id))?.setupAcknowledgedAt ?? null).toBeNull();
  });

  it("a locked tablet cannot acknowledge setup (child mode allows only the avatar)", async () => {
    const { user, child } = await makeCaregiverWithChild();
    await withApp(user, { active: true, childId: child.id }, async (request) => {
      const res = await request("PUT", "/api/child-profile", { childId: child.id, acknowledgeSetup: true });
      expect(res.status).toBe(400);
    });
    expect((await storage.getChildProfile(child.id))?.setupAcknowledgedAt ?? null).toBeNull();
  });
});
