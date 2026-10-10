import { describe, expect, it } from "vitest";
import {
  applyStopRequested,
  resolveNeutralStopOption,
  stopForcesSupportWorkflow,
} from "./stopWorkflow";

describe("stopWorkflow", () => {
  it("STOP_DOES_NOT_FORCE_WORKFLOW", () => {
    const outcome = applyStopRequested();
    expect(outcome.emitAdaptive).toBe("STOP_REQUESTED");
    expect(outcome.interactionState).toBe("resting");
    expect(outcome.preserveDraft).toBe(true);
    expect(outcome.supportMode).toBe(false);
    expect(outcome.navigateTo).toBeNull();
    expect(outcome.showNeutralStopOptions).toBe(true);
    expect(outcome.options).toEqual(["stay_quietly", "go_home", "open_support", "close_app"]);
    expect(stopForcesSupportWorkflow(outcome)).toBe(false);
    expect(JSON.stringify(outcome)).not.toContain("/support");
  });

  it("neutral options never navigate to /support or set supportMode", () => {
    for (const option of applyStopRequested().options) {
      const resolved = resolveNeutralStopOption(option);
      expect(resolved.supportMode).toBe(false);
      expect(resolved.navigateTo).not.toBe("/support");
      expect(resolved.preserveDraft).toBe(true);
    }
    expect(resolveNeutralStopOption("open_support").openSupportOverlay).toBe(true);
    expect(resolveNeutralStopOption("open_support").navigateTo).toBeNull();
  });

  it("no neutral option leaves the child tablet; Close returns to Talk, never caregiver onboarding (V1-3)", () => {
    for (const option of applyStopRequested().options) {
      const { navigateTo } = resolveNeutralStopOption(option);
      expect(navigateTo === null || navigateTo.startsWith("/child")).toBe(true);
    }
    expect(resolveNeutralStopOption("close_app")).toMatchObject({
      navigateTo: "/child?mode=talk",
      interactionState: "resting",
    });
  });
});
