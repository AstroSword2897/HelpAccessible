import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

  it("never reads behavior_events or pattern IDs to activate context", () => {
    const src = readFileSync(join(process.cwd(), "shared/learn-and-play/play-comm/functionalSupport/selectContext.ts"), "utf8");
    expect(src).not.toMatch(/listBehaviorEvents|createBehaviorEvent|patternIds/);
  });
  it("every plan-activation call site goes through the explicit assertion", () => {
    const activationSites = [
      "client/src/hooks/learn-and-play/useFunctionalSupportPlan.ts",
      "server/routes/registerPlayCommRoutes.ts",
    ];
    for (const path of activationSites) {
      const src = readFileSync(join(process.cwd(), path), "utf8");
      expect(src).toMatch(/selectFunctionalSupportContext|assertExplicitContextSelection/);
      expect(src).not.toMatch(/inactivity|speechLatency|speech_latency|patternId|abcPattern/i);
    }
  });
});
