import { describe, expect, it, vi } from "vitest";
import {
  assertNotChildMode,
  matchesAllowedRoute,
  childModeGate,
  requestedChildIds,
  type ChildModeAllowedRoute,
} from "./childModeGate";
import { recordChildModeBlocked } from "../observability/metrics";

vi.mock("../observability/metrics", () => ({ recordChildModeBlocked: vi.fn() }));

const testAllowlist: ChildModeAllowedRoute[] = [
  { method: "GET", path: "/api/child-profile" },
  { method: "GET", path: "/api/play-comm/support-plans/:childId" },
  { method: "*", path: "/api/aac/*" },
];

describe("matchesAllowedRoute", () => {
  it("matches an exact method + path", () => {
    expect(matchesAllowedRoute("GET", "/api/child-profile", testAllowlist)).toBe(true);
  });

  it("rejects a matching path with the wrong method", () => {
    expect(matchesAllowedRoute("PUT", "/api/child-profile", testAllowlist)).toBe(false);
  });

  it("rejects an unrelated path", () => {
    expect(matchesAllowedRoute("GET", "/api/assessment/analyze", testAllowlist)).toBe(false);
  });

  it("matches a :param wildcard segment", () => {
    expect(matchesAllowedRoute("GET", "/api/play-comm/support-plans/42", testAllowlist)).toBe(true);
  });

  it("does not let a :param segment match extra trailing segments", () => {
    expect(
      matchesAllowedRoute("GET", "/api/play-comm/support-plans/42/extra", testAllowlist),
    ).toBe(false);
  });

  it("does not let a shorter path falsely match a longer allowed path", () => {
    expect(matchesAllowedRoute("GET", "/api/play-comm/support-plans", testAllowlist)).toBe(false);
  });

  it("a trailing * wildcard matches any depth and any method", () => {
    expect(matchesAllowedRoute("POST", "/api/aac/symbols/search", testAllowlist)).toBe(true);
    expect(matchesAllowedRoute("GET", "/api/aac", testAllowlist)).toBe(true);
  });

  it("does not match a path that is merely prefixed by an allowed literal path", () => {
    expect(matchesAllowedRoute("GET", "/api/child-profile-legacy", testAllowlist)).toBe(false);
  });
});

describe("childModeGate", () => {
  function mockReqRes(childMode: { active: boolean; childId: number | null } | undefined, method: string, path: string) {
    const req = { childMode, method, path } as unknown as Parameters<typeof childModeGate>[0];
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Parameters<typeof childModeGate>[1];
    const next = vi.fn();
    return { req, res, next, status, json };
  }

  it("passes through untouched when child mode is not active", () => {
    const { req, res, next } = mockReqRes({ active: false, childId: null }, "GET", "/api/assessment/analyze");
    childModeGate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("passes through untouched when childMode is undefined (e.g. unauthenticated request)", () => {
    const { req, res, next } = mockReqRes(undefined, "GET", "/api/assessment/analyze");
    childModeGate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("allows an allowlisted route while child mode is active", () => {
    const { req, res, next } = mockReqRes({ active: true, childId: 1 }, "GET", "/api/child-profile");
    childModeGate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("blocks a caregiver-only route with 403 CHILD_MODE_LOCKED while child mode is active", () => {
    const { req, res, next, status, json } = mockReqRes(
      { active: true, childId: 1 },
      "GET",
      "/api/assessment/analyze",
    );
    childModeGate(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({ error: { code: "CHILD_MODE_LOCKED", message: expect.any(String) } });
  });

  it("counts every gate 403 (source=gate) and never counts an allowed request", () => {
    vi.mocked(recordChildModeBlocked).mockClear();
    const blocked = mockReqRes({ active: true, childId: 1 }, "PUT", "/api/learn-and-play/theme-preference");
    childModeGate(blocked.req, blocked.res, blocked.next);
    const allowed = mockReqRes({ active: true, childId: 1 }, "GET", "/api/child-profile");
    childModeGate(allowed.req, allowed.res, allowed.next);
    expect(recordChildModeBlocked).toHaveBeenCalledTimes(1);
    expect(recordChildModeBlocked).toHaveBeenCalledWith("gate", "PUT");
  });

  it("assertNotChildMode refuses a child-mode session (source=handler) and passes otherwise", () => {
    vi.mocked(recordChildModeBlocked).mockClear();
    const locked = mockReqRes({ active: true, childId: 1 }, "PATCH", "/api/playtime/settings");
    expect(assertNotChildMode(locked.req, locked.res)).toBe(false);
    expect(locked.status).toHaveBeenCalledWith(403);
    expect(recordChildModeBlocked).toHaveBeenCalledWith("handler", "PATCH");

    const free = mockReqRes({ active: false, childId: null }, "PATCH", "/api/playtime/settings");
    expect(assertNotChildMode(free.req, free.res)).toBe(true);
    expect(free.status).not.toHaveBeenCalled();
  });

  it("allows an allowlisted route when Express mounted the gate at /api (req.path is stripped)", () => {
    const req = {
      childMode: { active: true, childId: 1 },
      method: "GET",
      path: "/auth/me",
      baseUrl: "/api",
    } as unknown as Parameters<typeof childModeGate>[0];
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Parameters<typeof childModeGate>[1];
    const next = vi.fn();
    childModeGate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
  });

  it("allows login while child mode is active so a stuck tablet session can sign in again", () => {
    const req = {
      childMode: { active: true, childId: 1 },
      method: "POST",
      path: "/auth/login",
      baseUrl: "/api",
    } as unknown as Parameters<typeof childModeGate>[0];
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Parameters<typeof childModeGate>[1];
    const next = vi.fn();
    childModeGate(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("blocks logout while child mode is active", () => {
    expect(matchesAllowedRoute("POST", "/api/auth/logout")).toBe(false);
  });

  it("allows GET /api/parental-controls while child mode is active (lock UI needs pinLockEnabled)", () => {
    expect(matchesAllowedRoute("GET", "/api/parental-controls")).toBe(true);
    expect(matchesAllowedRoute("PATCH", "/api/parental-controls")).toBe(false);
  });
});

describe("pinned child at the gate (VERIFY-1)", () => {
  const OTHER_CHILD = { error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." } };

  function call(req: { query?: unknown; body?: unknown; method: string; path: string }) {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const next = vi.fn();
    childModeGate(
      { childMode: { active: true, childId: 7 }, query: {}, ...req } as unknown as Parameters<typeof childModeGate>[0],
      { status } as unknown as Parameters<typeof childModeGate>[1],
      next,
    );
    return { next, status, json };
  }

  it("refuses a sibling id in the query, the body or a :childId path segment", () => {
    for (const req of [
      { method: "GET", path: "/api/child-profile", query: { childId: "8" } },
      { method: "PUT", path: "/api/child-profile", body: { childId: 8 } },
      { method: "GET", path: "/api/play-comm/support-plans/8" },
    ]) {
      const { next, status, json } = call(req);
      expect(next, JSON.stringify(req)).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(403);
      expect(json).toHaveBeenCalledWith(OTHER_CHILD);
    }
  });

  it("lets the pinned child's own id, or no id at all, through", () => {
    for (const req of [
      { method: "GET", path: "/api/child-profile", query: { childId: "7" } },
      { method: "PUT", path: "/api/child-profile", body: { childId: 7 } },
      { method: "GET", path: "/api/play-comm/support-plans/7" },
      { method: "GET", path: "/api/child-profile" },
    ]) {
      expect(call(req).next, JSON.stringify(req)).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses a repeated query id or one that isn't an integer", () => {
    expect(call({ method: "GET", path: "/api/child-profile", query: { childId: ["7", "8"] } }).status).toHaveBeenCalledWith(403);
    expect(call({ method: "GET", path: "/api/child-profile", query: { childId: "7abc" } }).status).toHaveBeenCalledWith(403);
    expect(call({ method: "PUT", path: "/api/child-profile", body: { childId: "seven" } }).status).toHaveBeenCalledWith(403);
  });

  it("requestedChildIds reads query, body and the matched :childId segment", () => {
    expect(
      requestedChildIds({ query: { childId: "3" }, body: { childId: 4 } } as never, "/api/play-comm/support-plans/5", {
        method: "GET",
        path: "/api/play-comm/support-plans/:childId",
      }),
    ).toEqual(["3", 4, "5"]);
  });
});
