import { describe, expect, it } from "vitest";
import {
  CONFLICTING_INSIGHT_PAIRS,
  resolveConflictingPatterns,
} from "./conflicts";
import type { BehaviorPatternId } from "./patternTaxonomy";

type PatternRow = {
  patternId: BehaviorPatternId;
  evidence?: { instanceKey?: string };
  label?: string;
};

function row(patternId: BehaviorPatternId, instanceKey?: string, label?: string): PatternRow {
  return {
    patternId,
    evidence: instanceKey != null ? { instanceKey } : undefined,
    label,
  };
}

describe("CONFLICTING_INSIGHT_PAIRS", () => {
  it("defines expected winner/loser for each pair", () => {
    expect(CONFLICTING_INSIGHT_PAIRS).toEqual([
      expect.objectContaining({
        a: "ENGAGEMENT_STEADY",
        b: "HIGH_PROMPT_DEPENDENCY",
        winner: "HIGH_PROMPT_DEPENDENCY",
      }),
      expect.objectContaining({
        a: "SEVERITY_EASING",
        b: "HIGH_CONTEXT_TAG_LOAD",
        winner: "HIGH_CONTEXT_TAG_LOAD",
      }),
      expect.objectContaining({
        a: "SEVERITY_EASING",
        b: "SEVERITY_RISING",
        winner: "SEVERITY_RISING",
      }),
      expect.objectContaining({
        a: "ENGAGEMENT_STEADY",
        b: "INTERACTION_DATA_GAP",
        winner: "INTERACTION_DATA_GAP",
      }),
      expect.objectContaining({
        a: "ENGAGEMENT_STEADY",
        b: "ENGAGEMENT_GAP",
        winner: "ENGAGEMENT_GAP",
      }),
    ]);
  });

  it.each(CONFLICTING_INSIGHT_PAIRS)(
    "removes loser $a vs $b keeping winner $winner",
    (pair) => {
      const loser = pair.winner === pair.a ? pair.b : pair.a;
      const patterns = [row(pair.a, "ka"), row(pair.b, "kb")];
      const resolved = resolveConflictingPatterns(patterns);
      expect(resolved.map((p) => p.patternId)).toEqual([pair.winner]);
      expect(resolved[0]?.evidence?.instanceKey).toBe(pair.winner === pair.a ? "ka" : "kb");
      expect(resolved.every((p) => p.patternId !== loser)).toBe(true);
    },
  );
});

describe("resolveConflictingPatterns", () => {
  it("is a no-op when only one side of a conflict is present", () => {
    const onlySteady = [row("ENGAGEMENT_STEADY", "s1"), row("SEVERITY_RISING", "r1")];
    expect(resolveConflictingPatterns(onlySteady)).toEqual(onlySteady);

    const onlyGap = [row("ENGAGEMENT_GAP", "g1")];
    expect(resolveConflictingPatterns(onlyGap)).toEqual(onlyGap);

    const onlyEasing = [row("SEVERITY_EASING", "e1"), row("LOW_RECOVERY_RATE", "l1")];
    expect(resolveConflictingPatterns(onlyEasing)).toEqual(onlyEasing);
  });

  it("preserves instanceKey for winners when losers are removed", () => {
    const patterns = [
      row("ENGAGEMENT_STEADY", "steady-a", "steady"),
      row("ENGAGEMENT_GAP", "gap-winner", "gap"),
      row("SEVERITY_EASING", "easing-a"),
      row("SEVERITY_RISING", "rising-winner"),
    ];
    const resolved = resolveConflictingPatterns(patterns);
    expect(resolved).toEqual([
      row("ENGAGEMENT_GAP", "gap-winner", "gap"),
      row("SEVERITY_RISING", "rising-winner"),
    ]);
    expect(resolved.find((p) => p.patternId === "ENGAGEMENT_GAP")?.evidence?.instanceKey).toBe(
      "gap-winner",
    );
    expect(resolved.find((p) => p.patternId === "SEVERITY_RISING")?.evidence?.instanceKey).toBe(
      "rising-winner",
    );
  });

  it("removes all loser instances sharing the conflict keying", () => {
    const patterns = [
      row("ENGAGEMENT_STEADY", "s1"),
      row("ENGAGEMENT_STEADY", "s2"),
      row("HIGH_PROMPT_DEPENDENCY", "p1"),
    ];
    const resolved = resolveConflictingPatterns(patterns);
    expect(resolved.map((p) => p.patternId)).toEqual(["HIGH_PROMPT_DEPENDENCY"]);
    expect(resolved[0]?.evidence?.instanceKey).toBe("p1");
  });

  it("leaves empty input unchanged", () => {
    expect(resolveConflictingPatterns([])).toEqual([]);
  });
});
