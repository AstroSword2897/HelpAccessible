/**
 * TRIG-1: entries carrying a situation tag (transition, demand, denied) are grouped by the tag, so a repeated trigger
 * is found when the caregiver words it differently each time. Untagged entries keep exact-text grouping.
 */
import { describe, expect, it } from "vitest";
import { computePatternMetrics, detectBehaviorPatterns } from "./patternDetection";
import type { BehaviorEvent } from "../schema";

const NOW = new Date("2026-05-28T12:00:00.000Z");
const DAY = 86_400_000;
let nextId = 1;

function entry(antecedent: string, behavior: string, daysAgo: number, contextTags: string[], severity: BehaviorEvent["severity"] = "high"): BehaviorEvent {
  const occurredAt = new Date(NOW.getTime() - daysAgo * DAY);
  return {
    id: nextId++,
    childId: 1,
    antecedent,
    behavior,
    consequence: "c",
    severity,
    contextTags,
    notes: null,
    durationMs: null,
    endedAt: null,
    settingFamiliarity: "known",
    personFamiliarity: "known",
    analysisPeriod: "intervention",
    occurredAt,
    createdAt: occurredAt,
  };
}

const detect = (events: BehaviorEvent[]) => {
  const metrics = computePatternMetrics({ behaviorEvents: events, tabletEvents: [], windowDays: 28, now: NOW });
  return { metrics, patterns: detectBehaviorPatterns(metrics) };
};
const loops = (events: BehaviorEvent[]) => detect(events).metrics.triggerLoops;
const correlation = (events: BehaviorEvent[]) =>
  detect(events).patterns.filter((p) => p.patternId === "A_B_HIGH_CORRELATION" || p.patternId === "A_B_HIGH_CORRELATION_ESCALATING");

const SCENARIO_B = () => [
  entry("Time to leave the park", "Dropped to the ground", 5, ["transition"]),
  entry("Had to stop the video", "Screamed", 3, ["transition"], "medium"),
  entry("Asked to come to dinner", "Hid under the table", 1, ["transition"]),
];

describe("repeated triggers by situation tag (TRIG-1)", () => {
  it("three differently worded 'transition' entries are one repeated trigger, the newest as the example", () => {
    const [loop, ...rest] = loops(SCENARIO_B());
    expect(rest).toHaveLength(0);
    expect(loop).toMatchObject({ count: 3, highCount: 2, situationTag: "transition", antecedent: "Asked to come to dinner", behavior: "Hid under the table" });
  });

  it("the pattern is escalating (2 of 3 high), names the tag in its summary and evidence", () => {
    const [p, ...rest] = correlation(SCENARIO_B());
    expect(rest).toHaveLength(0);
    expect(p.patternId).toBe("A_B_HIGH_CORRELATION_ESCALATING");
    expect(p.evidence).toMatchObject({ count: 3, situationTag: "transition", sampleLabels: ["Asked to come to dinner", "Hid under the table"] });
    expect(p.summary).toBe(
      'Logged 3 times in 28 days, each tagged "transition", before a hard moment (most recently "Asked to come to dinner" before "Hid under the table"); 67% rated high. This counts entries; it does not show why it happens.',
    );
  });

  it("untagged entries: different wording still doesn't group; identical wording still does, with no tag", () => {
    const differing = [entry("Time to leave the park", "Dropped", 5, []), entry("Had to stop the video", "Screamed", 3, [])];
    expect(loops(differing)).toHaveLength(0);
    const same = [entry("Bath time", "Cried", 5, []), entry("bath  time", "cried", 3, [])];
    const [loop] = loops(same);
    expect(loop).toMatchObject({ count: 2, antecedentNorm: "bath time" });
    expect(loop.situationTag).toBeUndefined();
    expect(correlation(same)[0].summary).toMatch(/^Logged 2 times in 28 days with "Bath time" noted as what happened before "Cried"/);
    expect(correlation(same)[0].evidence.situationTag).toBeUndefined();
  });

  it("with several situation tags the first in order wins: transition, then demand, then denied", () => {
    const events = [
      entry("Put shoes on", "Kicked", 4, ["denied", "demand"]),
      entry("Clean up the toys", "Threw blocks", 2, ["demand"]),
      entry("No more cookies", "Cried", 3, ["denied", "transition"]),
      entry("Leaving now", "Ran off", 1, ["transition"]),
    ];
    const byTag = Object.fromEntries(loops(events).map((l) => [l.situationTag, l.count]));
    expect(byTag).toEqual({ demand: 2, transition: 2 });
  });

  it("a setting tag such as 'noise' does not group differently worded entries", () => {
    const events = [entry("Vacuum on", "Covered ears", 4, ["noise"]), entry("Mall was loud", "Screamed", 2, ["noise"])];
    expect(loops(events)).toHaveLength(0);
  });

  it("a single tagged entry is not a repeated trigger", () => {
    expect(loops([entry("Leaving now", "Ran off", 1, ["transition"])])).toHaveLength(0);
  });

  it("tags are matched case- and space-insensitively", () => {
    const events = [entry("Leaving the park", "Dropped", 4, [" Transition "]), entry("Turn off TV", "Yelled", 2, ["transition"])];
    expect(loops(events)[0]).toMatchObject({ count: 2, situationTag: "transition" });
  });
});
