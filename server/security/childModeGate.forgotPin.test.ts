import { describe, expect, it } from "vitest";
import { matchesAllowedRoute } from "./childModeGate";

// PIN-1: a caregiver who forgot the PIN while Child Mode is on must reach the code routes; the plain set-PIN route
// stays refused, so the PIN can only change from a locked screen with a code from the caregiver's email.
describe("child mode allowlist: forgot PIN", () => {
  it("allows requesting and using a reset code", () => {
    expect(matchesAllowedRoute("POST", "/api/parental-controls/pin/forgot")).toBe(true);
    expect(matchesAllowedRoute("POST", "/api/parental-controls/pin/reset")).toBe(true);
  });

  it("still refuses setting a PIN directly, and other methods on the new paths", () => {
    expect(matchesAllowedRoute("PUT", "/api/parental-controls/pin")).toBe(false);
    expect(matchesAllowedRoute("PATCH", "/api/parental-controls")).toBe(false);
    expect(matchesAllowedRoute("GET", "/api/parental-controls/pin/forgot")).toBe(false);
    expect(matchesAllowedRoute("PUT", "/api/parental-controls/pin/reset")).toBe(false);
  });
});
