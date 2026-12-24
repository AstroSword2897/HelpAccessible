import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { FIXED_FORM_ITEMS } from "@shared/assessment/fixedForm";

describe("assessment-service", () => {
  it("GET /health returns 200", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("submit recomputes supportLevel and strips shadow fields", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/v1/skill-assessments")
      .send({
        childId: 1,
        domainScores: {
          communication: 1,
          social: 1,
          adaptive: 1,
          play: 1,
          physical: 1,
          advanced: 1,
        },
        supportLevel: 1,
        itemResponses: FIXED_FORM_ITEMS.map((item) => ({
          itemCode: item.itemCode,
          response: 1,
        })),
      });
    expect(res.status).toBe(201);
    expect(res.body.supportLevel).toBe(3);
    expect(res.body.theta).toBeUndefined();
    expect(res.body.shadowSupportLevel).toBeUndefined();
  });

  // Skill check v2 merged with #317 (docs/assessment/SKILL_CHECK_V2.md): answered items only; unknown or repeated refused.
  it("accepts a partial item-level submission (age-skipped and 'Not sure' items left out)", async () => {
    const res = await request(createApp())
      .post("/v1/skill-assessments")
      .send({
        childId: 1,
        domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 },
        itemResponses: FIXED_FORM_ITEMS.slice(0, 30).map((item) => ({
          itemCode: item.itemCode,
          response: 2,
        })),
      });
    expect(res.status).toBe(201);
  });

  it.each([
    ["no item answers", []],
    ["a repeated item code", [{ itemCode: FIXED_FORM_ITEMS[0].itemCode, response: 2 }, { itemCode: FIXED_FORM_ITEMS[0].itemCode, response: 3 }]],
    ["an unknown item code", [{ itemCode: "invented.01", response: 2 }]],
  ])("rejects %s", async (_label, itemResponses) => {
    const res = await request(createApp())
      .post("/v1/skill-assessments")
      .send({ childId: 1, domainScores: { communication: 2, social: 2, adaptive: 2, play: 2 }, itemResponses });
    expect(res.status).toBe(400);
  });

  it("item-bank returns public strip only", async () => {
    const res = await request(createApp()).get("/v1/assessment/item-bank");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    for (const row of res.body) {
      expect(Object.keys(row).sort()).toEqual(["domain", "itemCode", "itemText", "status"].sort());
    }
  });
});
