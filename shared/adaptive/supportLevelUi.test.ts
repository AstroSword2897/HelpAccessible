import { describe, expect, it } from "vitest";
import {
  baselineSupportLevel,
  instructionalSupportForLevel,
  normalizeSupportLevel,
  supportLevelUi,
} from "./supportLevelUi";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "../instructional-safety/instructionalSupport";

describe("supportLevelUi", () => {
  it("uses moderate help when no assessment level is available", () => {
    expect(normalizeSupportLevel(undefined)).toBe(2);
    expect(supportLevelUi(Number.NaN).density).toBe("comfortable");
  });

  it("progressively reduces density and increases target size", () => {
    const levels = [1, 2, 3].map((level) => supportLevelUi(level));

    expect(levels.map((level) => level.helpAmount)).toEqual(["low", "moderate", "high"]);
    expect(levels.map((level) => level.columnReduction)).toEqual([0, 1, 2]);
    expect(levels.map((level) => level.tileMinHeightRem)).toEqual([6.5, 7.5, 9]);
    expect(levels.map((level) => level.supportWordMinSizePx)).toEqual([72, 80, 88]);
    expect(levels.map((level) => level.showTalkInstruction)).toEqual([false, true, true]);
    expect(levels.map((level) => level.template)).toEqual(["independent", "guided", "step-by-step"]);
    expect(levels.map((level) => level.promptingLevel)).toEqual(["minimal", "moderate", "high"]);
  });

  it("uses enrolled profile complexity until an assessment supplies the baseline", () => {
    expect(baselineSupportLevel(undefined, 1)).toBe(3);
    expect(baselineSupportLevel(undefined, 3)).toBe(1);
    expect(baselineSupportLevel(2, 1)).toBe(2);
  });

  it("changes prompt timing without exceeding caregiver prompt limits", () => {
    const configured = { ...DEFAULT_INSTRUCTIONAL_SUPPORT, maxPromptsPerItem: 2 };
    const low = instructionalSupportForLevel(configured, supportLevelUi(1));
    const high = instructionalSupportForLevel(configured, supportLevelUi(3));

    expect(low).toMatchObject({ waitTimeMsBeforePrompt: 7500, maxPromptsPerItem: 1 });
    expect(high).toMatchObject({ waitTimeMsBeforePrompt: 2500, maxPromptsPerItem: 2 });
    expect(configured).toEqual(DEFAULT_INSTRUCTIONAL_SUPPORT);
  });

  it("increases actionable help when live performance shows greater need", () => {
    const ui = supportLevelUi(2, {
      interactionDensity: "low",
      singleFocus: true,
      transitionGate: true,
      communicationSuccessRate: 0.2,
      sessionLoadScore: 0.9,
      stabilityIndex: 0.2,
    });

    expect(ui.level).toBe(3);
    expect(ui.adaptation).toBe("increased");
    expect(ui.talkInstruction).toMatch(/choose a board/i);
  });

  it("fades help after sustained success and low session demand", () => {
    const ui = supportLevelUi(2, {
      interactionDensity: "high",
      singleFocus: false,
      transitionGate: false,
      communicationSuccessRate: 0.95,
      sessionLoadScore: 0.1,
      stabilityIndex: 0.9,
    });

    expect(ui.level).toBe(1);
    expect(ui.adaptation).toBe("faded");
    expect(ui.talkInstruction).toBeNull();
  });

  it("does not mistake a successful distress communication for readiness to fade", () => {
    const ui = supportLevelUi(2, {
      interactionDensity: "medium",
      singleFocus: false,
      transitionGate: false,
      communicationSuccessRate: 0.9,
      sessionLoadScore: 0.4,
      stabilityIndex: 0.5,
    });

    expect(ui.level).toBe(2);
    expect(ui.adaptation).toBe("baseline");
  });
});
