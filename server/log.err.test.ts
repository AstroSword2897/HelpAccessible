/** @vitest-environment node */
/** OBS-1: a logged error keeps its cause, whether call sites pass an Error or (as most do) its message string. */
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger } from "./log";

function errFieldOf(err: unknown): unknown {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  createLogger(stream).error({ err }, "failed");
  return JSON.parse(lines[0]).err;
}

describe("logger err serializer (OBS-1)", () => {
  it("keeps a string message (it used to log {})", () => {
    expect(errFieldOf("db down")).toEqual({ message: "db down" });
  });

  it("keeps an Error's type, message and stack", () => {
    expect(errFieldOf(new RangeError("boom"))).toMatchObject({ type: "RangeError", message: "boom", stack: expect.stringContaining("RangeError: boom") });
  });

  it("keeps the message of an error-like object, and stringifies anything else", () => {
    expect(errFieldOf({ message: "from a library" })).toEqual({ message: "from a library" });
    expect(errFieldOf(42)).toEqual({ message: "42" });
  });

  it("still redacts secrets around the error", () => {
    const lines: string[] = [];
    const stream = new Writable({ write(c, _e, d) { lines.push(String(c)); d(); } });
    createLogger(stream).error({ err: "auth failed", password: "fixture-password-789" }, "x");
    expect(lines[0]).not.toContain("fixture-password-789");
    expect(JSON.parse(lines[0]).err).toEqual({ message: "auth failed" });
  });
});
