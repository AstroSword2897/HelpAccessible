import { describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";
import {
  createRequestId,
  hashSessionToken,
  requestLogContext,
  patchRequestLogContext,
  getRequestLogContext,
  requestContextMiddleware,
} from "./requestContext";

function mockRes(): Response {
  const headers: Record<string, string> = {};
  return {
    setHeader: (k: string, v: string) => {
      headers[k] = v;
    },
    getHeader: (k: string) => headers[k],
  } as unknown as Response;
}

describe("requestContext", () => {
  it("hashes session tokens with full sha512-256 (no truncation)", () => {
    const digest = hashSessionToken("abc");
    expect(digest.length).toBeGreaterThanOrEqual(43);
    expect(digest).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(digest).not.toMatch(/^[0-9a-f]{16}$/);
    expect(hashSessionToken("abc")).toBe(digest);
    expect(hashSessionToken("abc")).not.toBe(hashSessionToken("abcd"));
  });

  it("generates UUIDv7-shaped request ids (version nibble 7)", () => {
    const id = createRequestId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it("patches ALS store when running inside context", () => {
    requestLogContext.run({ request_id: "r1" }, () => {
      patchRequestLogContext({ user_id: 42, session_id: "deadbeef" });
      expect(getRequestLogContext()).toEqual({
        request_id: "r1",
        user_id: 42,
        session_id: "deadbeef",
      });
    });
  });

  it("no-ops patch outside ALS", () => {
    expect(() => patchRequestLogContext({ user_id: 1 })).not.toThrow();
    expect(getRequestLogContext()).toEqual({});
  });

  it("accepts safe client x-request-id", () => {
    const req = {
      header: (name: string) => (name === "x-request-id" ? "client-req-01" : undefined),
    } as unknown as Request;
    const res = mockRes();
    const next = vi.fn() as NextFunction;

    requestContextMiddleware(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(res.getHeader("X-Request-ID")).toBe("client-req-01");
  });

  it("rejects unsafe x-request-id (spaces / injection) and generates UUIDv7", () => {
    const req = {
      header: (name: string) =>
        name === "x-request-id" ? "bad id\nwith-newline" : undefined,
    } as unknown as Request;
    const res = mockRes();
    const next = vi.fn() as NextFunction;

    requestContextMiddleware(req, res, next);

    const id = String(res.getHeader("X-Request-ID"));
    expect(id).not.toContain(" ");
    expect(id).toMatch(/-7[0-9a-f]{3}-/i);
    expect(next).toHaveBeenCalledOnce();
  });

  it("rejects short client ids (< 8 chars)", () => {
    const req = {
      header: (name: string) => (name === "x-request-id" ? "short" : undefined),
    } as unknown as Request;
    const res = mockRes();
    requestContextMiddleware(req, res, vi.fn() as NextFunction);
    expect(String(res.getHeader("X-Request-ID"))).not.toBe("short");
  });
});
