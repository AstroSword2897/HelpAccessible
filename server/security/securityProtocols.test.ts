/**
 * Automated checks for security controls (levels L1–L4).
 * See docs/SECURITY.md for the full verification protocol.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { rateLimit, resetRateLimitStateForTests } from "./rateLimit";
import { assertOwnsChild } from "./authMiddleware";
import { hashToken } from "./token";

function mockReq(ip: string, forwarded?: string): Request {
  return {
    headers: forwarded ? { "x-forwarded-for": forwarded } : {},
    socket: { remoteAddress: ip },
  } as Request;
}

describe("Security L3: rate limiting", () => {
  beforeEach(() => {
    resetRateLimitStateForTests();
  });

  afterEach(() => {
    resetRateLimitStateForTests();
  });

  it("allows requests up to max, then returns 429 with Retry-After", async () => {
    const limiter = rateLimit({
      windowMs: 60_000,
      max: 4,
      keyPrefix: "sec-test-a",
      message: "Slow down",
    });
    const ip = "203.0.113.50";
    const next = vi.fn() as NextFunction;

    for (let i = 0; i < 4; i++) {
      const res = {} as Response;
      await limiter(mockReq(ip), res, next);
      expect(next).toHaveBeenCalledTimes(i + 1);
    }

    const blockedRes = {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    next.mockClear();
    await limiter(mockReq(ip), blockedRes, next);

    expect(next).not.toHaveBeenCalled();
    expect(blockedRes.status).toHaveBeenCalledWith(429);
    expect(blockedRes.json).toHaveBeenCalledWith(expect.objectContaining({ message: "Slow down" }));
    expect(blockedRes.set).toHaveBeenCalledWith("Retry-After", expect.any(String));
  });

  it("uses first X-Forwarded-For hop when present (proxy-aware key)", async () => {
    const limiter = rateLimit({
      windowMs: 60_000,
      max: 1,
      keyPrefix: "sec-test-b",
    });
    const next = vi.fn() as NextFunction;
    const resStub = {
      status: vi.fn().mockReturnThis(),
      set: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;

    await limiter(mockReq("127.0.0.1", "198.51.100.2, 10.0.0.1"), {} as Response, next);
    expect(next).toHaveBeenCalledTimes(1);

    await limiter(mockReq("127.0.0.1", "198.51.100.2, 10.0.0.1"), resStub, next);
    expect(resStub.status).toHaveBeenCalledWith(429);
  });
});

describe("Security L2: tenant isolation (assertOwnsChild)", () => {
  it("allows when session user matches child profile owner", () => {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    expect(assertOwnsChild(7, 7, res)).toBe(true);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("returns 403 when userId is null or mismatched", () => {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    expect(assertOwnsChild(1, null, res)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining("do not own") }),
    );

    const res2 = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    expect(assertOwnsChild(1, 99, res2)).toBe(false);
    expect(res2.status).toHaveBeenCalledWith(403);
  });

  it("can be reused for voice analytics child-scoped reads", () => {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    } as unknown as Response;
    expect(assertOwnsChild(42, 7, res)).toBe(false);
    expect(res.status).toHaveBeenCalledWith(403);
  });
});

describe("Security L4: opaque tokens (hashToken)", () => {
  it("stores lookup form that does not equal the raw secret", () => {
    const raw = "a".repeat(64);
    const h = hashToken(raw);
    expect(h).not.toBe(raw);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(raw)).toBe(h);
  });

  it("is SHA-256 hex, the same function auth-service uses to look sessions up", () => {
    // FIPS 180-2 known answer for "abc"; auth-service's verifySession.unit.test.ts pins the same value.
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
