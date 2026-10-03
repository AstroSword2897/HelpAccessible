import { describe, expect, it } from "vitest";
import { resolveListenHost } from "../src/listenHost";

describe("resolveListenHost", () => {
  it("defaults to loopback so a bare `npm run dev` is never reachable off-host", () => {
    expect(resolveListenHost({})).toBe("127.0.0.1");
  });

  it("treats an empty or whitespace-only LISTEN_HOST as unset", () => {
    expect(resolveListenHost({ LISTEN_HOST: "" })).toBe("127.0.0.1");
    expect(resolveListenHost({ LISTEN_HOST: "   " })).toBe("127.0.0.1");
  });

  it("honours an explicit LISTEN_HOST (the container image sets 0.0.0.0)", () => {
    expect(resolveListenHost({ LISTEN_HOST: "0.0.0.0" })).toBe("0.0.0.0");
    expect(resolveListenHost({ LISTEN_HOST: " :: " })).toBe("::");
  });
});
