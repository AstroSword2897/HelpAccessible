/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerChildModeRoutes } from "./registerChildModeRoutes";
import { registerLearnAndPlayRoutes } from "./registerLearnAndPlayRoutes";
import { registerPlaytimeSettingsRoutes } from "./registerPlaytimeSettingsRoutes";
import { withRealSessionApp, type JsonResponse } from "./childModeTestHarness";

const CHILD_VIEW_KEYS = [
  "allowedDomainIds",
  "childId",
  "reducedMotion",
  "requiredSubdomainIds",
  "sensoryIntensity",
  "soundEnabled",
].sort();

async function makeCaregiver(tag: string) {
  return storage.createUser({
    email: `child-view-${tag}-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "h",
    name: "Caregiver",
    role: "caregiver",
  });
}

async function makeChild(userId: number) {
  return storage.createChildProfile({
    userId,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
}

function register(app: express.Express) {
  registerChildModeRoutes(app);
  registerPlaytimeSettingsRoutes(app);
}

describe("GET /api/playtime/settings/child-view (AU-PLAY-02 1a)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  it("is reachable in child mode and returns only the minimal tablet fields", async () => {
    const user = await makeCaregiver("min");
    const child = await makeChild(user.id);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("PATCH", "/api/playtime/settings", { childId: child.id, sessionDurationMinutes: 20 }, cookie);
      await request("POST", "/api/child-mode/enter", { childId: child.id }, cookie);

      const res = await request("GET", "/api/playtime/settings/child-view", undefined, cookie);
      expect(res.status).toBe(200);
      expect(Object.keys(res.json).sort()).toEqual(CHILD_VIEW_KEYS);
      expect(res.json.childId).toBe(child.id);
      // Caregiver-only fields never reach the tablet.
      expect(res.json).not.toHaveProperty("sessionDurationMinutes");
      expect(res.json).not.toHaveProperty("playtimeEnabled");
      expect(res.json).not.toHaveProperty("allowedCommunicationModalities");
      // Data minimisation (PO decision 2026-10-03): the tablet learns which worlds are playable
      // from world-state locationStates, never the caregiver's raw allowed list.
      expect(res.json).not.toHaveProperty("allowedWorldIds");
    });
  });

  it("in child mode refuses a sibling's childId and serves the pinned child when none is given", async () => {
    // VERIFY-1 (docs/backlog/VERIFY-1-child-mode-sibling-isolation.md): the child-mode gate now
    // refuses any request naming another child, instead of this route silently swapping it for
    // the pinned one. The tablet always uses the child it entered child mode with.
    const user = await makeCaregiver("pin");
    const pinned = await makeChild(user.id);
    const sibling = await makeChild(user.id);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(user);
      await request("PATCH", "/api/playtime/settings", { childId: sibling.id, soundEnabled: false }, cookie);
      await request("POST", "/api/child-mode/enter", { childId: pinned.id }, cookie);

      const sib = await request("GET", `/api/playtime/settings/child-view?childId=${sibling.id}`, undefined, cookie);
      expect(sib.status).toBe(403);
      expect(sib.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." } });

      const own = await request("GET", "/api/playtime/settings/child-view", undefined, cookie);
      expect(own.status).toBe(200);
      expect(own.json.childId).toBe(pinned.id);
      expect(own.json.soundEnabled).toBe(true);
    });
  });

  it("outside child mode returns 403 for another family's child", async () => {
    const owner = await makeCaregiver("owner");
    const other = await makeCaregiver("other");
    const child = await makeChild(owner.id);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(other);
      const res = await request("GET", `/api/playtime/settings/child-view?childId=${child.id}`, undefined, cookie);
      expect(res.status).toBe(403);
    });
  });

  it("returns 401 without a session", async () => {
    await withRealSessionApp(register, async ({ request }) => {
      const res = await request("GET", "/api/playtime/settings/child-view");
      expect(res.status).toBe(401);
    });
  });
});

/**
 * Defense in depth: if the allowlist were ever widened by mistake, the caregiver-write handlers
 * still refuse a child-mode session on their own. This app deliberately mounts NO childModeGate.
 */
async function withUngatedChildModeApp(
  sessionUser: { id: number; email: string; name: string; role: "caregiver" },
  childId: number,
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.sessionUser = sessionUser as typeof req.sessionUser;
    req.childMode = { active: true, childId };
    next();
  });
  registerLearnAndPlayRoutes(app);
  registerPlaytimeSettingsRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) }
            : {},
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({ status: res.statusCode ?? 0, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} });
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("caregiver-write handlers refuse child mode without relying on the gate", () => {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  beforeAll(() => {
    mswServer.close();
    process.env.ENABLE_LEARN_AND_PLAY = "1";
  });
  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  });
  beforeEach(() => resetStorageForTests());

  it("PUT /api/learn-and-play/theme-preference returns 403 CHILD_MODE_LOCKED and writes nothing", async () => {
    const user = await makeCaregiver("ungated-theme");
    const child = await makeChild(user.id);
    await withUngatedChildModeApp({ ...user, role: "caregiver" }, child.id, async (request) => {
      const res = await request("PUT", "/api/learn-and-play/theme-preference", {
        childId: child.id,
        override: "dino_dig",
        version: 0,
      });
      expect(res.status).toBe(403);
      expect(res.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
    });
    const pref = await storage.getLapThemePreference(child.id);
    expect(pref?.override ?? "auto").toBe("auto");
  });

  it("PATCH /api/playtime/settings returns 403 CHILD_MODE_LOCKED and writes nothing", async () => {
    const user = await makeCaregiver("ungated-settings");
    const child = await makeChild(user.id);
    await withUngatedChildModeApp({ ...user, role: "caregiver" }, child.id, async (request) => {
      const res = await request("PATCH", "/api/playtime/settings", { childId: child.id, soundEnabled: false });
      expect(res.status).toBe(403);
      expect(res.json).toEqual({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
    });
    expect(await storage.getPlaytimeSettings(child.id)).toBeFalsy();
  });
});
