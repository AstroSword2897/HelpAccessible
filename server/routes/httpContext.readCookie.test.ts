/** @vitest-environment node */
/**
 * B-1: the server decodes only the cookie it reads. A broken neighbour is ignored; a broken target is a 400-class
 * MalformedCookieError that never carries the cookie's value.
 */
import { describe, expect, it } from "vitest";
import { MalformedCookieError, readCookie } from "./httpContext";

const BROKEN = "%E0%A4%A";

describe("readCookie (B-1)", () => {
  it("returns undefined when there is no Cookie header or the cookie is absent", () => {
    expect(readCookie(undefined, "auxel_session")).toBeUndefined();
    expect(readCookie("", "auxel_session")).toBeUndefined();
    expect(readCookie("theme=calm; lang=en", "auxel_session")).toBeUndefined();
  });

  it("returns an empty string for a present but empty cookie (callers treat it as signed out)", () => {
    expect(readCookie("auxel_session=", "auxel_session")).toBe("");
  });

  it("returns a plain value and trims the spaces around pairs", () => {
    expect(readCookie("  theme=calm ;  auxel_session=abc123  ", "auxel_session")).toBe("abc123");
  });

  it("decodes a percent-encoded value", () => {
    expect(readCookie("note=hello%20world", "note")).toBe("hello world");
  });

  it("keeps everything after the first '=' in a value", () => {
    expect(readCookie("pref=a=b=c", "pref")).toBe("a=b=c");
  });

  it("reads one cookie among several, and the last of two same-named cookies wins (as before)", () => {
    const header = "a=1; auxel_session=first; b=2; auxel_session=second";
    expect(readCookie(header, "a")).toBe("1");
    expect(readCookie(header, "b")).toBe("2");
    expect(readCookie(header, "auxel_session")).toBe("second");
  });

  it("ignores a broken neighbour and still returns the cookie asked for", () => {
    expect(readCookie(`other=${BROKEN}; auxel_session=abc123`, "auxel_session")).toBe("abc123");
    expect(readCookie(`auxel_session=abc123; other=${BROKEN}`, "auxel_session")).toBe("abc123");
  });

  it("throws MalformedCookieError (status 400, fixed message) when the cookie asked for is broken", () => {
    let thrown: unknown;
    try {
      readCookie(`auxel_session=${BROKEN}`, "auxel_session");
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(MalformedCookieError);
    const err = thrown as MalformedCookieError;
    expect(err.status).toBe(400);
    expect(err.expose).toBe(true);
    expect(err.message).toBe("Malformed cookie");
    expect(err.cookieName).toBe("auxel_session");
    expect(err.message).not.toContain(BROKEN);
    expect(String(err.stack)).not.toContain(BROKEN);
  });
});
