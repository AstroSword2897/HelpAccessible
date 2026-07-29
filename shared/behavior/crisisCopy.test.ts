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
    expect(crisisEventTitle("caregiver_sos", "critical")).toBe("Caregiver SOS — critical");
    expect(crisisEventTitle("caregiver_sos", "urgent")).toBe("Caregiver SOS");
    expect(crisisEventTitle("caregiver_sos", "warning")).toBe("Caregiver SOS");
  });

  it("maps pattern_threshold severities", () => {
    expect(crisisEventTitle("pattern_threshold", "critical")).toBe("Persistent high-risk patterns");
    expect(crisisEventTitle("pattern_threshold", "urgent")).toBe("Escalating behavioral patterns");
    expect(crisisEventTitle("pattern_threshold", "warning")).toBe("Behavior pattern alert");
  });

  it("maps recommendation_neglect severities", () => {
    expect(crisisEventTitle("recommendation_neglect", "critical")).toBe("Critical care plan neglect");
    expect(crisisEventTitle("recommendation_neglect", "urgent")).toBe(
      "Urgent: recommendations not followed",
    );
    expect(crisisEventTitle("recommendation_neglect", "warning")).toBe(
      "Recommendations need attention",
    );
  });

  it("maps child_safety_signal severities", () => {
    expect(crisisEventTitle("child_safety_signal", "critical")).toBe(
      "Child safety signal — critical",
    );
    expect(crisisEventTitle("child_safety_signal", "urgent")).toBe("Child safety signal");
    expect(crisisEventTitle("child_safety_signal", "warning")).toBe("Child safety signal");
  });

  it("falls back for unknown trigger types", () => {
    expect(crisisEventTitle("not_a_trigger" as CrisisTriggerType, "warning")).toBe("Crisis alert");
  });
});

describe("crisisEventDescription", () => {
  it("includes SOS note when provided", () => {
    expect(crisisEventDescription("caregiver_sos", { note: "  Need help now  " })).toBe(
      "Caregiver requested help: Need help now",
    );
  });

  it("uses default SOS copy when note missing or blank", () => {
    expect(crisisEventDescription("caregiver_sos", {})).toBe(
      "Caregiver requested immediate support via SOS.",
    );
    expect(crisisEventDescription("caregiver_sos", { note: "   " })).toBe(
      "Caregiver requested immediate support via SOS.",
    );
    expect(crisisEventDescription("caregiver_sos", { note: 42 })).toBe(
      "Caregiver requested immediate support via SOS.",
    );
  });

  it("joins patternIds for pattern_threshold", () => {
    expect(
      crisisEventDescription("pattern_threshold", {
        patternIds: ["SEVERITY_RISING", "LOW_RECOVERY_RATE"],
      }),
    ).toBe(
      "Action-level patterns detected across consecutive review windows: SEVERITY_RISING, LOW_RECOVERY_RATE.",
    );
    expect(crisisEventDescription("pattern_threshold", {})).toContain("unknown");
  });

  it("describes recommendation neglect with intervention ids and days", () => {
    expect(
      crisisEventDescription("recommendation_neglect", {
        interventionIds: ["ENABLE_REGULATION_MODE", "PREPARE_QUIET_SPACE"],
        daysSinceRecommended: 14,
      }),
    ).toBe(
      "Recommended interventions (ENABLE_REGULATION_MODE, PREPARE_QUIET_SPACE) have had no logged completions for 14 day(s).",
    );
    expect(
      crisisEventDescription("recommendation_neglect", {
        interventionIds: ["ENABLE_REGULATION_MODE"],
      }),
    ).toContain("? day(s)");
  });

  it("describes child safety tile usage", () => {
    expect(
      crisisEventDescription("child_safety_signal", {
        tileLabel: "I need help",
        boardId: "board-abc",
      }),
    ).toBe("Child used a safety tile on board-abc: I need help. Review immediately.");
  });

  it("falls back for missing safety tile fields", () => {
    expect(crisisEventDescription("child_safety_signal", {})).toBe(
      "Child used a safety tile on unknown board: Safety concern. Review immediately.",
    );
  });

  it("falls back for unknown trigger types", () => {
    expect(crisisEventDescription("mystery" as CrisisTriggerType, {})).toBe(
      "Review the crisis event details in the dashboard.",
    );
  });
});
