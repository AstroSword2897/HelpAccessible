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

  // Owner decision (2026-11-21): no assessment means Level 2, as on main. Enrolment complexity is not an input.
  it("uses the server's level, then the assessment's, and Level 2 before any assessment", () => {
    expect(baselineSupportLevel(undefined, undefined)).toBe(2);
    expect(baselineSupportLevel(null, null)).toBe(2);
    expect(baselineSupportLevel(undefined, 3)).toBe(3);
    expect(baselineSupportLevel(1, 3)).toBe(1);
    expect(baselineSupportLevel.length).toBe(2);
  });

  it("changes prompt timing without exceeding caregiver prompt limits", () => {
    const configured = { ...DEFAULT_INSTRUCTIONAL_SUPPORT, maxPromptsPerItem: 2 };
    const low = instructionalSupportForLevel(configured, supportLevelUi(1));
    const high = instructionalSupportForLevel(configured, supportLevelUi(3));

    expect(low).toMatchObject({ waitTimeMsBeforePrompt: 7500, maxPromptsPerItem: 1 });
    // Owner review (Gate 3): Level 3 keeps the caregiver's wait; it never shows prompts sooner than they chose.
    expect(high).toMatchObject({ waitTimeMsBeforePrompt: 5000, maxPromptsPerItem: 2 });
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

// Gate 3 (owner review of #278): transition-matrix and abrupt-change tests, and caregiver limits as hard bounds.
const NEEDS_MORE_HELP = {
  interactionDensity: "low",
  singleFocus: true,
  transitionGate: true,
  communicationSuccessRate: 0.2,
  sessionLoadScore: 0.9,
  stabilityIndex: 0.2,
} as const;
const READY_TO_FADE = {
  interactionDensity: "high",
  singleFocus: false,
  transitionGate: false,
  communicationSuccessRate: 0.95,
  sessionLoadScore: 0.1,
  stabilityIndex: 0.9,
} as const;
const STEADY = {
  interactionDensity: "medium",
  singleFocus: false,
  transitionGate: false,
  communicationSuccessRate: 0.9,
  sessionLoadScore: 0.4,
  stabilityIndex: 0.5,
} as const;

describe("support level transition matrix", () => {
  const cases = [
    { name: "needs more help", runtime: NEEDS_MORE_HELP, step: 1 },
    { name: "steady", runtime: STEADY, step: 0 },
    { name: "ready to fade", runtime: READY_TO_FADE, step: -1 },
  ];
  for (const baseline of [1, 2, 3]) {
    for (const { name, runtime, step } of cases) {
      it(`baseline ${baseline}, ${name}: moves at most one step and stays within 1-3`, () => {
        const ui = supportLevelUi(baseline, runtime);
        const expected = Math.min(3, Math.max(1, baseline + step));
        expect(ui.level).toBe(expected);
        expect(Math.abs(ui.level - baseline)).toBeLessThanOrEqual(1);
        expect(ui.baselineLevel).toBe(baseline);
        expect(ui.adaptation).toBe(expected > baseline ? "increased" : expected < baseline ? "faded" : "baseline");
      });
    }
  }
});

describe("caregiver limits are hard bounds at every level", () => {
  const waits = [0, 1, 1000, 5000, 39_999, 40_000, 40_001, 59_999, 60_000];
  const prompts = [0, 1, 2, 8];
  for (const level of [1, 2, 3]) {
    it(`level ${level}: never shortens the configured wait and never adds prompts`, () => {
      for (const waitTimeMsBeforePrompt of waits) {
        for (const maxPromptsPerItem of prompts) {
          const configured = { ...DEFAULT_INSTRUCTIONAL_SUPPORT, waitTimeMsBeforePrompt, maxPromptsPerItem };
          const effective = instructionalSupportForLevel(configured, supportLevelUi(level));
          expect(effective.waitTimeMsBeforePrompt).toBeGreaterThanOrEqual(waitTimeMsBeforePrompt);
          expect(effective.waitTimeMsBeforePrompt).toBeLessThanOrEqual(60_000);
          expect(effective.maxPromptsPerItem).toBeLessThanOrEqual(maxPromptsPerItem);
        }
      }
    });
  }

  it("levels 2 and 3 return the caregiver's settings unchanged", () => {
    const configured = { ...DEFAULT_INSTRUCTIONAL_SUPPORT, waitTimeMsBeforePrompt: 8000, maxPromptsPerItem: 3 };
    expect(instructionalSupportForLevel(configured, supportLevelUi(2))).toEqual(configured);
    expect(instructionalSupportForLevel(configured, supportLevelUi(3))).toEqual(configured);
  });
});

describe("abrupt level changes", () => {
  const configured = { ...DEFAULT_INSTRUCTIONAL_SUPPORT, waitTimeMsBeforePrompt: 6000, maxPromptsPerItem: 2 };
  for (const [from, to] of [[1, 3], [3, 1], [1, 2], [2, 1], [2, 3], [3, 2]] as const) {
    it(`${from} -> ${to} gives exactly what level ${to} gives from a standing start`, () => {
      const before = instructionalSupportForLevel(configured, supportLevelUi(from));
      const after = instructionalSupportForLevel(configured, supportLevelUi(to));
      expect(after).toEqual(instructionalSupportForLevel(configured, supportLevelUi(to)));
      expect(supportLevelUi(to)).toEqual(supportLevelUi(to));
      // The previous level leaves no trace: the inputs are only the target level and the caregiver's settings.
      expect(before).toEqual(instructionalSupportForLevel(configured, supportLevelUi(from)));
      expect(configured).toEqual({ ...DEFAULT_INSTRUCTIONAL_SUPPORT, waitTimeMsBeforePrompt: 6000, maxPromptsPerItem: 2 });
    });
  }
});
