import { describe, expect, it } from "vitest";
import { classifyStepError, isRateLimitedConsoleError, judgeConsoleErrors, unexpectedConsoleErrors } from "./outcome";

const resourceError = (status: number, phrase: string) =>
  `Failed to load resource: the server responded with a status of ${status} (${phrase})`;

describe("classifyStepError (SYN-1 D1, D2)", () => {
  it("blocks only on infrastructure and rate-limit signals", () => {
    for (const message of [
      "Error: UNTESTABLE: play-comm Fast Support chrome is not enabled on this build",
      "synthetics lease failed: 500",
      "No idle synthetic account for persona",
      "reCAPTCHA verification required",
      "Too many authentication attempts. Try again later.",
      resourceError(429, "Too Many Requests"),
      "HTTP 429 from /api/auth/login",
    ]) {
      expect(classifyStepError(message), message).toBe("blocked");
    }
  });

  it("treats only Playwright's test deadline as a timeout", () => {
    expect(classifyStepError("Test timeout of 135000ms exceeded.")).toBe("timeout");
  });

  it("keeps assertion and locator waits that ran out as failures, with their message", () => {
    // D1: these used to become TIMEOUT with no failure recorded.
    for (const message of [
      'Timed out 20000ms waiting for expect(locator).toBeVisible()\nLocator: getByRole("heading", { name: "Playtime" })',
      "locator.click: Timeout 20000ms exceeded.",
      "page.waitForURL: Timeout 10000ms exceeded.",
    ]) {
      expect(classifyStepError(message), message).toBe("failure");
    }
  });

  it("doesn't call a failure blocked because its text happens to contain 429 or 'rate limit'", () => {
    // D2
    expect(classifyStepError("expected 4290 to be 4291")).toBe("failure");
    expect(classifyStepError('expected heading "Daily rate limit reached" to be visible')).toBe("failure");
  });
});

describe("isRateLimitedConsoleError (SYN-1 D3)", () => {
  it("recognises a 429 response in both reason-phrase forms", () => {
    expect(isRateLimitedConsoleError(resourceError(429, ""))).toBe(true);
    expect(isRateLimitedConsoleError(resourceError(429, "Too Many Requests"))).toBe(true);
    expect(isRateLimitedConsoleError(resourceError(500, ""))).toBe(false);
  });
});

describe("unexpectedConsoleErrors (SYN-1 D5)", () => {
  const notFound = resourceError(404, "Not Found");

  it("excuses a 404 whose source is the child-profile endpoint, with or without a recorded response", () => {
    expect(unexpectedConsoleErrors([{ source: "console", text: notFound, url: "http://h/api/child-profile" }], 0)).toEqual([]);
  });

  it("excuses one source-less 404 per child-profile 404 response, and reports the rest", () => {
    const entry = { source: "console" as const, text: notFound };
    expect(unexpectedConsoleErrors([entry], 1)).toEqual([]);
    expect(unexpectedConsoleErrors([entry, entry], 1)).toEqual([notFound]);
    expect(unexpectedConsoleErrors([entry], 0)).toEqual([notFound]);
  });

  it("reports a 404 from any other source, even when a child-profile 404 was seen", () => {
    expect(
      unexpectedConsoleErrors([{ source: "console", text: notFound, url: "http://h/assets/missing.png" }], 1),
    ).toEqual([notFound]);
  });

  it("spends a child-profile response on its own URL-tagged 404 before excusing a source-less one", () => {
    // One child-profile 404 response produced one console error, tagged with its URL. That
    // response is used up, so an unrelated source-less 404 must not be excused by it too.
    const tagged = { source: "console" as const, text: notFound, url: "http://h/api/child-profile" };
    const sourceless = { source: "console" as const, text: notFound };
    expect(unexpectedConsoleErrors([tagged, sourceless], 1)).toEqual([notFound]);
    expect(unexpectedConsoleErrors([sourceless, tagged], 1)).toEqual([notFound]);
    expect(unexpectedConsoleErrors([tagged, sourceless], 2)).toEqual([]);
  });

  it("drops allowlisted noise and always reports page errors", () => {
    expect(
      unexpectedConsoleErrors(
        [
          { source: "console", text: resourceError(401, "Unauthorized") },
          { source: "pageerror", text: "TypeError: x is undefined" },
        ],
        0,
      ),
    ).toEqual(["TypeError: x is undefined"]);
  });
});

describe("judgeConsoleErrors (SYN-1 review round 2)", () => {
  const rateLimited = resourceError(429, "Too Many Requests");
  const broken = "TypeError: cannot read properties of undefined";

  it("fails on an unrelated error even when a 429 was also seen", () => {
    expect(
      judgeConsoleErrors({ consoleErrors: [rateLimited, broken], allowed: 0, otherFailures: 0, blockedReason: null }),
    ).toEqual({
      blockedReason: null,
      failure: { layer: "console", expected: "0 console errors", actual: broken },
    });
  });

  it("calls the run blocked only when a 429 is the sole problem", () => {
    expect(
      judgeConsoleErrors({ consoleErrors: [rateLimited], allowed: 0, otherFailures: 0, blockedReason: null }),
    ).toEqual({ blockedReason: "authentication blocked (429 / rate limit)", failure: null });
  });

  it("keeps a 429 as a console failure when other assertions already failed", () => {
    expect(
      judgeConsoleErrors({ consoleErrors: [rateLimited], allowed: 0, otherFailures: 1, blockedReason: null }),
    ).toEqual({
      blockedReason: null,
      failure: { layer: "console", expected: "0 console errors", actual: rateLimited },
    });
  });

  it("leaves an existing blocked reason and adds nothing within the allowance", () => {
    expect(
      judgeConsoleErrors({ consoleErrors: [broken], allowed: 1, otherFailures: 0, blockedReason: "lease" }),
    ).toEqual({ blockedReason: "lease", failure: null });
  });
});
