import { EventEmitter } from "node:events";
import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { attachJourneyWatch, isAllowlistedConsoleError, isNotFoundConsoleError } from "./watch";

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

/** A page that emits the three events the watch listens to. */
function fakePage() {
  const page = new EventEmitter();
  return {
    page: page as unknown as Page,
    response: (status: number, url: string) => page.emit("response", { status: () => status, url: () => url }),
    console: (text: string, url = "") => page.emit("console", { type: () => "error", text: () => text, location: () => ({ url }) }),
    pageError: (message: string) => page.emit("pageerror", new Error(message)),
  };
}

describe("attachJourneyWatch events (SYN-1 D5, review)", () => {
  const notFound = resourceError(404, "Not Found");
  const childProfile = "http://localhost:3100/api/child-profile";

  it("excuses the child-profile 404 when the response comes first", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.response(404, childProfile);
    p.console(notFound);
    expect(watch.consoleErrors).toEqual([]);
  });

  it("excuses it when the console error comes first", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.console(notFound);
    p.response(404, childProfile);
    expect(watch.consoleErrors).toEqual([]);
  });

  it("reports a 404 with no matching child-profile response", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.console(notFound);
    expect(watch.consoleErrors).toEqual([notFound]);
  });

  it("reports a second 404 once the allowance is used", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.response(404, childProfile);
    p.console(notFound);
    p.console(notFound);
    expect(watch.consoleErrors).toEqual([notFound]);
  });

  it("reports a 404 from another resource even after a child-profile 404", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.response(404, childProfile);
    p.console(notFound, "http://localhost:3100/assets/missing.png");
    expect(watch.consoleErrors).toEqual([notFound]);
  });

  it("records 5xx responses and page errors", () => {
    const p = fakePage();
    const watch = attachJourneyWatch(p.page);
    p.response(503, "http://localhost:3100/api/adaptive/state");
    p.pageError("TypeError: x is undefined");
    expect(watch.http5xx).toEqual([{ url: "http://localhost:3100/api/adaptive/state", status: 503 }]);
    expect(watch.consoleErrors).toEqual(["TypeError: x is undefined"]);
  });
});
