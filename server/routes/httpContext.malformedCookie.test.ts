/** @vitest-environment node */
/**
 * B-1 (reproduced live 2026-12-12): one cookie with a broken percent-escape returned 500 on every request, and the
 * stack was printed raw. Real HTTP, real session middleware, real auth routes, real final error handler.
 */
import type express from "express";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { hashPassword } from "../auth";
import type { VerifySessionResult } from "../authServiceClient";
import { createApiErrorHandler } from "../http/apiErrorHandler";
import { createLogger } from "../log";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { resetStorageForTests, storage } from "../storage";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

const BROKEN = "%E0%A4%A";

const mockVerifySession = vi.hoisted(() => vi.fn<(args: { cookieToken: string }) => Promise<VerifySessionResult>>());
vi.mock("../authServiceClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../authServiceClient")>();
  return { ...actual, verifySession: (args: { cookieToken: string }) => mockVerifySession(args) };
});

const originalEnv = { ...process.env };
let logLines: string[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
  logLines = [];
  consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  process.env = { ...originalEnv };
  mockVerifySession.mockReset();
  vi.restoreAllMocks();
});

function withAuthApp(run: Parameters<typeof withRealSessionApp>[1]) {
  const logger = createLogger(
    new Writable({
      write(chunk, _e, done) {
        logLines.push(String(chunk));
        done();
      },
    }),
  );
  return withRealSessionApp((app: express.Express) => {
    registerAuthRoutes(app);
    app.use(createApiErrorHandler(logger));
  }, run);
}

async function caregiver() {
  return storage.createUser({
    email: `b1-${Math.random()}@example.test`,
    passwordHash: await hashPassword("Correct-Horse-1!"),
    name: "Parent",
    role: "caregiver",
  });
}

function clearsSessionCookie(setCookie: string[] | undefined): boolean {
  return (setCookie ?? []).some((c) => c.startsWith("auxel_session=;") && /Expires=Thu, 01 Jan 1970/.test(c) && /Path=\//.test(c));
}

describe("a broken session cookie (B-1)", () => {
  it("answers 400 'Malformed cookie', clears the cookie, echoes nothing and prints nothing raw", async () => {
    await withAuthApp(async ({ request }) => {
      const res = await request("GET", "/api/auth/me", undefined, `auxel_session=${BROKEN}`);
      expect(res.status).toBe(400);
      expect(res.json).toEqual({ message: "Malformed cookie" });
      expect(JSON.stringify(res.json)).not.toContain(BROKEN);
      expect(clearsSessionCookie(res.setCookie)).toBe(true);
    });
    expect(consoleError).not.toHaveBeenCalled();
    expect(logLines).toHaveLength(1);
    expect(JSON.parse(logLines[0])).toMatchObject({
      level: "info",
      event_type: "http_handled_error",
      path: "/api/auth/me",
      status_code: 400,
      error_type: "MalformedCookieError",
    });
    expect(logLines[0]).not.toContain(BROKEN);
    expect(logLines[0]).not.toContain("stack");
  });

  it("also refuses sign-out with 400 but clears the cookie, so the next request is simply signed out", async () => {
    await withAuthApp(async ({ request }) => {
      const out = await request("POST", "/api/auth/logout", undefined, `auxel_session=${BROKEN}`);
      expect(out.status).toBe(400);
      expect(clearsSessionCookie(out.setCookie)).toBe(true);
      const next = await request("GET", "/api/auth/me");
      expect(next.status).toBe(401);
      expect(next.json).toEqual({ message: "Not signed in" });
    });
  });

  it("does not stop a real session working afterwards", async () => {
    const user = await caregiver();
    await withAuthApp(async ({ request, loginAs }) => {
      expect((await request("GET", "/api/auth/me", undefined, `auxel_session=${BROKEN}`)).status).toBe(400);
      const good = await loginAs(user);
      const me = await request("GET", "/api/auth/me", undefined, good);
      expect(me.status).toBe(200);
      expect((me.json.user as { id: number }).id).toBe(user.id);
    });
  });

  it("is refused before auth-service is called when AUTH_VERIFY_VIA_SERVICE is on", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "1";
    await withAuthApp(async ({ request }) => {
      const res = await request("GET", "/api/auth/me", undefined, `auxel_session=${BROKEN}`);
      expect(res.status).toBe(400);
      expect(clearsSessionCookie(res.setCookie)).toBe(true);
    });
    expect(mockVerifySession).not.toHaveBeenCalled();
  });
});

describe("other cookies (B-1)", () => {
  it("a broken unrelated cookie is ignored: a good session next to it is still signed in", async () => {
    const user = await caregiver();
    await withAuthApp(async ({ request, loginAs }) => {
      const good = await loginAs(user);
      for (const cookie of [`other=${BROKEN}; ${good}`, `${good}; other=${BROKEN}`]) {
        const me = await request("GET", "/api/auth/me", undefined, cookie);
        expect(me.status).toBe(200);
        expect((me.json.user as { id: number }).id).toBe(user.id);
        expect(clearsSessionCookie(me.setCookie)).toBe(false);
      }
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("a broken unrelated cookie on its own is just 'not signed in'", async () => {
    await withAuthApp(async ({ request }) => {
      const me = await request("GET", "/api/auth/me", undefined, `other=${BROKEN}`);
      expect(me.status).toBe(401);
      expect(me.json).toEqual({ message: "Not signed in" });
    });
  });

  it("no cookie at all is 'not signed in'", async () => {
    await withAuthApp(async ({ request }) => {
      const me = await request("GET", "/api/auth/me");
      expect(me.status).toBe(401);
      expect(me.json).toEqual({ message: "Not signed in" });
    });
  });

  it("several valid cookies: the session among them signs in; with two session cookies the last wins (unchanged)", async () => {
    const user = await caregiver();
    await withAuthApp(async ({ request, loginAs }) => {
      const good = await loginAs(user);
      expect((await request("GET", "/api/auth/me", undefined, `theme=calm; ${good}; lang=en-US`)).status).toBe(200);
      expect((await request("GET", "/api/auth/me", undefined, `auxel_session=not-a-session; ${good}`)).status).toBe(200);
      expect((await request("GET", "/api/auth/me", undefined, `${good}; auxel_session=not-a-session`)).status).toBe(401);
    });
  });

  it("an unknown but well-formed session token is 'not signed in', not 400", async () => {
    await withAuthApp(async ({ request }) => {
      const me = await request("GET", "/api/auth/me", undefined, "auxel_session=deadbeef");
      expect(me.status).toBe(401);
    });
  });
});
