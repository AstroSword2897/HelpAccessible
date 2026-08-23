import { describe, expect, it } from "vitest";
import { assertScenarioActionsAllowed, syntheticScenarioSchema } from "./scenario";

describe("synthetic scenario schema", () => {
  it("accepts a login catalog entry", () => {
    const parsed = syntheticScenarioSchema.parse({
      id: "caregiver.login",
      persona: "returning",
      goal: "Sign in and reach the dashboard",
      severity: "critical",
      schedule: "every_15m",
      steps: [{ action: "login" }, { action: "assert_dashboard" }],
    });
    expect(parsed.timeout_ms).toBe(120_000);
    assertScenarioActionsAllowed(parsed);
  });

  it("rejects SOS actions", () => {
    const parsed = syntheticScenarioSchema.parse({
      id: "bad.sos",
      persona: "returning",
      goal: "Must not fire crisis from synthetics",
      steps: [{ action: "trigger_sos" }],
    });
    expect(() => assertScenarioActionsAllowed(parsed)).toThrow(/denied action/);
  });
});
