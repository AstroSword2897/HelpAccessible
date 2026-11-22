import { describe, expect, it } from "vitest";
import { CRISIS_EMERGENCY_LINE, crisisEventDescription, crisisEventTitle } from "./crisisCopy";
import { PATTERN_PLAIN_NAMES, behaviorPatternIdSchema } from "./patternTaxonomy";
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

  it("names the pattern in plain words for pattern_threshold, never its id or clinical label", () => {
    const text = crisisEventDescription("pattern_threshold", { patternIds: ["LOW_RECOVERY_RATE"] });
    expect(text).toBe(
      "This pattern showed up in your last two reviews: after hard moments you logged, Talk on the tablet often was not used again within a day. Look over the moments you logged, and talk with your BCBA.",
    );
    expect(text).not.toMatch(/LOW_RECOVERY_RATE|antecedent|correlation/i);
  });

  it("names every pattern when several persist", () => {
    const text = crisisEventDescription("pattern_threshold", { patternIds: ["SEVERITY_RISING", "A_B_HIGH_CORRELATION"] });
    expect(text).toBe(
      "These 2 patterns showed up in your last two reviews: more of the moments you logged were high intensity; you have logged the same thing happening before a hard moment several times. Look over the moments you logged, and talk with your BCBA.",
    );
    expect(text).not.toMatch(/[A-Z]{2,}_[A-Z]/);
  });

  it("falls back to plain words for a missing or unknown pattern id, never echoing it", () => {
    expect(crisisEventDescription("pattern_threshold", {})).toBe(
      "A pattern showed up in your last two reviews. Look over the moments you logged, and talk with your BCBA.",
    );
    const unknown = crisisEventDescription("pattern_threshold", { patternIds: ["NOT_A_PATTERN"] });
    expect(unknown).toBe(
      "This pattern showed up in your last two reviews: a pattern in the moments you logged. Look over the moments you logged, and talk with your BCBA.",
    );
    expect(unknown).not.toContain("NOT_A_PATTERN");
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

describe("plain pattern names (owner decision 2026-10-27)", () => {
  it("every pattern id has a plain name with no id, arrow or clinical label", () => {
    for (const id of behaviorPatternIdSchema.options) {
      const name = PATTERN_PLAIN_NAMES[id];
      expect(name, id).toBeTruthy();
      expect(name, id).not.toMatch(/[A-Z]{2,}_[A-Z]|→|antecedent|correlation/i);
    }
  });
});

describe("the app never says call 911 (owner decision 2026-10-27)", () => {
  it("the line on every alert says what AuXel is not, with no emergency number", () => {
    expect(CRISIS_EMERGENCY_LINE).toBe("AuXel is not an emergency or monitoring service.");
  });

  it("no title or description, for any trigger and severity, mentions 911 or calling", () => {
    const payloads = [{}, { patternIds: behaviorPatternIdSchema.options }, { note: "help" }, { tileLabel: "I need help" }];
    for (const triggerType of TRIGGERS) {
      for (const severity of SEVERITIES) {
        expect(crisisEventTitle(triggerType, severity)).not.toMatch(/911|\bcall\b/i);
      }
      for (const payload of payloads) {
        expect(crisisEventDescription(triggerType, payload)).not.toMatch(/911|\bcall\b/i);
      }
    }
  });
});
