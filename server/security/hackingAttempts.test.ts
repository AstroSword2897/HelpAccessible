/**
 * Adversarial / "red team" style tests: malicious payloads, injection strings,
 * IDOR-style checks, and token abuse — all against our validation & helpers.
 * Does not attack external systems; simulates attacker-controlled input.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";
import { authApi } from "@shared/routes";
import { api } from "@shared/routes";
import { assertOwnsChild, requireAuth } from "./authMiddleware";
import { hashToken } from "./token";
import { hashPassword, verifyPassword } from "../auth";
import { rateLimit, resetRateLimitStateForTests } from "./rateLimit";

/** Strings that look malicious but may still pass RFC-ish email checks — DB uses parameterized queries. */
const SQLI_LOOKING_EMAILS = ["admin'--@x.com", "x@y.com"];

/** Clearly invalid emails — must be rejected at validation. */
const INVALID_EMAILS = ["not-an-email", "@nodomain", "spaces in name@test.com"];

const XSS_STRINGS = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "javascript:alert(1)",
  "<svg/onload=alert(1)>",
];

const PATH_TRAVERSAL = ["../../etc/passwd", "..\\..\\windows\\system32", "%2e%2e%2f"];

describe("Hacking attempts: auth API Zod validation", () => {
  for (const email of INVALID_EMAILS) {
    it(`signup rejects malformed email: ${email.slice(0, 28)}`, () => {
      const r = authApi.signup.input.safeParse({
        email,
        password: "Password12!ab",
        name: "n",
      });
      expect(r.success).toBe(false);
    });
  }

  it("SQLi-looking but parseable emails: Zod may accept; DB must use parameterized queries (see storage)", () => {
    for (const email of SQLI_LOOKING_EMAILS) {
      const r = authApi.signup.input.safeParse({
        email,
        password: "Password12!ab",
        name: "n",
      });
      expect(r.success).toBe(true);
    }
  });

  it("signup accepts XSS-like name string; React escapes text by default on render", () => {
    const r = authApi.signup.input.safeParse({
      email: "valid@example.com",
      password: "Password12!ab",
      name: XSS_STRINGS[0],
    });
    expect(r.success).toBe(true);
    expect(r.success && r.data.name).toContain("<script>");
  });

  it("login rejects invalid email formats used in spray attacks", () => {
    const r = authApi.login.input.safeParse({
      email: "not-an-email",
      password: "anything",
    });
    expect(r.success).toBe(false);
  });

  it("verify-reset-otp rejects non-numeric or short codes", () => {
    expect(authApi.verifyResetOtp.input.safeParse({ email: "a@b.co", otp: "12345" }).success).toBe(false);
    expect(authApi.verifyResetOtp.input.safeParse({ email: "a@b.co", otp: "abcdef" }).success).toBe(false);
    expect(authApi.verifyResetOtp.input.safeParse({ email: "a@b.co", otp: "123456" }).success).toBe(true);
  });

  it("forgot-password rejects malformed email", () => {
    const r = authApi.forgotPassword.input.safeParse({ email: "totally-not" });
    expect(r.success).toBe(false);
  });

  it("reset-password rejects short token (brute-force sized)", () => {
    const r = authApi.resetPassword.input.safeParse({
      token: "short",
      newPassword: "validpass1",
    });
    expect(r.success).toBe(false);
  });

  it("reset-password accepts only long token + password policy", () => {
    const r = authApi.resetPassword.input.safeParse({
      token: "a".repeat(64),
      newPassword: "short",
    });
    expect(r.success).toBe(false);
  });
});

describe("Hacking attempts: session log query (limit DoS)", () => {
  it("rejects absurd limit (DoS / huge page) — Zod max(200)", () => {
    const q = api.sessionLogs.list.query;
    if (!q) throw new Error("query schema missing");
    const r = q.safeParse({ limit: 999999, offset: 0 });
    expect(r.success).toBe(false);
  });

  it("rejects negative offset where schema forbids", () => {
    const q = api.sessionLogs.list.query;
    if (!q) return;
    const r = q.safeParse({ offset: -5 });
    expect(r.success).toBe(false);
  });
});

describe("Hacking attempts: assessment analyze payload size / keys", () => {
  it("rejects non-numeric scale values if passed as wrong type", () => {
    const r = api.assessmentAnalyze.input.safeParse({
      scaleAnswers: { communication: "evil" as unknown as number },
      freeResponses: {},
    });
    expect(r.success).toBe(false);
  });

  it("allows normal payloads", () => {
    const r = api.assessmentAnalyze.input.safeParse({
      scaleAnswers: { communication: 2 },
      freeResponses: { note: "hello" },
    });
    expect(r.success).toBe(true);
  });
});

describe("Hacking attempts: assertOwnsChild (IDOR-style)", () => {
  const res403 = (): Response =>
    ({
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    }) as unknown as Response;

  it("denies when child belongs to another user", () => {
    const res = res403();
    expect(assertOwnsChild(1, 2, res)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("denies when userId is null (unassigned profile)", () => {
    const res = res403();
    expect(assertOwnsChild(1, null, res)).toBe(false);
  });
});

describe("Hacking attempts: requireAuth", () => {
  it("returns 401 when sessionUser missing", () => {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    const next = vi.fn();
    const req = { sessionUser: undefined } as Request;
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("Hacking attempts: password verification (credential stuffing simulation)", () => {
  it("rejects wrong password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("rejects empty password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("rejects similar but wrong password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple ", hash)).toBe(false);
  });
});

describe("Hacking attempts: session token hash (forgery)", () => {
  it("random token does not match stored hash lookup pattern", () => {
    const a = hashToken("a".repeat(64));
    const b = hashToken("b".repeat(64));
    expect(a).not.toBe(b);
    expect(a).toHaveLength(64);
  });
});

describe("Hacking attempts: MemoryStorage email lookup (injection string as data)", () => {
  beforeEach(async () => {
    const { resetStorageForTests } = await import("../storage");
    resetStorageForTests();
  });

  it("getUserByEmail with SQL fragment does not throw — returns undefined", async () => {
    const { MemoryStorage } = await import("../storage");
    const store = new MemoryStorage();
    const evil = "admin' OR 1=1--@test.com";
    const u = await store.getUserByEmail(evil);
    expect(u).toBeUndefined();
  });

  it("stores and finds only exact normalized email", async () => {
    const { MemoryStorage } = await import("../storage");
    const store = new MemoryStorage();
    // A look-alike user stored first: a lookup that matches loosely (substring, first row)
    // would return this one instead of the user whose email was asked for.
    await store.createUser({
      email: "unsafe@example.com",
      passwordHash: "h",
      name: "Look-alike",
    });
    await store.createUser({
      email: "safe@example.com",
      passwordHash: "h",
      name: "Safe",
    });
    expect((await store.getUserByEmail("safe@example.com"))?.email).toBe("safe@example.com");
    expect((await store.getUserByEmail("SAFE@EXAMPLE.COM"))?.email).toBe("safe@example.com");
    expect(await store.getUserByEmail("safe@example.com ")).toBeUndefined();
  });
});

describe("Hacking attempts: path-like display names", () => {
  it("normalizeName preserves characters but caps length — not used as filesystem path in app", async () => {
    const { normalizeName } = await import("@shared/config");
    for (const p of PATH_TRAVERSAL) {
      const n = normalizeName(p);
      expect(n.length).toBeLessThanOrEqual(200);
      expect(n).toBe(p.length > 200 ? p.slice(0, 200) : p);
    }
  });
});

describe("Hacking attempts: rate limit exhaustion", () => {
  beforeEach(() => {
    resetRateLimitStateForTests();
  });

  afterEach(() => {
    resetRateLimitStateForTests();
  });

  it("blocks after burst (credential stuffing simulation)", async () => {
    const limiter = rateLimit({
      windowMs: 60_000,
      max: 5,
      keyPrefix: "hack-test-burst",
    });
    const ip = "198.51.100.99";
    const next = vi.fn() as () => void;
    for (let i = 0; i < 5; i++) {
      await limiter(
        { headers: {}, socket: { remoteAddress: ip } } as Request,
        {} as Response,
        next,
      );
    }
    const res = {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    next.mockClear();
    await limiter({ headers: {}, socket: { remoteAddress: ip } } as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(429);
  });
});
