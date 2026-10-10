import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { COOKIE_NAME, extractSessionToken, parseCookie, requestIdMiddleware, requestIdOf } from "../src/http";

/** createRequestId builds a UUIDv7: time-ordered, version 7, RFC 4122 variant. */
const GENERATED_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * Runs the middleware and returns the id it chose. Also checks that it was sent back as the
 * X-Request-ID response header (exactly once) and stored on the request, so requestIdOf()
 * downstream returns the same id.
 */
function runRequestId(incoming: string | undefined) {
  const req = { header: (name: string) => (name === "x-request-id" ? incoming : undefined) };
  const setHeader = vi.fn();
  const next = vi.fn();
  requestIdMiddleware(req as never, { setHeader } as never, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(setHeader).toHaveBeenCalledTimes(1);
  const [headerName, id] = setHeader.mock.calls[0] as [string, string];
  expect(headerName).toBe("X-Request-ID");
  expect(requestIdOf(req as never)).toBe(id);
  return id;
}

describe("auth-service request parsing (TEST-7)", () => {
  it("keeps a safe incoming request id, including at the 8 and 128 character limits", () => {
    for (const safe of [`req_${randomBytes(8).toString("hex")}`, "a".repeat(8), "b".repeat(128)]) {
      expect(runRequestId(safe), safe).toBe(safe);
    }
  });

  it("replaces an unsafe request id with a generated one", () => {
    for (const unsafe of ["abc\r\nSet-Cookie: x=1", "a".repeat(7), "short", "a".repeat(129), "has space in it"]) {
      const used = runRequestId(unsafe);
      expect(used, unsafe).not.toBe(unsafe);
      expect(used, unsafe).toMatch(GENERATED_ID);
    }
  });

  it("generates an id when the request has no x-request-id header", () => {
    expect(runRequestId(undefined)).toMatch(GENERATED_ID);
  });

  it("prefers the session cookie, accepts Bearer, and treats an empty Bearer as no token", () => {
    const cookieToken = randomBytes(16).toString("hex");
    const bearerToken = randomBytes(16).toString("hex");
    const req = (headers: Record<string, string>) => ({ headers }) as never;

    expect(extractSessionToken(req({ cookie: `${COOKIE_NAME}=${cookieToken}`, authorization: `Bearer ${bearerToken}` }))).toBe(cookieToken);
    expect(extractSessionToken(req({ authorization: `Bearer ${bearerToken}` }))).toBe(bearerToken);
    expect(extractSessionToken(req({ authorization: "Bearer    " }))).toBeNull();
  });

  it("skips a cookie with a malformed percent-escape and keeps the others (VERIFY-3)", () => {
    const token = randomBytes(16).toString("hex");
    expect(parseCookie("other=%E0%A4%A")).toEqual({});
    expect(parseCookie(`other=%E0%A4%A; ${COOKIE_NAME}=${token}; theme=dark%20mode`)).toEqual({
      [COOKIE_NAME]: token,
      theme: "dark mode",
    });
  });
});
