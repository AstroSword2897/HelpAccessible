import { describe, expect, it } from "vitest";
import {
  PLAY_COMM_BANNED_FIELDS,
  assertNoBannedPlayCommFields,
  findBannedPlayCommField,
  isPlayCommBannedFieldKey,
  sourceTextMentionsBannedPlayCommField,
  stripBannedPlayCommFieldsShallow,
} from "./bannedFields";
import { SafetyPolicyViolation } from "./errors";

describe("bannedFields", () => {
  it("lists the six forbidden scoring/inference fields", () => {
    expect(PLAY_COMM_BANNED_FIELDS).toEqual([
      "engagementScore",
      "complianceFlag",
      "behaviorSeverity",
      "avoidanceDetected",
      "cognitiveProcessingSpeed",
      "emotionEstimate",
    ]);
  });

  it("finds nested banned camelCase keys", () => {
    const hit = findBannedPlayCommField({
      ok: true,
      nested: { engagementScore: 0.9 },
    });
    expect(hit?.field).toBe("engagementScore");
    expect(hit?.path).toContain("engagementScore");
  });

  it("finds snake_case aliases", () => {
    const hit = findBannedPlayCommField({ behavior_severity: "high" });
    expect(hit?.field).toBe("behavior_severity");
  });

  it("scans arrays", () => {
    const hit = findBannedPlayCommField([{ a: 1 }, { emotionEstimate: "sad" }]);
    expect(hit?.field).toBe("emotionEstimate");
  });

  it("assertNoBannedPlayCommFields throws SafetyPolicyViolation", () => {
    expect(() => assertNoBannedPlayCommFields({ complianceFlag: true })).toThrow(
      SafetyPolicyViolation,
    );
  });

  it("allows clean functional-support shaped payloads", () => {
    expect(() =>
      assertNoBannedPlayCommFields({
        eventType: "functional_support_requested",
        responseId: "break",
        childId: "1",
      }),
    ).not.toThrow();
  });

  it("stripBannedPlayCommFieldsShallow removes banned keys", () => {
    const stripped = stripBannedPlayCommFieldsShallow({
      responseId: "help",
      engagementScore: 1,
    } as Record<string, unknown>);
    expect(stripped).toEqual({ responseId: "help" });
    expect(isPlayCommBannedFieldKey("engagementScore")).toBe(true);
  });

  it("sourceTextMentionsBannedPlayCommField detects identifiers in source", () => {
    expect(sourceTextMentionsBannedPlayCommField("const x = engagementScore")).toBe(true);
    expect(sourceTextMentionsBannedPlayCommField("const responseId = 'break'")).toBe(false);
  });
});
