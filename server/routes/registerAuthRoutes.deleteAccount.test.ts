/** @vitest-environment node */
/**
 * S3-3: DELETE /api/auth/account. Needs a session and the password again; never in child mode;
 * deletes the account and clears the session cookie; refuses while aac-service holds data.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { hashPassword } from "../auth";
import { matchesAllowedRoute } from "../security/childModeGate";
import { logger } from "../log";
import { registerAuthRoutes } from "./registerAuthRoutes";

/** The real voice proxy, except that one test makes reading a voice sample fail. */
const voiceProxy = vi.hoisted(() => ({ failSampleRead: false }));
vi.mock("../voiceTtsProxy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../voiceTtsProxy")>();
  return {
    ...actual,
    voiceEmbeddingItemsForChild: async (childId: number) => {
      if (voiceProxy.failSampleRead) throw new Error("object store timeout");
      return actual.voiceEmbeddingItemsForChild(childId);
    },
  };
});

type SessionUser = { id: number; email: string; name: string; role?: string };
type Reply = { status: number; body: Record<string, unknown>; setCookie: string[] };

async function call(
  sessionUser: SessionUser | null,
  body: unknown,
  childMode: { active: boolean; childId: number | null } = { active: false, childId: null },
): Promise<Reply> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (sessionUser) (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    (req as express.Request & { childMode: typeof childMode }).childMode = childMode;
    next();
  });
  registerAuthRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const payload = JSON.stringify(body ?? {});
  try {
    return await new Promise<Reply>((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path: "/api/auth/account",
          method: "DELETE",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
        },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
              setCookie: ([] as string[]).concat(res.headers["set-cookie"] ?? []),
            }),
          );
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

async function caregiverWithChild(password = "correct horse battery staple") {
  const user = await storage.createUser({
    email: `del-${Math.random()}@example.com`,
    passwordHash: await hashPassword(password),
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({ userId: user.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  return { user: { id: user.id, email: user.email, name: user.name }, childId: child.id, password };
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());
afterEach(() => {
  vi.unstubAllEnvs();
  voiceProxy.failSampleRead = false;
});

describe("DELETE /api/auth/account (S3-3)", () => {
  it("deletes the account and its children with the right password, and clears the session cookie", async () => {
    const { user, childId, password } = await caregiverWithChild();

    const reply = await call(user, { password });

    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ ok: true });
    expect(reply.setCookie.join(";")).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/);
    expect(await storage.getUserById(user.id)).toBeUndefined();
    expect(await storage.getChildProfile(childId)).toBeUndefined();
  });

  it("logs one account_deleted line with the user id and the pending-object count, and nothing that names the family", async () => {
    const { user, childId, password } = await caregiverWithChild();
    const info = vi.spyOn(logger, "info");

    await call(user, { password });

    const lines = info.mock.calls.map((c) => c[0] as Record<string, unknown>).filter((o) => o?.event_type === "account_deleted");
    expect(lines).toEqual([{ event_type: "account_deleted", user_id: user.id, objects_pending: 0, voice_pending: 0 }]);
    expect(JSON.stringify(info.mock.calls)).not.toContain(user.email);
    expect(JSON.stringify(info.mock.calls)).not.toContain(`"childId":${childId}`);
    info.mockRestore();
  });

  it("logs nothing as deleted when the password is wrong", async () => {
    const { user } = await caregiverWithChild();
    const info = vi.spyOn(logger, "info");

    await call(user, { password: "not the password" });

    expect(info.mock.calls.some((c) => (c[0] as Record<string, unknown>)?.event_type === "account_deleted")).toBe(false);
    info.mockRestore();
  });

  it("refuses a wrong password and changes nothing", async () => {
    const { user, childId } = await caregiverWithChild();

    const reply = await call(user, { password: "not the password" });

    expect(reply.status).toBe(400);
    expect(reply.body.message).toBe("Password is incorrect.");
    expect(await storage.getUserById(user.id)).toBeDefined();
    expect(await storage.getChildProfile(childId)).toBeDefined();
  });

  it("refuses without a password", async () => {
    const { user } = await caregiverWithChild();

    expect((await call(user, {})).status).toBe(400);
    expect(await storage.getUserById(user.id)).toBeDefined();
  });

  it("refuses without a session", async () => {
    expect((await call(null, { password: "x" })).status).toBe(401);
  });

  it("is never available in child mode: off the gate's allowlist, and refused by the handler too", async () => {
    const { user, childId, password } = await caregiverWithChild();

    expect(matchesAllowedRoute("DELETE", "/api/auth/account")).toBe(false);
    const reply = await call(user, { password }, { active: true, childId });

    expect(reply.status).toBe(403);
    expect(await storage.getUserById(user.id)).toBeDefined();
  });

  it("deletes a therapist's own account and leaves the family's child alone", async () => {
    const family = await caregiverWithChild();
    const password = "therapist password 123";
    const therapist = await storage.createUser({
      email: `t-${Math.random()}@example.com`,
      passwordHash: await hashPassword(password),
      name: "T",
      role: "therapist",
    });
    const invite = await storage.createTherapistInvite({
      caregiverId: family.user.id,
      childId: family.childId,
      inviteeEmail: therapist.email,
      tokenHash: `hash-${Math.random()}`,
      expiresAt: new Date(Date.now() + 86_400_000),
    } as never);
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: family.childId,
      caregiverId: family.user.id,
      inviteId: invite.id,
    } as never);

    const reply = await call({ id: therapist.id, email: therapist.email, name: therapist.name, role: "therapist" }, { password });

    expect(reply.status).toBe(200);
    expect(await storage.getUserById(therapist.id)).toBeUndefined();
    expect(await storage.getChildProfile(family.childId)).toBeDefined();
    expect(await storage.listTherapistChildLinksForTherapist(therapist.id)).toEqual([]);
  });

  it("answers 503 with a retry message, changing nothing, when a voice sample cannot be read (PR #246 review)", async () => {
    voiceProxy.failSampleRead = true;
    const { user, password } = await caregiverWithChild();

    const reply = await call(user, { password });

    expect(reply.status).toBe(503);
    expect(reply.body).toMatchObject({ error: { code: "ACCOUNT_DELETION_RETRY" } });
    expect(String((reply.body as { error: { message: string } }).error.message)).toMatch(/nothing was deleted/i);
    expect(await storage.getUserById(user.id)).toBeDefined();
  });

  it("refuses with 501, changing nothing, while aac-service also stores tablet events", async () => {
    vi.stubEnv("AAC_VIA_SERVICE", "1");
    const { user, password } = await caregiverWithChild();

    const reply = await call(user, { password });

    expect(reply.status).toBe(501);
    expect(reply.body).toMatchObject({ error: { code: "ACCOUNT_DELETION_UNAVAILABLE" } });
    expect(await storage.getUserById(user.id)).toBeDefined();
  });
});
