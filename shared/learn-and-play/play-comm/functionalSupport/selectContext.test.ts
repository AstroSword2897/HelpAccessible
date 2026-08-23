import { describe, expect, it } from "vitest";
import { SafetyPolicyViolation } from "../errors";
import { selectFunctionalSupportContext } from "./selectContext";

describe("CONTEXT_IS_EXPLICIT", () => {
  it("accepts explicit_child_selection", () => {
    expect(selectFunctionalSupportContext("explicit_child_selection")).toBe(
      "explicit_child_selection",
    );
  });

  it("accepts explicit_partner_selection", () => {
    expect(selectFunctionalSupportContext("explicit_partner_selection")).toBe(
      "explicit_partner_selection",
    );
  });

  it("rejects inactivity / latency / rejection / pattern-like triggers", () => {
    for (const bad of [
      "device_inactivity",
      "speech_latency",
      "message_rejection",
      "abc_pattern",
      "behavior_events",
      undefined,
      null,
      1,
    ]) {
      expect(() => selectFunctionalSupportContext(bad)).toThrow(SafetyPolicyViolation);
    }
  });
});
