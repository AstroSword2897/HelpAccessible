/** @vitest-environment node */
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../auth";
import { storage, resetStorageForTests } from "../storage";
import { requireAuth, sessionMiddleware } from "./httpContext";
import type { VerifySessionResult } from "../authServiceClient";

const mockVerifySession = vi.hoisted(() =>
  vi.fn<(args: { cookieToken: string }) => Promise<VerifySessionResult>>(),
);

vi.mock("../authServiceClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../authServiceClient")>();
  return {
    ...actual,
    verifySession: (args: { cookieToken: string }) => mockVerifySession(args),
  };
});

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  mockVerifySession.mockReset();
  resetStorageForTests();
});

beforeEach(() => {
  resetStorageForTests();
});

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(this: { statusCode: number }, n: number) {
      this.statusCode = n;
      return this;
    },
    json(this: { body: unknown }, b: unknown) {
      this.body = b;
      return this;
    },
  };
  return res as unknown as Response & { body: unknown; statusCode: number };
}

function mockReq(cookie?: string): Request {
  return {
    headers: { cookie },
    sessionUser: undefined,
    sessionVerifyUpstreamFailure: undefined,
    defaultChildId: undefined,
  } as unknown as Request;
}

async function runMiddleware(cookie?: string) {
  const req = mockReq(cookie);
  await sessionMiddleware(req, mockRes(), () => undefined);
  return req;
}

describe("sessionMiddleware verify-via-service", () => {
  it("flag off uses local session store and does not call auth-service", async () => {
    delete process.env.AUTH_VERIFY_VIA_SERVICE;
    delete process.env.REDIS_URL;
    const user = await storage.createUser({
      email: "local@example.com",
      passwordHash: await hashPassword("Password123!ab"),
      name: "Local User",
    });
    const { getRuntimeSessionStore } = await import("../sessionStore");
    const store = getRuntimeSessionStore();
    const session = await store.createSession({
      id: user.id,
      email: user.email,
      name: user.name,
      role: "caregiver",
    });

    const req = await runMiddleware(`auxel_session=${session.token}`);
    expect(req.sessionUser).toMatchObject({ id: user.id, name: "Local User" });
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(true);
    expect(mockVerifySession).not.toHaveBeenCalled();
  });

  it("valid session via service populates req.sessionUser from claims + getUserById name", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    const user = await storage.createUser({
      email: "svc@example.com",
      passwordHash: await hashPassword("Password123!ab"),
      name: "Service User",
    });
    mockVerifySession.mockResolvedValue({
      ok: true,
      claims: {
        userId: user.id,
        email: "svc@example.com",
        role: "caregiver",
        sessionId: "hashed-session",
        requestId: "req-1",
      },
    });

    const req = await runMiddleware("auxel_session=raw-token");
    expect(req.sessionUser).toMatchObject({ id: user.id, name: "Service User", role: "caregiver" });
    expect(mockVerifySession).toHaveBeenCalledWith({ cookieToken: "raw-token" });
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(true);
  });

  it("missing cookie stays anonymous", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    const req = await runMiddleware();
    expect(req.sessionUser).toBeUndefined();
    expect(req.sessionVerifyUpstreamFailure).toBeUndefined();
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ message: "Not signed in" });
    expect(mockVerifySession).not.toHaveBeenCalled();
  });

  it("invalid session is anonymous 401, not 503", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    mockVerifySession.mockResolvedValue({ ok: false, kind: "unauthorized" });
    const req = await runMiddleware("auxel_session=dead");
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(false);
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ message: "Not signed in" });
  });

  it("logout-equivalent unauthorized verify leaves subsequent requests anonymous", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    mockVerifySession.mockResolvedValue({ ok: false, kind: "unauthorized" });
    const first = await runMiddleware("auxel_session=revoked");
    const second = await runMiddleware("auxel_session=revoked");
    const res1 = mockRes();
    const res2 = mockRes();
    expect(requireAuth(first, res1)).toBe(false);
    expect(requireAuth(second, res2)).toBe(false);
    expect(res1.statusCode).toBe(401);
    expect(res2.statusCode).toBe(401);
  });

  it("service timeout yields 503 on protected routes and leaves public routes unauthenticated without 503", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    mockVerifySession.mockResolvedValue({ ok: false, kind: "upstream", reason: "timeout" });
    const req = await runMiddleware("auxel_session=tok");
    expect(req.sessionUser).toBeUndefined();
    expect(req.sessionVerifyUpstreamFailure).toBe(true);
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ message: "Authentication service temporarily unavailable." });
  });

  it("service 5xx yields 503 on protected routes", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    mockVerifySession.mockResolvedValue({ ok: false, kind: "upstream", reason: "error" });
    const req = await runMiddleware("auxel_session=tok");
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(false);
    expect(res.statusCode).toBe(503);
  });

  it("malformed service response yields 503 on protected routes", async () => {
    process.env.AUTH_VERIFY_VIA_SERVICE = "true";
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:4001";
    mockVerifySession.mockResolvedValue({ ok: false, kind: "upstream", reason: "contract_mismatch" });
    const req = await runMiddleware("auxel_session=tok");
    const res = mockRes();
    expect(requireAuth(req, res)).toBe(false);
    expect(res.statusCode).toBe(503);
  });
});
