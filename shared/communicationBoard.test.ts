import { describe, expect, it } from "vitest";
import {
  assessmentFocusSummary,
  COMMUNICATION_INTENTS,
  normalizeCommunicationBoard,
  orderIntentsForAssessment,
  resolvedIconId,
  resolvedLabel,
} from "./communicationBoard";
import type { AssessmentDomainScores } from "./schema";

describe("normalizeCommunicationBoard", () => {
  it("returns empty icons for null/invalid input", () => {
    expect(normalizeCommunicationBoard(null)).toEqual({ icons: {} });
    expect(normalizeCommunicationBoard(undefined)).toEqual({ icons: {} });
    expect(normalizeCommunicationBoard("x")).toEqual({ icons: {} });
  });

  it("keeps only valid preset icon ids per intent", () => {
    const raw = {
      icons: {
        need: "heart",
        distress: "not-a-real-preset",
        refusal: "shield-ban",
        help: "",
      },
      labels: { need: "  Want  ", distress: "x".repeat(50) },
    };
    const n = normalizeCommunicationBoard(raw);
    expect(n.icons.need).toBe("heart");
    expect(n.icons.refusal).toBe("shield-ban");
    expect(n.icons.distress).toBeUndefined();
    expect(n.icons.help).toBeUndefined();
    expect(n.labels?.need).toBe("Want");
    expect(n.labels?.distress).toBe("x".repeat(40));
  });

  it("drops empty labels object", () => {
    const n = normalizeCommunicationBoard({ icons: {}, labels: {} });
    expect(n.labels).toBeUndefined();
  });

  it("preserves voice enrollment fields and never keeps a client-sent enrollmentId (VERIFY-2)", () => {
    const n = normalizeCommunicationBoard({
      voice: {
        caregiverConsentAt: "2026-01-01T00:00:00.000Z",
        enrollmentStatus: "uploaded",
        enrollmentId: "0123456789abcdef".repeat(4),
        enrollmentClipCount: 8,
        ttsMode: "server",
        defaultTone: "calm",
      },
    });
    // The enrollment id is server-only: whatever a client sends is dropped.
    expect(n.voice).not.toHaveProperty("enrollmentId");
    expect(n.voice?.enrollmentClipCount).toBe(8);
    expect(n.voice?.ttsMode).toBe("server");
    expect(n.voice?.defaultTone).toBe("calm");

    const cleared = normalizeCommunicationBoard({
      voice: {
        ...n.voice,
        enrollmentStatus: "none",
        enrollmentId: null,
        ttsMode: "browser",
      },
    });
    expect(cleared.voice).not.toHaveProperty("enrollmentId");
    expect(cleared.voice?.ttsMode).toBe("browser");
  });
});

describe("resolvedIconId / resolvedLabel", () => {
  it("uses defaults when board is empty", () => {
    expect(resolvedIconId("need", { icons: {} })).toBe("heart");
    expect(resolvedIconId("distress", null)).toBe("alert-circle");
    expect(resolvedLabel("help", {})).toBe("HELP ME");
  });

  it("respects saved overrides", () => {
    const board = normalizeCommunicationBoard({
      icons: { need: "moon", help: "life-buoy" },
      labels: { need: "Snack" },
    });
    expect(resolvedIconId("need", board)).toBe("moon");
    expect(resolvedLabel("need", board)).toBe("Snack");
  });
});

describe("orderIntentsForAssessment", () => {
  it("returns default order when no scores", () => {
    expect(orderIntentsForAssessment(undefined)).toEqual(COMMUNICATION_INTENTS);
    expect(orderIntentsForAssessment(null)).toEqual(COMMUNICATION_INTENTS);
  });

  it("orders intents so lower-scoring linked domains come first", () => {
    const scores: AssessmentDomainScores = {
      communication: 1,
      social: 3,
      adaptive: 3,
      play: 3,
    };
    const ordered = orderIntentsForAssessment(scores);
    expect(ordered[0]).toBe("need");
    expect(ordered).toHaveLength(4);
    expect(new Set(ordered)).toEqual(new Set(COMMUNICATION_INTENTS));
  });
});

describe("assessmentFocusSummary", () => {
  it("returns null without scores", () => {
    expect(assessmentFocusSummary(undefined)).toBeNull();
  });

  it("mentions the lowest domain", () => {
    const scores: AssessmentDomainScores = {
      communication: 2,
      social: 1,
      adaptive: 3,
      play: 3,
    };
    const s = assessmentFocusSummary(scores);
    expect(s).toContain("social");
  });
});
