import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";

const ALL_ITEMS_ANSWERED_1 = ["communication", "social", "adaptive", "play", "physical", "advanced"].flatMap((domain) =>
  Array.from({ length: 12 }, (_, i) => ({ itemCode: `${domain}.${String(i + 1).padStart(2, "0")}`, response: 1 })),
);

describe("assessment-service", () => {
  it("GET /health returns 200", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("submit without item responses is refused (400): client domain scores are not authoritative", async () => {
    const res = await request(createApp()).post("/v1/skill-assessments").send({ childId: 1, domainScores: { communication: 3, social: 3, adaptive: 3, play: 3 } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("ASSESSMENT_NO_ITEM_RESPONSES");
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
        itemResponses: ALL_ITEMS_ANSWERED_1,
        supportLevel: 1,
      });
    expect(res.status).toBe(201);
    expect(res.body.supportLevel).toBe(3);
    expect(res.body.theta).toBeUndefined();
    expect(res.body.shadowSupportLevel).toBeUndefined();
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
