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
