import { describe, expect, it } from "vitest";
import { isAllowlistedConsoleError, isNotFoundConsoleError } from "./watch";

const resourceError = (status: number, phrase: string) =>
  `Failed to load resource: the server responded with a status of ${status} (${phrase})`;

describe("synthetics console allowlist (SYN-1)", () => {
  it("ignores expected 401 and 403 whatever reason phrase the browser prints", () => {
    // HTTP/2 (staging behind Caddy) prints no reason phrase; HTTP/1.1 (local) prints one.
    for (const [status, phrase] of [[401, ""], [401, "Unauthorized"], [403, ""], [403, "Forbidden"]] as const) {
      expect(isAllowlistedConsoleError(resourceError(status, phrase)), `${status} (${phrase})`).toBe(true);
    }
  });

  it("still reports server errors and other client errors", () => {
    expect(isAllowlistedConsoleError(resourceError(500, "Internal Server Error"))).toBe(false);
    expect(isAllowlistedConsoleError(resourceError(500, ""))).toBe(false);
    expect(isAllowlistedConsoleError(resourceError(404, "Not Found"))).toBe(false);
    expect(isAllowlistedConsoleError("TypeError: x is undefined")).toBe(false);
  });

  it("recognises a 404 console error in both forms, for the tolerated child-profile 404", () => {
    expect(isNotFoundConsoleError(resourceError(404, ""))).toBe(true);
    expect(isNotFoundConsoleError(resourceError(404, "Not Found"))).toBe(true);
    expect(isNotFoundConsoleError(resourceError(401, "Unauthorized"))).toBe(false);
  });
});
