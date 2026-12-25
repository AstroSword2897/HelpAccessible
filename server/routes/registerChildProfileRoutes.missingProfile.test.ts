/** @vitest-environment node */
/**
 * B-1 (seen live 2026-12-12): GET /api/child-profile with no child answered 404 correctly but was logged as
 * "Internal Server Error" with a stack. Real HTTP, real session, real route, real final error handler.
 */
import type express from "express";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { hashPassword } from "../auth";
import { createApiErrorHandler } from "../http/apiErrorHandler";
import { createLogger } from "../log";
import { resetStorageForTests, storage } from "../storage";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerChildProfileRoutes } from "./registerChildProfileRoutes";

let logLines: string[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  logLines = [];
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

function withProfileApp(run: Parameters<typeof withRealSessionApp>[1]) {
  const logger = createLogger(
    new Writable({
      write(chunk, _e, done) {
        logLines.push(String(chunk));
        done();
      },
    }),
  );
  return withRealSessionApp((app: express.Express) => {
    registerChildProfileRoutes(app);
    app.use(createApiErrorHandler(logger));
  }, run);
}

async function caregiver(name: string) {
  return storage.createUser({
    email: `${name}-${Math.random()}@example.test`,
    passwordHash: await hashPassword("Correct-Horse-1!"),
    name,
    role: "caregiver",
  });
}

async function childOf(userId: number, name: string) {
  return storage.createChildProfile({
    userId,
    name,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
    sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
  });
}

describe("GET /api/child-profile with no child (B-1)", () => {
  it("answers 404 'No child profile found' and logs it at info with its status, not as an internal error", async () => {
    const user = await caregiver("nochild");
    await withProfileApp(async ({ request, loginAs }) => {
      const res = await request("GET", "/api/child-profile", undefined, await loginAs(user));
      expect(res.status).toBe(404);
      expect(res.json).toEqual({ message: "No child profile found" });
    });

    expect(consoleError).not.toHaveBeenCalled();
    expect(logLines).toHaveLength(1);
    expect(JSON.parse(logLines[0])).toMatchObject({
      level: "info",
      event_type: "http_handled_error",
      method: "GET",
      path: "/api/child-profile",
      status_code: 404,
    });
    expect(logLines[0]).not.toContain("Internal Server Error");
    expect(logLines[0]).not.toContain("stack");
  });
});

describe("GET /api/child-profile, existing behaviour (unchanged)", () => {
  it("returns the caregiver's own child with 200 and logs nothing from the error handler", async () => {
    const user = await caregiver("parent");
    const child = await childOf(user.id, "Robin");
    await withProfileApp(async ({ request, loginAs }) => {
      const res = await request("GET", "/api/child-profile", undefined, await loginAs(user));
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ id: child.id, name: "Robin", userId: user.id });
    });
    expect(logLines).toHaveLength(0);
  });

  it("without a session it is 401 'Not signed in'", async () => {
    await withProfileApp(async ({ request }) => {
      const res = await request("GET", "/api/child-profile");
      expect(res.status).toBe(401);
      expect(res.json).toEqual({ message: "Not signed in" });
    });
  });

  it("another family's child is refused and none of that child's data comes back", async () => {
    const a = await caregiver("familya");
    const b = await caregiver("familyb");
    await childOf(a.id, "AChild");
    const bChild = await childOf(b.id, "BChildSecret");
    await withProfileApp(async ({ request, loginAs }) => {
      const res = await request("GET", `/api/child-profile?childId=${bChild.id}`, undefined, await loginAs(a));
      expect([403, 404]).toContain(res.status);
      expect(JSON.stringify(res.json)).not.toContain("BChildSecret");
    });
  });
});
