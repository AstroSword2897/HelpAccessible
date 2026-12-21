import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";

const TOKEN = "unit-test-service-token";

// The service returns the first zod issue's message. createApp installs the zod 3 wording (shared/zodMessages.ts).
describe("validation messages", () => {
  it("answers a body missing childId with the zod 3 wording", async () => {
    const res = await request(createApp({ serviceToken: TOKEN }))
      .post("/v1/tablet-events")
      .set("X-Auxel-Service-Token", TOKEN)
      .set("Idempotency-Key", "k1")
      .send({ events: [] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "validation_error", message: "Required" });
  });
});
