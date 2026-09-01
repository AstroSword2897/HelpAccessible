import { describe, expect, it } from "vitest";
import { resolveWindowDays, windowDaysSchema } from "./resolveWindowDays";
import {
  buildPipelineWarnings,
  serializePipelineWarnings,
  WARNING_CODE_ORDER,
} from "./warningCodes";
import { detectedPatternToInstance, scoredPatternToDetected } from "./types";
import type { ScoredPattern } from "./types";

describe("resolveWindowDays", () => {
  it("explicit 14 beats config 28", () => {
    expect(resolveWindowDays({ explicit: 14, config: 28 })).toBe(14);
  });

  it("uses config when explicit undefined", () => {
    expect(resolveWindowDays({ config: 28 })).toBe(28);
  });

  it("uses fallback when both missing", () => {
    expect(resolveWindowDays({})).toBe(28);
  });

  it("falls back when explicit invalid", () => {
    expect(resolveWindowDays({ explicit: 0, config: 28 })).toBe(28);
  });

  it("preserves unrelated valid config when explicit wins", () => {
    expect(resolveWindowDays({ explicit: 90, config: 28 })).toBe(90);
  });
});

describe("windowDaysSchema", () => {
  it("accepts 7–90", () => {
    expect(windowDaysSchema.safeParse(7).success).toBe(true);
    expect(windowDaysSchema.safeParse(90).success).toBe(true);
    expect(windowDaysSchema.safeParse(6).success).toBe(false);
  });
});

describe("serializePipelineWarnings", () => {
  it("dedupes and orders canonically", () => {
    const codes = serializePipelineWarnings([
      { code: "EVENTS_TRUNCATED" },
      { code: "PROFILE_INCOMPLETE" },
      { code: "PROFILE_INCOMPLETE" },
      { code: "EVENTS_SKIPPED", count: 2 },
    ]);
    expect(codes).toEqual(WARNING_CODE_ORDER.filter((c) =>
      ["PROFILE_INCOMPLETE", "EVENTS_SKIPPED", "EVENTS_TRUNCATED"].includes(c),
    ));
  });
});

describe("buildPipelineWarnings", () => {
  it("includes EVENTS_SKIPPED only when count > 0", () => {
    expect(buildPipelineWarnings({ profileIncomplete: false, eventsSkipped: 0, eventsTruncated: false })).toEqual([]);
    expect(
      buildPipelineWarnings({ profileIncomplete: false, eventsSkipped: 3, eventsTruncated: false }),
    ).toEqual([{ code: "EVENTS_SKIPPED", count: 3 }]);
  });
});

describe("scoredPatternToDetected", () => {
  const scored: ScoredPattern = {
    patternId: "SEVERITY_RISING",
    severity: "action",
    confidence: 0.8,
    engineConfidence: 0.85,
    title: "Severity rising",
    summary: "High severity rate increased",
    evidence: { count: 3, windowDays: 28 },
    instanceKey: "SEVERITY_RISING",
    matchKind: "registry",
    evidenceLevel: "moderate",
    citationKey: "bcba_demand_reduction",
  };

  it("maps engineConfidence to confidence and sets windowDays", () => {
    const detected = scoredPatternToDetected(scored, 14);
    expect(detected.patternId).toBe("SEVERITY_RISING");
    expect(detected.confidence).toBe(0.85);
    expect(detected.evidence.windowDays).toBe(14);
  });

  it("round-trips recommendation-relevant fields through detectedPatternToInstance", () => {
    const detected = scoredPatternToDetected(scored, 28);
    const instance = detectedPatternToInstance(detected, "registry");
    const roundTrip = scoredPatternToDetected(
      { ...instance, instanceKey: instance.instanceKey ?? scored.instanceKey } as ScoredPattern,
      28,
    );
    expect(roundTrip.patternId).toBe(detected.patternId);
    expect(roundTrip.severity).toBe(detected.severity);
    expect(roundTrip.title).toBe(detected.title);
    expect(roundTrip.summary).toBe(detected.summary);
  });
});
