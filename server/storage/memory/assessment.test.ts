import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { MemoryStorage } from "../MemoryStorage";
import {
  createSkillAssessment,
  listAssessmentResponses,
} from "./assessment";
import { ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS } from "@shared/assessment/invariants";

describe("memory assessment item capture", () => {
  const prev = process.env.ASSESSMENT_ITEM_CAPTURE;

  beforeEach(() => {
    process.env.ASSESSMENT_ITEM_CAPTURE = "1";
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.ASSESSMENT_ITEM_CAPTURE;
    else process.env.ASSESSMENT_ITEM_CAPTURE = prev;
  });

  it("stores itemCode+response only (Invariant B shape)", async () => {
    const store = new MemoryStorage();
    const row = await createSkillAssessment(store, {
      childId: 1,
      domainScores: {
        communication: 2,
        social: 2,
        adaptive: 2,
        play: 2,
        physical: 2,
        advanced: 2,
      },
      supportLevel: 2,
      recommendedComplexity: 2,
      itemResponses: [
        { itemCode: "communication.01", response: 2 },
        { itemCode: "social.01", response: 1 },
      ],
    });
    const responses = await listAssessmentResponses(store, row.id);
    expect(responses).toHaveLength(2);
    for (const r of responses) {
      for (const col of ASSESSMENT_RESPONSE_FORBIDDEN_COLUMNS) {
        expect(Object.prototype.hasOwnProperty.call(r, col)).toBe(false);
      }
      expect(r).toHaveProperty("itemCode");
      expect(r).toHaveProperty("response");
      expect(r).toHaveProperty("skillAssessmentId", row.id);
      expect(r).not.toHaveProperty("childId");
    }
  });

  it("skips capture when flag OFF", async () => {
    process.env.ASSESSMENT_ITEM_CAPTURE = "0";
    const store = new MemoryStorage();
    const row = await createSkillAssessment(store, {
      childId: 1,
      domainScores: {
        communication: 2,
        social: 2,
        adaptive: 2,
        play: 2,
        physical: 2,
        advanced: 2,
      },
      supportLevel: 2,
      recommendedComplexity: 2,
      itemResponses: [{ itemCode: "communication.01", response: 2 }],
    });
    expect(await listAssessmentResponses(store, row.id)).toHaveLength(0);
  });
});
