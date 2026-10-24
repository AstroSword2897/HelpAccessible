import { describe, expect, it } from "vitest";
import { crisisEventDescription, crisisEventTitle } from "./crisisCopy";
import type { CrisisSeverity, CrisisTriggerType } from "../schema";

const TRIGGERS: CrisisTriggerType[] = [
  "caregiver_sos",
  "pattern_threshold",
  "recommendation_neglect",
  "child_safety_signal",
];

const SEVERITIES: CrisisSeverity[] = ["warning", "urgent", "critical"];

describe("crisisEventTitle", () => {
  it("covers all trigger types × severities with non-empty titles", () => {
    for (const triggerType of TRIGGERS) {
      for (const severity of SEVERITIES) {
        const title = crisisEventTitle(triggerType, severity);
        expect(title.length).toBeGreaterThan(0);
        expect(title).not.toBe("Crisis alert");
      }
    }
  });

  it("uses critical SOS wording only for critical severity", () => {
    expect(crisisEventTitle("caregiver_sos", "critical")).toBe("SOS: urgent help requested");
    expect(crisisEventTitle("caregiver_sos", "urgent")).toBe("SOS: help requested");
    expect(crisisEventTitle("caregiver_sos", "warning")).toBe("SOS: help requested");
  });

  it("maps pattern_threshold severities", () => {
    expect(crisisEventTitle("pattern_threshold", "critical")).toBe("Several hard patterns keep showing up");
    expect(crisisEventTitle("pattern_threshold", "urgent")).toBe("Hard moments are showing up more");
    expect(crisisEventTitle("pattern_threshold", "warning")).toBe("A pattern worth a look");
  });

  it("maps recommendation_neglect severities without blaming the caregiver", () => {
    expect(crisisEventTitle("recommendation_neglect", "critical")).toBe("Care plan steps haven't been tried for a while");
    expect(crisisEventTitle("recommendation_neglect", "urgent")).toBe("Some care plan steps haven't been started");
    expect(crisisEventTitle("recommendation_neglect", "warning")).toBe("A care plan step is waiting");
    for (const severity of SEVERITIES) {
      expect(crisisEventTitle("recommendation_neglect", severity).toLowerCase()).not.toContain("neglect");
    }
  });

  it("maps child_safety_signal severities", () => {
    for (const severity of SEVERITIES) {
      expect(crisisEventTitle("child_safety_signal", severity)).toBe("Your child asked for help");
    }
  });

  it("falls back for unknown trigger types", () => {
    expect(crisisEventTitle("not_a_trigger" as CrisisTriggerType, "warning")).toBe("Crisis alert");
  });
});

describe("crisisEventDescription", () => {
  it("includes SOS note when provided", () => {
    expect(crisisEventDescription("caregiver_sos", { note: "  Need help now  " })).toBe("Help was requested: Need help now");
  });

  it("uses default SOS copy when note missing or blank", () => {
    for (const payload of [{}, { note: "   " }, { note: 42 }]) {
      expect(crisisEventDescription("caregiver_sos", payload)).toBe("Help was requested with the SOS button.");
    }
  });

  it("counts patterns for pattern_threshold and never shows their ids", () => {
    const text = crisisEventDescription("pattern_threshold", { patternIds: ["SEVERITY_RISING", "LOW_RECOVERY_RATE"] });
    expect(text).toBe(
      "The same 2 hard patterns showed up in your last two reviews. Look over the moments you logged, and talk with your BCBA.",
    );
    expect(text).not.toContain("SEVERITY_RISING");
    expect(crisisEventDescription("pattern_threshold", {})).toContain("Hard patterns showed up");
  });

  it("describes unstarted steps with days and no intervention ids", () => {
    const text = crisisEventDescription("recommendation_neglect", {
      interventionIds: ["ENABLE_REGULATION_MODE", "PREPARE_QUIET_SPACE"],
      daysSinceRecommended: 14,
    });
    expect(text).toContain("for 14 days");
    expect(text).not.toContain("ENABLE_REGULATION_MODE");
    expect(crisisEventDescription("recommendation_neglect", { interventionIds: ["X"] })).toContain("for a while");
  });

  it("describes child safety tile usage without the board id", () => {
    const text = crisisEventDescription("child_safety_signal", { tileLabel: "I need help", boardId: "board-abc" });
    expect(text).toBe('Your child pressed "I need help" on their Talk board. Check on them now.');
    expect(text).not.toContain("board-abc");
  });

  it("falls back for missing safety tile fields", () => {
    expect(crisisEventDescription("child_safety_signal", {})).toBe(
      "Your child pressed a safety button on their Talk board. Check on them now.",
    );
  });

  it("falls back for unknown trigger types", () => {
    expect(crisisEventDescription("mystery" as CrisisTriggerType, {})).toBe("Open AuXel to see what happened.");
  });
});
