import { describe, expect, it } from "vitest";
import type { BehaviorEvent } from "../schema";
import { computeBehaviorPatterns } from "../behaviorPatterns";
import {
  computeBehaviorActionModel,
  computeBehaviorRecommendations,
} from "./recommendations";

const FIXED = new Date("2026-05-28T12:00:00.000Z");

function abc(partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">): BehaviorEvent {
  return {
    childId: 1,
    antecedent: "noise",
    behavior: "covering ears",
    consequence: "quiet space",
    severity: "high",
    contextTags: [],
    notes: null,
    createdAt: partial.occurredAt,
    ...partial,
  };
}

const events: BehaviorEvent[] = [
  abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
  abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
  abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
];

describe("computeBehaviorActionModel", () => {
  it("matches standalone pattern and recommendation computation", () => {
    const input = {
      childId: 1,
      behaviorEvents: events,
      tabletEvents: [] as const,
      now: FIXED,
    };

    const model = computeBehaviorActionModel(input);
    const patterns = computeBehaviorPatterns(input);
    const recommendations = computeBehaviorRecommendations(input);

    expect(model.patterns).toEqual(patterns);
    expect(model.recommendations).toEqual(recommendations);
  });
});

describe("computeBehaviorRecommendations includeEngineTrace", () => {
  it("omits engineTrace by default and includes it when toggled", () => {
    const base = {
      childId: 1,
      behaviorEvents: events,
      tabletEvents: [] as const,
      now: FIXED,
    };

    const without = computeBehaviorRecommendations(base);
    const withTrace = computeBehaviorRecommendations({ ...base, includeEngineTrace: true });

    expect(without.engineTrace).toBeUndefined();
    expect(withTrace.engineTrace).toBeDefined();
    expect(withTrace.engineTrace?.stageDurationsMs).toBeDefined();
  });
});
