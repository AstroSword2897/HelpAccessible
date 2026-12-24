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

  it("no neutral option leaves the child tablet, never caregiver onboarding (V1-3)", () => {
    for (const option of applyStopRequested().options) {
      const { navigateTo } = resolveNeutralStopOption(option);
      expect(navigateTo === null || navigateTo.startsWith("/child")).toBe(true);
    }
  });

  it("each choice has its own job, and only that job (V1-6)", () => {
    expect(resolveNeutralStopOption("stay_quietly")).toMatchObject({
      openQuietScreen: true,
      returnToHomeBoard: false,
      openSupportOverlay: false,
      navigateTo: null,
    });
    expect(resolveNeutralStopOption("go_home")).toMatchObject({
      returnToHomeBoard: true,
      openQuietScreen: false,
      openSupportOverlay: false,
      navigateTo: "/child?mode=talk",
    });
    expect(resolveNeutralStopOption("open_support")).toMatchObject({
      openSupportOverlay: true,
      openQuietScreen: false,
      returnToHomeBoard: false,
    });
    // "Keep going" only closes the choices: no screen, no board change, no navigation.
    expect(resolveNeutralStopOption("close_app")).toMatchObject({
      interactionState: "active",
      openQuietScreen: false,
      returnToHomeBoard: false,
      openSupportOverlay: false,
      navigateTo: null,
    });
  });
});
