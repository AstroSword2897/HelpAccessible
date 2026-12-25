/**
 * GUIDE-2: each idea's sentence is built from what the caregiver logged (the pattern that suggested it), with the
 * child's name; the catalog sentence is the fallback (null here).
 */
import { describe, expect, it } from "vitest";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import type { BehaviorPatternId, DetectedPattern } from "@shared/behavior/patternTaxonomy";
import { specificAction } from "./specificSuggestion";

const TRIGGER = "Told it was time to turn off the iPad";
const BEHAVIOR = "Screamed and threw the iPad";

function rec(interventionId: RankedIntervention["interventionId"], patternIds: BehaviorPatternId[]): RankedIntervention {
  return {
    interventionId,
    rank: 1,
    effectivePriority: 50,
    title: "t",
    caregiverAction: "catalog sentence",
    href: "/",
    triggeredByPatterns: patternIds,
    trace: patternIds.map((patternId) => ({ ruleId: `${patternId}→${interventionId}`, patternId, interventionId, message: "m" })),
  } as RankedIntervention;
}

function pattern(patternId: BehaviorPatternId, evidence: DetectedPattern["evidence"]): DetectedPattern {
  return { patternId, severity: "watch", confidence: 0.8, title: "t", summary: "s", evidence };
}

const loop = (id: BehaviorPatternId = "A_B_HIGH_CORRELATION_ESCALATING", count = 3) =>
  pattern(id, { count, windowDays: 28, sampleLabels: [TRIGGER, BEHAVIOR], antecedents: [TRIGGER.toLowerCase()] });
const tag = (count = 2) => pattern("HIGH_CONTEXT_TAG_LOAD", { count, windowDays: 28, sampleLabels: ["noise"] });
const rising = () => pattern("SEVERITY_RISING", { count: 4, rawHighCount: 4, totalCount: 5, windowDays: 28 });
const easing = () => pattern("SEVERITY_EASING", { count: 1, rawHighCount: 1, totalCount: 6, windowDays: 28 });
const recovery = () => pattern("LOW_RECOVERY_RATE", { count: 1, threshold: 4, unrecoveredCount: 3, windowDays: 28 });
const calmAsks = () => pattern("REGULATION_REQUESTS_FREQUENT", { count: 5, windowDays: 28 });
const steady = () => pattern("ENGAGEMENT_STEADY", { count: 6, windowDays: 28 });

describe("specificAction (GUIDE-2)", () => {
  it("schedule idea: quotes the logged trigger and behavior, the count, and the child's name", () => {
    expect(specificAction(rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION_ESCALATING"]), [loop()], "Alex")).toBe(
      `You logged "${TRIGGER}" before "${BEHAVIOR}" 3 times in the last 28 days. Next time, before "${TRIGGER}", ` +
        "show Alex what comes next: a picture schedule, a first-then card, or a countdown.",
    );
  });

  it("the plain (not escalating) trigger pattern gives the same sentence", () => {
    expect(specificAction(rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION"]), [loop("A_B_HIGH_CORRELATION", 2)], "Alex")).toContain(
      `"${BEHAVIOR}" 2 times in the last 28 days`,
    );
  });

  it("ask-for-a-break idea names the moment to practise before", () => {
    expect(specificAction(rec("PAIR_ESCAPE_LOOP_WITH_REQUESTING", ["A_B_HIGH_CORRELATION"]), [loop("A_B_HIGH_CORRELATION")], "Alex")).toBe(
      `You logged "${TRIGGER}" before "${BEHAVIOR}" 3 times in the last 28 days. Just before "${TRIGGER}", ` +
        "help Alex tap a phrase to ask for a break.",
    );
  });

  it("quiet spot from the trigger pattern, and from little Talk after hard moments", () => {
    expect(specificAction(rec("PREPARE_QUIET_SPACE", ["A_B_HIGH_CORRELATION_ESCALATING"]), [loop()], "Alex")).toBe(
      `You logged "${BEHAVIOR}" after "${TRIGGER}" 3 times in the last 28 days. ` +
        "Pick a calm, low-noise place Alex can go to after a moment like that.",
    );
    expect(specificAction(rec("PREPARE_QUIET_SPACE", ["LOW_RECOVERY_RATE"]), [recovery()], "Alex")).toBe(
      "After 3 of the 4 hard moments you logged, the tablet shows no Talk use in the next day. " +
        "Pick a calm, low-noise place Alex can go to after a hard moment.",
    );
  });

  it("calm break from requests, and from more moments rated high", () => {
    expect(specificAction(rec("ENABLE_REGULATION_MODE", ["REGULATION_REQUESTS_FREQUENT"]), [calmAsks()], "Alex")).toBe(
      "The calm break was opened on Alex's tablet 5 times in the last 28 days. " +
        "When you see the first signs of a hard moment, open the calm break before it builds.",
    );
    expect(specificAction(rec("ENABLE_REGULATION_MODE", ["SEVERITY_RISING"]), [rising()], "Alex")).toBe(
      "4 of the 5 moments you logged in the last 28 days were rated high, more than before. " +
        "When you see the first signs of a hard moment, open the calm break before it builds.",
    );
  });

  it("log-with-tags and sensory check name the tag", () => {
    expect(specificAction(rec("LOG_ABC_WITH_CONTEXT_TAGS", ["HIGH_CONTEXT_TAG_LOAD"]), [tag()], "Alex")).toBe(
      'You tagged 2 high-rated moments "noise" in the last 28 days. ' +
        "After the next one, write what happened before, what Alex did, and what happened after, and add tags.",
    );
    expect(specificAction(rec("REVIEW_SENSORY_ENVIRONMENT", ["HIGH_CONTEXT_TAG_LOAD"]), [tag()], "Alex")).toBe(
      'You tagged 2 high-rated moments "noise" in the last 28 days. ' +
        'Where "noise" comes up, check the noise, the light, and how much is being asked of Alex.',
    );
    expect(specificAction(rec("REVIEW_SENSORY_ENVIRONMENT", ["REGULATION_REQUESTS_FREQUENT"]), [calmAsks()], "Alex")).toBe(
      "The calm break was opened on Alex's tablet 5 times in the last 28 days. " +
        "Where those happen, check the noise, the light, and how much is being asked of Alex.",
    );
    expect(specificAction(rec("LOG_ABC_WITH_CONTEXT_TAGS", ["SEVERITY_RISING"]), [rising()], "Alex")).toBe(
      "4 of the 5 moments you logged in the last 28 days were rated high, more than before. " +
        "After the next one, write what happened before, what Alex did, and what happened after, and add tags.",
    );
  });

  it("fewer choices, Talk practice and praise", () => {
    expect(specificAction(rec("REDUCE_TABLET_COMPLEXITY", ["SEVERITY_RISING"]), [rising()], "Alex")).toBe(
      "4 of the 5 moments you logged in the last 28 days were rated high, more than before. " +
        "While things are harder, lower how many buttons Alex's tablet shows at once, in Configuration.",
    );
    expect(specificAction(rec("PRACTICE_COMMUNICATION_PHRASES", ["LOW_RECOVERY_RATE"]), [recovery()], "Alex")).toBe(
      "After 3 of the 4 hard moments you logged, the tablet shows no Talk use in the next day. " +
        "At a calm moment, open the tablet and use 2 or 3 Talk buttons together with Alex.",
    );
    expect(specificAction(rec("CELEBRATE_STEADY_COMMUNICATION", ["ENGAGEMENT_STEADY"]), [steady()], "Alex")).toBe(
      "Alex used Talk about 6 times a day recently. When Alex uses Talk, respond right away and praise it.",
    );
    expect(specificAction(rec("CELEBRATE_STEADY_COMMUNICATION", ["SEVERITY_EASING"]), [easing()], "Alex")).toBe(
      "1 of the 6 moments you logged in the last 28 days was rated high, fewer than before. " +
        "When Alex uses Talk, respond right away and praise it.",
    );
  });

  it("a group of differently worded entries sharing a situation tag (TRIG-1) never claims the same words each time", () => {
    const grouped = pattern("A_B_HIGH_CORRELATION_ESCALATING", {
      count: 3,
      windowDays: 28,
      sampleLabels: ["Asked to come to dinner", "Hid under the table"],
      situationTag: "transition",
    });
    const logged = 'You logged 3 hard moments tagged "transition" in the last 28 days, most recently "Asked to come to dinner" before "Hid under the table".';
    expect(specificAction(rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION_ESCALATING"]), [grouped], "Bea")).toBe(
      `${logged} Before the next transition, show Bea what comes next: a picture schedule, a first-then card, or a countdown.`,
    );
    expect(specificAction(rec("PAIR_ESCAPE_LOOP_WITH_REQUESTING", ["A_B_HIGH_CORRELATION_ESCALATING"]), [grouped], "Bea")).toBe(
      `${logged} Just before the next transition, help Bea tap a phrase to ask for a break.`,
    );
    expect(specificAction(rec("PREPARE_QUIET_SPACE", ["A_B_HIGH_CORRELATION_ESCALATING"]), [grouped], "Bea")).toBe(
      `${logged} Pick a calm, low-noise place Bea can go to after a moment like that.`,
    );
    const demand = pattern("A_B_HIGH_CORRELATION", { ...grouped.evidence, situationTag: "demand" });
    expect(specificAction(rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION"]), [demand], "Bea")).toContain(
      "Before the next time something is asked of Bea, show Bea what comes next",
    );
    const denied = pattern("A_B_HIGH_CORRELATION", { ...grouped.evidence, situationTag: "denied" });
    expect(specificAction(rec("PAIR_ESCAPE_LOOP_WITH_REQUESTING", ["A_B_HIGH_CORRELATION"]), [denied], "Bea")).toContain(
      "Just before the next time Bea is told no, help Bea tap",
    );
  });

  it("uses the first pattern in the engine's trace that has a sentence", () => {
    const both = rec("ENABLE_REGULATION_MODE", ["SEVERITY_RISING", "REGULATION_REQUESTS_FREQUENT"]);
    expect(specificAction(both, [calmAsks(), rising()], "Alex")).toMatch(/^4 of the 5 moments/);
    const flipped = rec("ENABLE_REGULATION_MODE", ["REGULATION_REQUESTS_FREQUENT", "SEVERITY_RISING"]);
    expect(specificAction(flipped, [calmAsks(), rising()], "Alex")).toMatch(/^The calm break was opened on Alex's tablet/);
  });

  it("skips a trace pattern that isn't in the response, or lacks its facts, and falls back to null", () => {
    const r = rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION"]);
    expect(specificAction(r, [], "Alex")).toBeNull();
    expect(specificAction(r, [pattern("A_B_HIGH_CORRELATION", { windowDays: 28, count: 3 })], "Alex")).toBeNull();
    expect(specificAction(rec("START_SHORT_LEARN_LESSON", ["HIGH_PROMPT_DEPENDENCY"]), [pattern("HIGH_PROMPT_DEPENDENCY", { count: 4, windowDays: 28 })], "Alex")).toBeNull();
  });

  it("never prints a missing number: recovery, severity and tag patterns without their counts give null", () => {
    expect(specificAction(rec("PRACTICE_COMMUNICATION_PHRASES", ["LOW_RECOVERY_RATE"]), [pattern("LOW_RECOVERY_RATE", { windowDays: 28, count: 1 })], "Alex")).toBeNull();
    expect(specificAction(rec("REDUCE_TABLET_COMPLEXITY", ["SEVERITY_RISING"]), [pattern("SEVERITY_RISING", { windowDays: 28, rawHighCount: 3 })], "Alex")).toBeNull();
    expect(specificAction(rec("REVIEW_SENSORY_ENVIRONMENT", ["HIGH_CONTEXT_TAG_LOAD"]), [pattern("HIGH_CONTEXT_TAG_LOAD", { windowDays: 28, count: 2 })], "Alex")).toBeNull();
  });

  it("tolerates a pattern with no evidence and an idea with no trace", () => {
    const r = rec("ENABLE_REGULATION_MODE", ["REGULATION_REQUESTS_FREQUENT"]);
    expect(specificAction(r, [{} as DetectedPattern], "Alex")).toBeNull();
    expect(specificAction({ ...r, trace: undefined } as unknown as RankedIntervention, [calmAsks()], "Alex")).toBeNull();
  });

  it("says 'your child' with no name, and '1 time' for one", () => {
    expect(specificAction(rec("ENABLE_REGULATION_MODE", ["REGULATION_REQUESTS_FREQUENT"]), [pattern("REGULATION_REQUESTS_FREQUENT", { count: 1, windowDays: 7 })], undefined)).toBe(
      "The calm break was opened on your child's tablet 1 time in the last 7 days. " +
        "When you see the first signs of a hard moment, open the calm break before it builds.",
    );
    expect(specificAction(rec("REDUCE_TABLET_COMPLEXITY", ["SEVERITY_RISING"]), [rising()], "  ")).toContain("your child's tablet");
  });

  it("cuts a long logged phrase at 80 characters", () => {
    const long = "a".repeat(120);
    const p = pattern("A_B_HIGH_CORRELATION", { count: 2, windowDays: 28, sampleLabels: [long, BEHAVIOR] });
    const text = specificAction(rec("PRE_TRANSITION_VISUAL_SCHEDULE", ["A_B_HIGH_CORRELATION"]), [p], "Alex")!;
    expect(text).toContain(`"${"a".repeat(79)}…"`);
    expect(text).not.toContain("a".repeat(80));
  });
});
