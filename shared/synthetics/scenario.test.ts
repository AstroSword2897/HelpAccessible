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

  it("accepts expanded backend assertion kinds", () => {
    const parsed = syntheticScenarioSchema.parse({
      id: "caregiver.abc_log",
      persona: "returning",
      goal: "Log an ABC entry and confirm it persisted",
      steps: [{ action: "login" }, { action: "submit_abc_entry" }],
      assertions: {
        backend: [
          { kind: "abc_event_exists" },
          { kind: "parental_controls_ok" },
          { kind: "adaptive_state_ok" },
          { kind: "tablet_events_no_duplicate_client_ids" },
        ],
      },
    });
    expect(parsed.assertions.backend?.map((row) => row.kind)).toEqual([
      "abc_event_exists",
      "parental_controls_ok",
      "adaptive_state_ok",
      "tablet_events_no_duplicate_client_ids",
    ]);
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
