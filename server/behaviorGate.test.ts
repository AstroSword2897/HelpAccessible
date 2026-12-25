/** @vitest-environment node */
/** SIGN-2: the rules that triggered an idea, for the sign-off check (docs/backlog/SIGN-2-every-triggering-rule.md). */
import { describe, expect, it } from "vitest";
import { triggeringRuleIds } from "./behaviorGate";

const IDEA = "PRE_TRANSITION_VISUAL_SCHEDULE" as const;
const step = (patternId: string) => ({ ruleId: `${patternId}→${IDEA}`, patternId, interventionId: IDEA, message: "Matched" });

describe("triggeringRuleIds", () => {
  it("lists each rule once, although the trace repeats a rule for each instance of its pattern", () => {
    const rec = {
      interventionId: IDEA,
      triggeredByPatterns: ["A_B_HIGH_CORRELATION", "A_B_HIGH_CORRELATION_ESCALATING"],
      trace: [step("A_B_HIGH_CORRELATION"), step("A_B_HIGH_CORRELATION"), step("A_B_HIGH_CORRELATION_ESCALATING")],
    };
    expect(triggeringRuleIds(rec)).toEqual([`A_B_HIGH_CORRELATION→${IDEA}`, `A_B_HIGH_CORRELATION_ESCALATING→${IDEA}`]);
  });

  it("counts a pattern named as a trigger even when the trace has no step for it", () => {
    const rec = {
      interventionId: IDEA,
      triggeredByPatterns: ["A_B_HIGH_CORRELATION", "A_B_HIGH_CORRELATION_ESCALATING"],
      trace: [step("A_B_HIGH_CORRELATION")],
    };
    expect(triggeringRuleIds(rec)).toContain(`A_B_HIGH_CORRELATION_ESCALATING→${IDEA}`);
  });

  it("gives unknown→<idea>, which is never signed, when the idea names no trigger at all", () => {
    expect(triggeringRuleIds({ interventionId: IDEA, triggeredByPatterns: [], trace: [] })).toEqual([`unknown→${IDEA}`]);
  });
});
